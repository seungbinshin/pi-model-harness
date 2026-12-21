/**
 * model-harness: applies a per-model harness profile in stock pi.
 *
 * One process is one pi session (a main session or a subagent).
 *   1. Startup: read the served model list, map each served id (alias) to a profile, register the provider.
 *   2. session_start / model_select: apply the profile of ctx.model (tools, thinking level, environment).
 *      session_tree: set the tools of the profile again.
 *   3. before_agent_start: put the profile prompt into its own system prompt section.
 *   4. before_provider_request: merge request fields (the key is the model id in the payload).
 *   5. provider_stream_event: find a changed alias target from the model name in the response.
 *   6. message_end / turn_end / agent_settled / tool_call: response repair, soft and hard turn budget.
 *   7. parallel_execute: one tool call that runs several tool calls at the same time.
 *
 * This file connects the pi events. The logic is in the modules:
 *   profile.ts   profile files, checks of the settings files, model name matching
 *   resolve.ts   the served model list, and served id -> underlying model -> profile (1, 4, 5)
 *   apply.ts     process depth, active tools and their records, environment variables (2)
 *   guards.ts    response repair and turn budget (6)
 *   parallel.ts  the parallel_execute tool (7)
 *
 * User files: <agent dir>/model-harness/{config.json, aliases.json, profiles/*.json}
 * Bundled profiles: <package>/profiles/*.json. A user profile with the same id replaces a bundled one.
 * A profile prompt can name an .md file. The bundled prompts are in <package>/profiles/prompts/.
 *
 * Evaluation variables (eval/run.mjs sets them). The extension reads them one time when it loads.
 * Child pi processes inherit them, so a subagent uses the same variant and the same log.
 *   MODEL_HARNESS_PROFILES_DIR  replaces <agent dir>/model-harness/profiles. The bundled profiles still load first.
 *   MODEL_HARNESS_BASELINE=1    no profile file is loaded: every model gets _default. Wins over MODEL_HARNESS_PROFILES_DIR.
 *   MODEL_HARNESS_LOG           the log file; replaces "log" of config.json.
 */
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext, ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ToolRecord } from "./apply.ts";
import { computeTools, exportEnv, processState, recordsOf, restoreBase, sameTools, TOOL_FLAGS, TOOL_RECORD_TYPE } from "./apply.ts";
import { RunGuards, type RepairFailure, type TurnFacts } from "./guards.ts";
import { registerParallelExecute } from "./parallel.ts";
import type { Config, Profile } from "./profile.ts";
import { checkAliases, checkConfig, decodeText, loadProfiles, matchProfile } from "./profile.ts";
import { discoverModels, Resolver } from "./resolve.ts";

type Role = "main" | "subagent";

const TOOL_ONLY_FIELDS = ["tool_choice", "parallel_tool_calls"];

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

function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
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
	// The evaluation variables (see the top of this file).
	const baseline = process.env.MODEL_HARNESS_BASELINE === "1";
	const variantDir = process.env.MODEL_HARNESS_PROFILES_DIR ? resolvePath(process.env.MODEL_HARNESS_PROFILES_DIR) : "";
	const evalLog = process.env.MODEL_HARNESS_LOG ?? "";
	const profileDirs = [join(packageDir, "profiles")];
	if (!variantDir) profileDirs.push(join(userDir, "profiles"));
	else if (isDirectory(variantDir)) profileDirs.push(variantDir);
	else if (!baseline) problems.push(`MODEL_HARNESS_PROFILES_DIR: the directory ${variantDir} is not there. Only the bundled profiles are used.`);
	// The baseline is pi without a profile. config.json and aliases.json still apply: they are facts of the deployment.
	const profiles = baseline ? [] : loadProfiles(profileDirs, problems);
	const fallback: Profile = profiles.find((p) => p.id === "_default") ?? { id: "_default", match: [] };
	const hiddenSkills = new Set(cfg?.hideSkillsInSubagents ?? ["hexaharness"]);

	// Depth marker: every child process that this pi process starts inherits depth + 1.
	// pi loads this file again for /new, /resume, /fork and /reload, so the depth of the process is kept outside this function.
	const state = processState();
	const role: Role = state.depth === 0 ? "main" : "subagent";

	const logSetting = evalLog || cfg?.log; // a relative path is relative to <agent dir>/model-harness
	const logPath = logSetting ? (isAbsolute(logSetting) ? logSetting : join(userDir, logSetting)) : "";
	// The log has model ids, profile ids and counters only. It has no prompt, code or tool output.
	const log = (record: Record<string, unknown>) => {
		if (!logPath) return;
		try {
			appendFileSync(logPath, `${JSON.stringify({ time: new Date().toISOString(), pid: process.pid, role, ...record })}\n`);
		} catch {
			// A log problem must not stop pi.
		}
	};

	// 1. Served ids -> underlying model -> profile. Without config.json no id is served.
	// The model list gives the served ids. aliases.json adds ids, also when the request fails.
	const discovery = cfg ? await discoverModels(cfg.baseUrl, { apiKey: cfg.apiKey, headers: cfg.headers, timeoutMs: cfg.discoveryTimeoutMs }) : undefined;
	if (discovery && !discovery.ok) problems.push(`model list request failed (${discovery.reason}). The ids in aliases.json are used.`);
	const source = !discovery ? "none" : discovery.ok ? "endpoint" : "aliases.json";
	const resolver = new Resolver({ profiles, fallback, served: discovery?.ok ? discovery.models : [], aliases: cfg ? staticAliases : {} });

	const definitions = new Map<string, { contextWindow: unknown; maxTokens: unknown; contextFrom: string }>();
	if (cfg) {
		pi.registerProvider(cfg.provider, {
			baseUrl: cfg.baseUrl,
			apiKey: cfg.apiKey ?? "none",
			api: cfg.api ?? "openai-completions",
			...(cfg.headers ? { headers: cfg.headers } : {}),
			models: resolver.chatModelIds().map((id) => {
				const profile = resolver.profileFor(id);
				const fromProfile = profile.model ?? {};
				const { dropRequestFields: _notAModelField, ...fromConfig } = cfg.models?.[id] ?? {};
				const definition: Record<string, unknown> = {
					id,
					name: `${id} (${resolver.underlying(id)})`,
					reasoning: false,
					input: ["text"],
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 128000,
					maxTokens: 16384,
					...fromProfile,
				};
				let contextFrom = typeof fromProfile.contextWindow === "number" ? `profile ${profile.id}` : "default";
				// The deployment can have a smaller context limit than the public model. pi fits the output limit to this window.
				const limit = resolver.limitOf(id);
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
	log({ event: "startup", config: cfg ? "found" : "none", source, served: resolver.servedIds().length, profiles: profiles.length, problems });
	// With a terminal UI, the person gets a notification at session start and reads the list with /harness.
	// Without one (print, json, rpc), stderr is the only place that a person or a script can see.
	if (problems.length > 0 && role === "main" && !process.stdout.isTTY) {
		console.error(`model-harness: ${problems.length} configuration problem(s)\n${problems.map((p) => `  ${p}`).join("\n")}`);
	}

	// 2. Apply the profile of the selected model.
	// The profile changes the tools relative to the base tools: the tools that pi and the person selected.
	// pi keeps the active tools at /reload, and gives a session with a transcript the tools of its last request
	// (--continue, /resume, a fork, tree navigation). These lists hold the changes of the profile that set them.
	// Thus the extension records what it set (state.lastTools in this process, a custom entry in the session),
	// and undoes the record on the active tools when a session starts or tree navigation changes the branch.
	let active: Profile | undefined;
	let activeFor = "";
	let baseTools: string[] | undefined;
	let problemsShown = false;
	const cliRestrictsTools = process.argv.some((a) => TOOL_FLAGS.includes(a));

	const profileOfModel = (provider: string, id: string): Profile =>
		cfg && provider === cfg.provider ? resolver.profileFor(id) : (matchProfile(profiles, id) ?? fallback);

	/** The newest tool record of the current session branch: the record of the last request of the branch. */
	const sessionRecord = (ctx: ExtensionContext): ToolRecord | undefined => {
		try {
			return recordsOf(ctx.sessionManager.getBranch())[0];
		} catch {
			return undefined; // A session problem must not stop pi. Without a record, the active tools are the base.
		}
	};
	/**
	 * The record to undo on the active tools. After a reload, pi kept the list that the extension set in this process.
	 * Otherwise pi built or restored the list from the session, and the record of this process can be of another session.
	 * With a command-line tool flag, the flags define the tools of this process: a session record is not used.
	 */
	const recordFor = (ctx: ExtensionContext, reload: boolean): ToolRecord | undefined => {
		if (reload && state.lastTools) return state.lastTools;
		if (cliRestrictsTools) return undefined;
		return sessionRecord(ctx);
	};

	/** Sets the tools of a profile on the base tools, and records what the extension set. */
	const setTools = (profile: Profile, base: string[]): string[] => {
		const tools = computeTools({ baseTools: base, knownTools: pi.getAllTools().map((t) => t.name), profile, role, cliRestrictsTools });
		pi.setActiveTools(tools);
		state.lastTools = { base, applied: tools };
		return tools;
	};
	const logApply = (why: string, m: { provider: string; id: string }, profile: Profile, tools: string[]) =>
		log({ event: "apply", why, model: `${m.provider}/${m.id}`, underlying: cfg && m.provider === cfg.provider ? resolver.underlying(m.id) : m.id, profile: profile.id, tools });

	const apply = (ctx: ExtensionContext, why: string) => {
		const m = ctx.model;
		if (!m) return;
		const key = `${m.provider}/${m.id}`;
		if (key === activeFor) return;
		baseTools ??= pi.getActiveTools(); // before a session_start event, the active tools are the base
		active = profileOfModel(m.provider, m.id);
		activeFor = key;
		const ours = cfg !== undefined && m.provider === cfg.provider;
		const tools = setTools(active, baseTools);
		// The thinking level is set one time for each model selection and session start. A later manual change stays until then.
		if (active.thinkingLevel) pi.setThinkingLevel(active.thinkingLevel);
		exportEnv(active, state);
		logApply(why, m, active, tools);
		// In the baseline every model has _default on purpose: no warning.
		const noProfile = active.id === "_default" && ours && !baseline ? `model-harness: no profile for ${resolver.underlying(m.id)}. pi runs with its default behavior.` : "";
		// Without a UI (print or json mode), stderr is the only place that a person or a script can see.
		if (noProfile && !ctx.hasUI && role === "main") console.error(noProfile);
		if (ctx.hasUI) {
			try {
				ctx.ui.setStatus("model-harness", `harness: ${active.id}`);
				if (noProfile) ctx.ui.notify(noProfile, "warning");
				if (problems.length > 0 && !problemsShown) {
					problemsShown = true;
					ctx.ui.notify(`model-harness: ${problems.length} configuration problem(s). Run /harness to see them.`, "warning");
				}
			} catch {
				// Status display is optional.
			}
		}
	};

	// A session starts (every reason): pi kept or restored the active tools. Undo the record on them,
	// then apply the profile again, also when the model did not change.
	pi.on("session_start", (event, ctx) => {
		baseTools = restoreBase(pi.getActiveTools(), recordFor(ctx, event.reason === "reload"));
		activeFor = "";
		apply(ctx, `session_start:${event.reason}`);
	});
	// Tree navigation: pi gave the session the tools of the last request on the new branch. The model did not change:
	// set the tools of the active profile again. The thinking level that the person set and the environment stay.
	pi.on("session_tree", (_event, ctx) => {
		baseTools = restoreBase(pi.getActiveTools(), recordFor(ctx, false));
		if (active && ctx.model) logApply("session_tree", ctx.model, active, setTools(active, baseTools));
	});
	pi.on("model_select", (event, ctx) => apply(ctx, `model_select:${event.source}`));

	/** Writes state.lastTools to the session when the newest record of the branch is different. */
	const recordTools = (ctx: ExtensionContext) => {
		const last = state.lastTools;
		if (!last) return;
		const newest = sessionRecord(ctx);
		if (newest && sameTools(newest.base, last.base) && sameTools(newest.applied, last.applied)) return; // the session has this record
		if (!newest && sameTools(last.base, last.applied)) return; // the profiles changed no tool: the session gets no entry
		try {
			pi.appendEntry(TOOL_RECORD_TYPE, last);
		} catch {
			// A session problem must not stop pi. Without the record, the active tools are the base at the next session start.
		}
	};

	// 3. Prompt section. Pi sends only the changed section when the profile changes.
	const guards = new RunGuards(); // the counters of one run (6)
	pi.on("before_agent_start", (event, ctx) => {
		apply(ctx, "before_agent_start");
		recordTools(ctx);
		guards.reset();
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
	pi.on("before_provider_request", (event, ctx) => {
		const payload = event.payload as Record<string, unknown> | undefined;
		if (!payload) return undefined;
		const servedId = typeof payload.model === "string" && resolver.has(payload.model) ? payload.model : undefined;
		// Drift changes the next run. For this run keep the selected model's request fields in sync with its prompt and tools.
		const selected = ctx.model?.provider === cfg?.provider && ctx.model?.id === servedId;
		const profile = servedId && !selected ? resolver.profileFor(servedId) : active;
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
		const was = resolver.underlying(servedId);
		if (!resolver.noteReported(servedId, now)) return;
		log({ event: "drift", served: servedId, was, now, profile: resolver.profileFor(servedId).id });
		activeFor = ""; // apply() runs again in the next before_agent_start
	});

	// 6. Only message_end can mark the finalized assistant reply as failed for pi and its subagent tool.
	// At turn_end pi has already persisted it. Use that boundary for counters, logs and continuations.
	const facts = (content: Array<{ type: string; text?: string }>, completed: boolean, toolResultCount: number): TurnFacts => ({
		completed,
		toolResultCount,
		text: content.map((c) => (c.type === "text" ? (c.text ?? "") : "")).join(""),
		hasToolCall: content.some((c) => c.type === "toolCall"),
	});
	const logFailure = (failure: RepairFailure) => log({ event: "repair_failed", ...failure, turns: guards.turns, profile: active?.id });
	pi.on("message_end", ({ message }) => {
		if (message.role !== "assistant" || message.stopReason === "error" || message.stopReason === "aborted" || message.stopReason === "length") return;
		const failure = guards.onAssistantEnd(facts(message.content, true, 0), active);
		if (!failure) return;
		// A stable, non-retryable diagnostic. Never include the malformed call or its arguments.
		const cause = failure.reason === "hard_limit" ? "turn budget reached" : "retry budget exhausted";
		const hint = failure.kind === "toolCallAsText" ? "No tool ran for this reply. Check the tool call parser." : "The reply is empty. Check the endpoint and output limit.";
		const errorMessage = `HARNESS-REPAIR-FAILED: ${failure.kind}, ${cause}. ${hint}`;
		return { message: { ...message, stopReason: "error" as const, errorMessage } };
	});
	pi.on("agent_settled", (event) => {
		const failure = guards.onSettled(event.aborted);
		if (failure) logFailure(failure);
	});
	pi.on("turn_end", (event) => {
		if (event.message.role !== "assistant") return;
		const action = guards.onTurnEnd(facts(event.message.content, event.outcome === "completed" && event.message.stopReason !== "length", event.toolResults.length), active);
		if (!action) return undefined;
		if (action.kind === "repair_failed") {
			logFailure(action.failure);
			return;
		}
		const budget = action.kind === "budget_soft";
		log({ event: action.kind, [budget ? "turns" : "repairs"]: action.count });
		const message = { type: "custom_message" as const, customType: budget ? "model-harness-budget" : "model-harness-repair", content: action.instruction, display: true };
		return { entries: [...event.entries, message], continue: true };
	});
	// Hard turn limit: block more tool calls and end the run.
	pi.on("tool_call", () => {
		const stop = guards.onToolCall(active);
		if (!stop) return undefined;
		log({ event: "budget_hard", turns: stop.turns });
		return { block: true, reason: stop.reason, terminate: true };
	});

	// 7. parallel_execute: for models whose parallel tool calls are not stable.
	registerParallelExecute(pi, log);

	// /harness: show what the extension resolved and applied.
	const evaluationLines = [
		...(variantDir ? [`profiles from: ${variantDir}${baseline ? " (not used: MODEL_HARNESS_BASELINE=1)" : ""}`] : []),
		...(baseline ? ["baseline: every model uses _default"] : []),
		...(evalLog ? [`log: ${logPath}`] : []),
	];
	pi.registerCommand("harness", {
		description: "Show the model-harness state: model, underlying model, profile, limits, problems",
		handler: async (_args, ctx) => {
			const m = ctx.model;
			const ours = m !== undefined && cfg !== undefined && m.provider === cfg.provider;
			const definition = ours ? definitions.get(m.id) : undefined;
			const served = resolver.servedIds();
			const lines = [
				`model-harness  role=${role}`,
				`config: ${cfg ? configPath : `none (no provider is registered; write ${configPath})`}`,
				`model list from: ${source}`,
				...evaluationLines,
				m ? `model: ${m.provider}/${m.id} -> ${ours ? resolver.underlying(m.id) : m.id} -> profile ${active?.id ?? "(not applied)"}` : "model: none",
				...(definition ? [`limits: context window ${definition.contextWindow} (from ${definition.contextFrom}), max output ${definition.maxTokens}`] : []),
				`active tools: ${pi.getActiveTools().join(", ")}`,
				...(served.length > 0 ? ["served models:"] : []),
				...served.map((id) => `  ${id} -> ${resolver.underlying(id)} -> ${resolver.profileFor(id).id}${(resolver.profileFor(id).kind ?? "chat") === "chat" ? "" : " (not a chat model)"}`),
				...(problems.length > 0 ? ["problems:", ...problems.map((p) => `  ${p}`)] : []),
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
