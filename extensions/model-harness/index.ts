/**
 * model-harness: applies a per-model harness profile in stock pi.
 *
 * One process is one pi session (a main session or a subagent).
 *   1. Startup: read the served model list, map each served id (alias) to a profile, register the provider.
 *   2. session_start / model_select: apply the profile of ctx.model (tools, thinking level, environment).
 *   3. before_agent_start: put the profile prompt into its own system prompt section.
 *   4. before_provider_request: merge request fields (the key is the model id in the payload).
 *   5. provider_stream_event: find a changed alias target from the model name in the response.
 *   6. turn_end / tool_call: response repair, soft and hard turn budget.
 *   7. parallel_execute: one tool call that runs several tool calls at the same time.
 *
 * User files: <agent dir>/model-harness/{config.json, aliases.json, profiles/*.json}
 * Bundled profiles: <package>/profiles/*.json. A user profile with the same id replaces a bundled one.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext, ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { Config, Profile } from "./profile.ts";
import { checkAliases, checkConfig, checkProfile, decodeText, matchProfile, processState } from "./profile.ts";

type Role = "main" | "subagent";

const TOOL_FLAGS = ["--tools", "-t", "--no-tools", "-nt", "--exclude-tools", "-xt", "--no-builtin-tools", "-nbt"];
const TOOL_ONLY_FIELDS = ["tool_choice", "parallel_tool_calls"];
const LOOKS_LIKE_TOOL_CALL = /<tool_call>|<function=|<invoke |"arguments"\s*:\s*\{/;
// Names that OpenAI-compatible servers use for the context limit of a served model (vLLM: max_model_len).
const LIMIT_FIELDS = ["max_model_len", "context_length", "context_window"];

/** "$NAME" or "${NAME}" reads an environment variable, as pi does for provider keys. */
const envRef = (value: string): string =>
	/^\$\{?\w+\}?$/.test(value) ? (process.env[value.replace(/[${}]/g, "")] ?? "") : value;

const reasonOf = (error: unknown): string => {
	const e = error as { message?: string; cause?: { code?: string } };
	return e.cause?.code ? `${e.message}: ${e.cause.code}` : (e.message ?? String(error));
};

/** Reads a JSON file. A file that is not there gives undefined. A file that is not valid JSON gives undefined and a problem. */
function readJson(path: string, problems: string[]): unknown {
	if (!existsSync(path)) return undefined;
	try {
		return JSON.parse(decodeText(readFileSync(path)));
	} catch (error) {
		problems.push(`${path}: not valid JSON (${(error as Error).message}). The file is not used.`);
		return undefined;
	}
}

/** Later directories replace earlier profiles that have the same id. A file with an error is not used. */
function loadProfiles(dirs: string[], problems: string[]): Profile[] {
	const byId = new Map<string, Profile>();
	for (const dir of dirs) {
		if (!existsSync(dir)) continue;
		for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
			const path = join(dir, file);
			const value = readJson(path, problems);
			if (value === undefined) continue;
			const found = checkProfile(value);
			for (const warning of found.warnings) problems.push(`${path}: ${warning}`);
			for (const error of found.errors) problems.push(`${path}: ${error}. The file is not used.`);
			if (found.errors.length === 0) byId.set((value as Profile).id, value as Profile);
		}
	}
	return [...byId.values()];
}

export default async function (pi: ExtensionAPI) {
	const problems: string[] = [];
	const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
	const userDir = join(getAgentDir(), "model-harness");
	const configPath = join(userDir, "config.json");

	let cfg: Config | undefined;
	const rawConfig = readJson(configPath, problems);
	if (rawConfig !== undefined) {
		const found = checkConfig(rawConfig);
		for (const warning of found.warnings) problems.push(`${configPath}: ${warning}`);
		for (const error of found.errors) problems.push(`${configPath}: ${error}. The file is not used.`);
		if (found.errors.length === 0) cfg = rawConfig as Config;
	}
	let staticAliases: Record<string, string> = {};
	const aliasesPath = join(userDir, "aliases.json");
	const rawAliases = readJson(aliasesPath, problems);
	if (rawAliases !== undefined) {
		const found = checkAliases(rawAliases);
		for (const error of found.errors) problems.push(`${aliasesPath}: ${error}. The file is not used.`);
		if (found.errors.length === 0) staticAliases = rawAliases as Record<string, string>;
	}
	const profiles = loadProfiles([join(packageDir, "profiles"), join(userDir, "profiles")], problems);
	const fallback: Profile = profiles.find((p) => p.id === "_default") ?? { id: "_default", match: [] };
	const hiddenSkills = new Set(cfg?.hideSkillsInSubagents ?? ["hexaharness"]);

	// Depth marker: every child process that this pi process starts inherits depth + 1.
	// pi loads this file again for /new, /resume, /fork and /reload, so the depth of the process is kept outside this function.
	const state = processState();
	const role: Role = state.depth === 0 ? "main" : "subagent";

	const logPath = cfg?.log ? (isAbsolute(cfg.log) ? cfg.log : join(userDir, cfg.log)) : "";
	// The log has model ids, profile ids and counters only. It has no prompt, code or tool output.
	const log = (record: Record<string, unknown>) => {
		if (!logPath) return;
		try {
			appendFileSync(logPath, `${JSON.stringify({ time: new Date().toISOString(), pid: process.pid, role, ...record })}\n`);
		} catch {
			// A log problem must not stop pi.
		}
	};

	// 1. Served ids -> underlying model -> profile.
	const served: string[] = []; // ids that the user can select: the endpoint list, then ids that are only in aliases.json
	const reported = new Map<string, string>(); // served id -> model name that the endpoint reports ("root", or "model" in a response)
	const limits = new Map<string, number>(); // served id -> context limit that the endpoint reports
	let source: "endpoint" | "aliases.json" | "none" = "none";
	if (cfg) {
		try {
			const headers: Record<string, string> = {};
			for (const [name, value] of Object.entries(cfg.headers ?? {})) headers[name] = envRef(value);
			if (cfg.apiKey) headers.authorization = `Bearer ${envRef(cfg.apiKey)}`;
			const response = await fetch(`${cfg.baseUrl.replace(/\/$/, "")}/models`, {
				headers,
				signal: AbortSignal.timeout(cfg.discoveryTimeoutMs ?? 3000),
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const body = (await response.json()) as { data?: Array<Record<string, unknown>> };
			if (!Array.isArray(body.data)) throw new Error('the reply has no "data" list');
			for (const m of body.data) {
				if (typeof m.id !== "string") continue;
				served.push(m.id);
				if (typeof m.root === "string" && m.root !== m.id) reported.set(m.id, m.root);
				const limit = LIMIT_FIELDS.map((field) => m[field]).find((v) => typeof v === "number" && v > 0);
				if (limit) limits.set(m.id, limit as number);
			}
			source = "endpoint";
		} catch (error) {
			source = "aliases.json";
			problems.push(`model list request failed (${reasonOf(error)}). The ids in aliases.json are used.`);
		}
		// An id that is only in aliases.json stays selectable: a proxy can accept an alias that it does not list.
		for (const id of Object.keys(staticAliases)) if (!served.includes(id)) served.push(id);
	}
	// Name candidates of a served id, in the order of trust: the live endpoint name, aliases.json, the id itself.
	// The first candidate that matches a profile decides. So aliases.json corrects an endpoint name that matches nothing.
	const candidates = (servedId: string): string[] =>
		[reported.get(servedId), staticAliases[servedId], servedId].filter((name): name is string => typeof name === "string");
	const resolve = (servedId: string): Profile => {
		for (const name of candidates(servedId)) {
			const profile = matchProfile(profiles, name);
			if (profile) return profile;
		}
		return fallback;
	};
	const underlyingOf = (servedId: string): string =>
		candidates(servedId).find((name) => matchProfile(profiles, name)) ?? candidates(servedId)[0];

	const definitions = new Map<string, { contextWindow: unknown; maxTokens: unknown; contextFrom: string }>();
	if (cfg) {
		const chatModels = served.filter((id) => (resolve(id).kind ?? "chat") === "chat");
		pi.registerProvider(cfg.provider, {
			baseUrl: cfg.baseUrl,
			apiKey: cfg.apiKey ?? "none",
			api: cfg.api ?? "openai-completions",
			...(cfg.headers ? { headers: cfg.headers } : {}),
			models: chatModels.map((id) => {
				const profile = resolve(id);
				const fromProfile = profile.model ?? {};
				const { dropRequestFields: _notAModelField, ...fromConfig } = cfg.models?.[id] ?? {};
				const definition: Record<string, unknown> = {
					id,
					name: `${id} (${underlyingOf(id)})`,
					reasoning: false,
					input: ["text"],
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 128000,
					maxTokens: 16384,
					...fromProfile,
				};
				let contextFrom = typeof fromProfile.contextWindow === "number" ? `profile ${profile.id}` : "default";
				// The deployment can have a smaller context limit than the public model. pi fits the output limit to this window.
				const limit = limits.get(id);
				if (limit && (contextFrom === "default" || limit < (definition.contextWindow as number))) {
					definition.contextWindow = limit;
					contextFrom = "endpoint";
				}
				Object.assign(definition, fromConfig);
				if ("contextWindow" in fromConfig) contextFrom = "config.json";
				const compat = { ...(cfg.compat ?? {}), ...((fromProfile.compat as object | undefined) ?? {}), ...((fromConfig.compat as object | undefined) ?? {}) };
				if (Object.keys(compat).length > 0) definition.compat = compat;
				definitions.set(id, { contextWindow: definition.contextWindow, maxTokens: definition.maxTokens, contextFrom });
				return definition as unknown as ProviderModelConfig; // the fields come from JSON files; pi checks them at registration
			}),
		});
	}
	log({ event: "startup", config: cfg ? "found" : "none", source, served: served.length, profiles: profiles.length, problems });
	// With a terminal UI, the person gets a notification at session start and reads the list with /harness.
	// Without one (print, json, rpc), stderr is the only place that a person or a script can see.
	if (problems.length > 0 && role === "main" && !process.stdout.isTTY) {
		console.error(`model-harness: ${problems.length} configuration problem(s)\n${problems.map((p) => `  ${p}`).join("\n")}`);
	}

	// 2. Apply the profile of the selected model.
	let active: Profile | undefined;
	let activeFor = "";
	let baseTools: string[] | undefined;
	let problemsShown = false;
	const cliRestrictsTools = process.argv.some((a) => TOOL_FLAGS.includes(a));

	const profileOfModel = (provider: string, id: string): Profile =>
		cfg && provider === cfg.provider ? resolve(id) : (matchProfile(profiles, id) ?? fallback);

	const apply = (ctx: ExtensionContext, why: string) => {
		const m = ctx.model;
		if (!m) return;
		const key = `${m.provider}/${m.id}`;
		if (key === activeFor) return;
		baseTools ??= pi.getActiveTools();
		active = profileOfModel(m.provider, m.id);
		activeFor = key;
		const ours = cfg !== undefined && m.provider === cfg.provider;
		const known = new Set(pi.getAllTools().map((t) => t.name));
		const disable = new Set(active.tools?.disable ?? []);
		if (role === "subagent") disable.add("subagent"); // one level of delegation only
		// Command-line tool flags win: with such a flag the profile does not add tools.
		const enable = cliRestrictsTools ? [] : (active.tools?.enable ?? []).filter((t) => known.has(t));
		const tools = [...new Set([...baseTools.filter((t) => !disable.has(t) && t !== "parallel_execute"), ...enable])];
		pi.setActiveTools(tools);
		// The thinking level is set one time for each model selection. A later manual change stays.
		if (active.thinkingLevel) pi.setThinkingLevel(active.thinkingLevel);
		for (const name of state.exported) delete process.env[name];
		state.exported = Object.keys(active.env ?? {});
		for (const name of state.exported) process.env[name] = active.env![name];
		log({ event: "apply", why, model: key, underlying: ours ? underlyingOf(m.id) : m.id, profile: active.id, tools });
		if (ctx.hasUI) {
			try {
				ctx.ui.setStatus("model-harness", `harness: ${active.id}`);
				if (active.id === "_default" && ours) {
					ctx.ui.notify(`model-harness: no profile for ${underlyingOf(m.id)}. pi runs with its default behavior.`, "warning");
				}
				if (problems.length > 0 && !problemsShown) {
					problemsShown = true;
					ctx.ui.notify(`model-harness: ${problems.length} configuration problem(s). Run /harness to see them.`, "warning");
				}
			} catch {
				// Status display is optional.
			}
		}
	};

	pi.on("session_start", (event, ctx) => apply(ctx, `session_start:${event.reason}`));
	pi.on("model_select", (event, ctx) => apply(ctx, `model_select:${event.source}`));

	// 3. Prompt section. Pi sends only the changed section when the profile changes.
	let turns = 0;
	let warned = false;
	let textRepairs = 0;
	let emptyRepairs = 0;
	pi.on("before_agent_start", (event, ctx) => {
		apply(ctx, "before_agent_start");
		turns = 0;
		warned = false;
		textRepairs = 0;
		emptyRepairs = 0;
		const options = event.systemPromptOptions;
		if (role === "subagent" && Array.isArray(options.skills)) {
			// The main session owns the workflow skill. A subagent does not see it.
			for (let i = options.skills.length - 1; i >= 0; i--) if (hiddenSkills.has(options.skills[i].name)) options.skills.splice(i, 1);
		}
		options.sections ??= {};
		const extra = role === "subagent" && active?.subagentPrompt ? `\n${active.subagentPrompt}` : "";
		if (active?.prompt || extra) {
			options.sections.model_harness = `HARNESS-PROFILE=${active!.id}\nHARNESS-ROLE=${role}\n${active!.prompt ?? ""}${extra}`;
		} else {
			delete options.sections.model_harness;
		}
	});

	// 4. Request fields. The key is the model id in the payload, so a routed request gets the correct fields.
	pi.on("before_provider_request", (event) => {
		const payload = event.payload as Record<string, unknown> | undefined;
		if (!payload) return undefined;
		const servedId = typeof payload.model === "string" && served.includes(payload.model) ? payload.model : undefined;
		const profile = (servedId ? resolve(servedId) : undefined) ?? active;
		const fields = { ...(profile?.request ?? {}) };
		// Endpoints reject tool fields in a request that has no tools.
		if (!Array.isArray(payload.tools) || payload.tools.length === 0) for (const name of TOOL_ONLY_FIELDS) delete fields[name];
		// Fields that this deployment refuses: config.json names them for the endpoint or for one served id.
		const drop = servedId ? [...(cfg?.dropRequestFields ?? []), ...((cfg?.models?.[servedId]?.dropRequestFields as string[] | undefined) ?? [])] : [];
		if (Object.keys(fields).length === 0 && !drop.some((name) => name in payload)) return undefined;
		const next = { ...payload, ...fields };
		for (const name of drop) delete next[name];
		return next;
	});

	// 5. Drift check: the endpoint can report the underlying model in each stream chunk.
	// If a served id now points to a model with a different profile, the next run uses the new profile.
	pi.on("provider_stream_event", (event, ctx) => {
		const now = (event.data as { model?: unknown } | undefined)?.model;
		const servedId = ctx.model?.id;
		if (typeof now !== "string" || !servedId || !cfg || ctx.model?.provider !== cfg.provider) return;
		if (now === servedId || reported.get(servedId) === now) return;
		const next = matchProfile(profiles, now);
		if (!next) return;
		const before = resolve(servedId);
		const was = underlyingOf(servedId);
		reported.set(servedId, now);
		if (next.id === before.id) return;
		log({ event: "drift", served: servedId, was, now, profile: next.id });
		activeFor = ""; // apply() runs again in the next before_agent_start
	});

	// 6a. Repair: the reply has no tool call and no text, or it has a tool call as plain text. Ask again.
	pi.on("turn_end", (event) => {
		if (event.outcome !== "completed" || event.toolResults.length > 0) return undefined;
		const content = (event.message as { content?: Array<{ type: string; text?: string }> }).content ?? [];
		const text = content.map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
		const hasToolCall = content.some((c) => c.type === "toolCall");
		let instruction: string | undefined;
		if (!hasToolCall && text.trim() === "" && emptyRepairs < (active?.repair?.emptyResponse ?? 0)) {
			emptyRepairs++;
			log({ event: "repair_empty_response", repairs: emptyRepairs });
			instruction = "HARNESS-REPAIR: Your last reply had no tool call and no text. Continue the task: send the next tool call or the final answer.";
		} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < (active?.repair?.toolCallAsText ?? 0)) {
			textRepairs++;
			log({ event: "repair_tool_call_as_text", repairs: textRepairs });
			instruction = "HARNESS-REPAIR: Your last reply has a tool call as plain text. No tool ran. Send the same call again as a tool call.";
		}
		if (!instruction) return undefined;
		return {
			entries: [...event.entries, { type: "custom_message" as const, customType: "model-harness-repair", content: instruction, display: true }],
			continue: true,
		};
	});

	// 6b. Turn budget. Soft limit: one instruction to stop checking. Hard limit: block more tool calls.
	pi.on("turn_end", (event) => {
		turns++;
		const soft = active?.budget?.softTurns ?? 0;
		if (!soft || warned || turns < soft || event.toolResults.length === 0) return undefined;
		warned = true;
		log({ event: "budget_soft", turns });
		return {
			entries: [
				...event.entries,
				{
					type: "custom_message" as const,
					customType: "model-harness-budget",
					content: `HARNESS-BUDGET-REACHED after ${turns} turns. Stop checks. State the result and what is not verified.`,
					display: true,
				},
			],
			continue: true,
		};
	});
	pi.on("tool_call", () => {
		const hard = active?.budget?.hardTurns ?? 0;
		if (!hard || turns < hard) return undefined;
		log({ event: "budget_hard", turns });
		return { block: true, reason: "Turn budget is used. Give the final answer now.", terminate: true };
	});

	// 7. parallel_execute: for models whose parallel tool calls are not stable.
	pi.registerTool({
		name: "parallel_execute",
		label: "Parallel execute",
		description: "Run several independent tool calls at the same time. Each item names a tool and its arguments.",
		promptSnippet: "Run several independent tool calls at the same time",
		promptGuidelines: ["Use parallel_execute when two or more tool calls do not depend on each other."],
		defaultActive: false,
		parameters: Type.Object({
			calls: Type.Array(Type.Object({ tool: Type.String(), args: Type.Record(Type.String(), Type.Any()) }), {
				minItems: 1,
				maxItems: 8,
			}),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const started = Date.now();
			const results = await Promise.all(
				params.calls.map(async (call) => {
					if (call.tool === "parallel_execute") return { isError: true, text: "Nested parallel_execute is not permitted." };
					const outcome = await ctx.executeTool(call.tool, call.args, { signal });
					const text = outcome.result.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("");
					return { isError: outcome.isError, text };
				}),
			);
			const text = results
				.map((r, i) => `<result index="${i}" tool="${params.calls[i].tool}" status="${r.isError ? "error" : "ok"}">\n${r.text}\n</result>`)
				.join("\n");
			log({ event: "parallel_execute", calls: results.length, errors: results.filter((r) => r.isError).length, ms: Date.now() - started });
			return { content: [{ type: "text", text }], details: { ms: Date.now() - started, count: results.length } };
		},
	});

	// /harness: show what the extension resolved and applied.
	pi.registerCommand("harness", {
		description: "Show the model-harness state: model, underlying model, profile, limits, problems",
		handler: async (_args, ctx) => {
			const m = ctx.model;
			const ours = m !== undefined && cfg !== undefined && m.provider === cfg.provider;
			const definition = ours ? definitions.get(m.id) : undefined;
			const lines = [
				`model-harness  role=${role}`,
				`config: ${cfg ? configPath : `none (no provider is registered; write ${configPath})`}`,
				`model list from: ${source}`,
				m ? `model: ${m.provider}/${m.id} -> ${ours ? underlyingOf(m.id) : m.id} -> profile ${active?.id ?? "(not applied)"}` : "model: none",
				...(definition ? [`limits: context window ${definition.contextWindow} (from ${definition.contextFrom}), max output ${definition.maxTokens}`] : []),
				`active tools: ${pi.getActiveTools().join(", ")}`,
				...(served.length > 0 ? ["served models:"] : []),
				...served.map((id) => `  ${id} -> ${underlyingOf(id)} -> ${resolve(id).id}${(resolve(id).kind ?? "chat") === "chat" ? "" : " (not a chat model)"}`),
				...(problems.length > 0 ? ["problems:", ...problems.map((p) => `  ${p}`)] : []),
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
