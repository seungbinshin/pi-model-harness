#!/usr/bin/env node
// Endpoint probe for pi-model-harness.
// It reads the facts of an OpenAI-compatible endpoint that config.json, aliases.json and the profiles need:
// model names, context limits, accepted request fields and tool call behavior.
// It sends a small number of short test requests to each model and writes a Markdown report.
// The report has no API key. It has the endpoint URL only with --show-url. The test prompts are fixed text.
//
// Usage: node scripts/probe-endpoint.mjs [options]
//   --config <file>    config.json of model-harness (default: <agent dir>/model-harness/config.json)
//   --base-url <url>   endpoint base URL; replaces the value of config.json
//   --api-key <key>    API key, or "$NAME" to read an environment variable; replaces the value of config.json
//   --models a,b       probe these served ids only (default: one served id for each model)
//   --out <file>       report file (default: endpoint-facts.md in the current directory)
//   --timeout <ms>     time limit of one request (default 60000)
//   --show-url         write the endpoint URL into the report
//   --no-limit-check   do not send the request that asks for a very large output limit
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { looksLikeToolCall } from "../extensions/model-harness/guards.ts";
import { checkAliases, checkConfig, decodeText, loadProfiles, matchProfile, normalizeModelName } from "../extensions/model-harness/profile.ts";
import { envRef } from "../extensions/model-harness/resolve.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (args.includes("--help") || args.includes("-h")) {
	console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
	process.exit(0);
}

const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
const configPath = resolvePath(option("--config") ?? join(agentDir, "model-harness", "config.json"));
const userDir = dirname(configPath);
const readJson = (path) => {
	try {
		return existsSync(path) ? JSON.parse(decodeText(readFileSync(path))) : undefined;
	} catch {
		return undefined;
	}
};
const rawConfig = readJson(configPath);
const config = rawConfig !== undefined && checkConfig(rawConfig).errors.length === 0 ? rawConfig : {};
const baseUrl = (option("--base-url") ?? config.baseUrl ?? "").replace(/\/$/, "");
if (!baseUrl) {
	console.error(`No endpoint. Write ${configPath} or give --base-url <url>. See --help.`);
	process.exit(2);
}
const apiKey = envRef(option("--api-key") ?? config.apiKey ?? "");
const timeoutMs = Number(option("--timeout") ?? 60000);
const outPath = resolvePath(option("--out") ?? "endpoint-facts.md");
const limitCheck = !args.includes("--no-limit-check");

const rawAliases = readJson(join(userDir, "aliases.json"));
const aliases = rawAliases !== undefined && checkAliases(rawAliases).errors.length === 0 ? rawAliases : {};
// The same profiles as the extension. The probe does not report profile problems: /harness shows them.
const profiles = loadProfiles([join(root, "profiles"), join(userDir, "profiles")], []);

const headers = { "content-type": "application/json" };
for (const [name, value] of Object.entries(config.headers ?? {})) headers[name] = envRef(value);
if (apiKey) headers.authorization = `Bearer ${apiKey}`;

let requests = 0;
async function call(path, body) {
	requests++;
	try {
		const response = await fetch(`${baseUrl}${path}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
		const text = await response.text();
		let json;
		try {
			json = JSON.parse(text);
		} catch {}
		return { ok: response.ok, status: response.status, text, json };
	} catch (error) {
		return { ok: false, status: 0, text: "", error: error.cause?.code ? `${error.message}: ${error.cause.code}` : error.message };
	}
}
const short = (text) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
const why = (r) => (r.status === 0 ? r.error : `HTTP ${r.status}: ${short(r.json?.error?.message ?? r.json?.message ?? r.json?.detail ?? r.text)}`);
const cell = (text) => String(text).replace(/\|/g, "\\|");
const plural = (n) => `${n} tool call${n === 1 ? "" : "s"}`;
const LIMIT_FIELDS = ["max_model_len", "context_length", "context_window"];
const OK = "Reply with the word OK.";
const user = (text) => [{ role: "user", content: text }];
const tool = (name, description) => ({ type: "function", function: { name, description, parameters: { type: "object", properties: {}, required: [] } } });
const TOOLS = [tool("get_time", "Returns the current time."), tool("get_date", "Returns the current date.")];
const CHAT = "/chat/completions";

// 1. Model list.
const list = await call("/models");
const listOk = list.ok && Array.isArray(list.json?.data);
const listProblem = listOk ? undefined : list.ok ? 'the reply has no "data" list' : why(list);
if (list.status === 0) {
	console.error(`model list request failed (${listProblem}). The endpoint did not answer. No report was written.`);
	process.exit(1);
}
const served = [];
const reported = new Map();
const limits = new Map();
for (const m of listOk ? list.json.data : []) {
	if (typeof m.id !== "string") continue;
	served.push(m.id);
	if (typeof m.root === "string" && m.root !== m.id) reported.set(m.id, m.root);
	const limit = LIMIT_FIELDS.map((field) => m[field]).find((v) => typeof v === "number" && v > 0);
	if (limit) limits.set(m.id, limit);
}
for (const id of Object.keys(aliases)) if (!served.includes(id)) served.push(id);
for (const id of (option("--models") ?? "").split(",").filter(Boolean)) if (!served.includes(id)) served.push(id);

/** Which name decides the profile: the endpoint name, aliases.json, or the id. The order is the same as in the extension. */
function resolve(id) {
	const candidates = [["the endpoint", reported.get(id)], ["aliases.json", aliases[id]], ["the id", id]].filter(([, name]) => typeof name === "string");
	for (const [from, name] of candidates) {
		const profile = matchProfile(profiles, name);
		if (profile) return { profile, from, name };
	}
	return { profile: undefined, from: undefined, name: candidates[0][1] };
}
const isChat = (id) => (resolve(id).profile?.kind ?? "chat") === "chat";

// 2. Which ids get test requests: the ids of --models, or one served id for each model.
const sameAs = new Map(); // id that is not probed -> probed id of the same model
let targets = (option("--models") ?? "").split(",").filter(Boolean);
if (targets.length === 0) {
	const firstOf = new Map();
	for (const id of served.filter(isChat)) {
		const key = normalizeModelName(resolve(id).name);
		if (firstOf.has(key)) sameAs.set(id, firstOf.get(key));
		else {
			firstOf.set(key, id);
			targets.push(id);
		}
	}
}

async function probeModel(id) {
	const rows = [];
	const compat = {};
	const notes = [];
	const model = {};
	const drop = []; // request fields that this model refuses
	const base = { model: id };

	const basic = await call(CHAT, { ...base, messages: user(OK) });
	if (!basic.ok) {
		rows.push(["basic request", `failed (${why(basic)})`]);
		return { rows, compat, notes, model, drop, reachable: false };
	}
	const message = basic.json?.choices?.[0]?.message ?? {};
	const reasoningField = ["reasoning_content", "reasoning"].find((field) => typeof message[field] === "string" && message[field] !== "") ?? "none";
	const named = typeof basic.json?.model === "string" ? basic.json.model : undefined;
	rows.push(["basic request", `ok; the reply names the model "${named ?? "(no name)"}"; usage: ${basic.json?.usage ? "yes" : "no"}; reasoning field: ${reasoningField}`]);

	const stream = await call(CHAT, { ...base, messages: user(OK), stream: true, stream_options: { include_usage: true } });
	if (stream.ok) {
		rows.push(["streaming", `ok; usage in the stream: ${/"usage"\s*:\s*\{/.test(stream.text) ? "yes" : "no"}`]);
	} else {
		const plain = await call(CHAT, { ...base, messages: user(OK), stream: true });
		if (plain.ok) {
			rows.push(["streaming", `ok without stream_options; stream_options is rejected (${why(stream)})`]);
			compat.supportsUsageInStreaming = false;
		} else rows.push(["streaming", `failed (${why(plain)})`]);
	}

	const accepts = async (label, extra, messages = user(OK)) => {
		const r = await call(CHAT, { ...base, messages, ...extra });
		rows.push([label, r.ok ? "accepted" : `rejected (${why(r)})`]);
		return r.ok;
	};
	const maxTokens = await accepts("max_tokens", { max_tokens: 64 });
	const maxCompletionTokens = await accepts("max_completion_tokens", { max_completion_tokens: 64 });
	if (maxTokens && !maxCompletionTokens) compat.maxTokensField = "max_tokens";
	if (!maxTokens && maxCompletionTokens) compat.maxTokensField = "max_completion_tokens";
	if (!(await accepts("store", { store: false }))) compat.supportsStore = false;
	await accepts("developer role", {}, [{ role: "developer", content: "You are a test assistant." }, ...user(OK)]);
	if (!(await accepts("reasoning_effort", { reasoning_effort: "low" }))) compat.supportsReasoningEffort = false;
	if (!(await accepts("top_k", { top_k: 20 }))) drop.push("top_k");
	if (!(await accepts("chat_template_kwargs", { chat_template_kwargs: { enable_thinking: false } }))) {
		notes.push(`${id}: "chat_template_kwargs" is rejected: a profile with "thinkingFormat": "qwen-chat-template" cannot set the thinking mode on this endpoint.`);
	}

	// The message shape that each tool loop of pi sends: an assistant message with a tool call, then the tool result.
	const roundTrip = (content, withName, assistantExtra = {}) => [
		...user("PROBE-ROUNDTRIP What time is it? Use the tool."),
		{ role: "assistant", content, ...assistantExtra, tool_calls: [{ id: "call_probe_1", type: "function", function: { name: "get_time", arguments: "{}" } }] },
		{ role: "tool", tool_call_id: "call_probe_1", ...(withName ? { name: "get_time" } : {}), content: "12:00" },
	];
	let form; // [content, withName] of the round trip that the endpoint accepted
	const one = await call(CHAT, { ...base, messages: user("PROBE-TOOL Call the tool get_time now. Do not answer with text."), tools: [TOOLS[0]] });
	if (!one.ok) {
		rows.push(["tool call", `failed (${why(one)})`]);
		notes.push(`${id}: a request with tools fails. A coding agent cannot work with this model until the endpoint accepts tools.`);
	} else {
		const reply = one.json?.choices?.[0]?.message ?? {};
		if ((reply.tool_calls?.length ?? 0) > 0) rows.push(["tool call", "structured tool call"]);
		else if (looksLikeToolCall(String(reply.content ?? ""))) {
			rows.push(["tool call", "tool call as plain text; no structured tool call"]);
			notes.push(`${id}: the tool call arrives as plain text. Set "repair.toolCallAsText" in the profile, and ask the endpoint owner for a tool call parser.`);
		} else rows.push(["tool call", "no tool call; the reply is text"]);

		if (!(await accepts("tool_choice: auto", { tools: [TOOLS[0]], tool_choice: "auto" }, user("PROBE-TOOL Call the tool get_time now.")))) drop.push("tool_choice");
		const both = await call(CHAT, { ...base, messages: user("PROBE-PARALLEL Call the tools get_time and get_date in the same reply."), tools: TOOLS });
		rows.push(["parallel tool calls", both.ok ? `${plural(both.json?.choices?.[0]?.message?.tool_calls?.length ?? 0)} in one reply` : `failed (${why(both)})`]);
		const single = await call(CHAT, { ...base, messages: user("PROBE-PARALLEL Call the tools get_time and get_date in the same reply."), tools: TOOLS, parallel_tool_calls: false });
		rows.push(["parallel_tool_calls: false", single.ok ? `accepted; ${plural(single.json?.choices?.[0]?.message?.tool_calls?.length ?? 0)} in one reply` : `rejected (${why(single)})`]);
		if (!single.ok) drop.push("parallel_tool_calls");

		// The four forms without reasoning_content. When all four fail, the four forms again with reasoning_content on the
		// assistant message: an endpoint that needs the field refuses every form without it.
		const FORMS = [[null, false], ["", false], [null, true], ["", true]];
		let firstFailure;
		let passed;
		for (const withReasoning of [false, true]) {
			for (const [content, withName] of FORMS) {
				const r = await call(CHAT, { ...base, messages: roundTrip(content, withName, withReasoning ? { reasoning_content: "(probe)" } : {}), tools: [TOOLS[0]] });
				if (!r.ok) {
					if (!withReasoning) firstFailure = r; // the reason of the row: the last form without reasoning_content
					continue;
				}
				form = [content, withName];
				passed = [withReasoning ? "reasoning_content on the assistant message" : undefined, content === "" ? '"" as the assistant content' : undefined, withName ? "a name on the tool result" : undefined].filter(Boolean);
				if (content === "") compat.requiresNonNullAssistantContent = true;
				if (withName) compat.requiresToolResultName = true;
				break;
			}
			if (passed) break;
		}
		rows.push(["tool result round trip", passed ? (passed.length ? `ok with ${passed.join(" and ")}` : "ok") : `failed (${why(firstFailure)})`]);
	}

	// pi sends an assistant message back with "reasoning_content" when the reply had it, or when the compat flag
	// requiresReasoningContentOnAssistantMessages is set. Some servers need the field, and some refuse it.
	// The same round trip two times: with the field and without it. Without an accepted form: "" as the content and a name on the tool result.
	const [formContent, formName] = form ?? ["", true];
	const withReasoning = await call(CHAT, { ...base, messages: roundTrip(formContent, formName, { reasoning_content: "(probe)" }), tools: [TOOLS[0]] });
	const withoutReasoning = await call(CHAT, { ...base, messages: roundTrip(formContent, formName), tools: [TOOLS[0]] });
	if (withReasoning.ok && withoutReasoning.ok) rows.push(["reasoning pass-back", "accepted with and without reasoning_content"]);
	else if (withReasoning.ok) {
		rows.push(["reasoning pass-back", "needs reasoning_content"]);
		compat.requiresReasoningContentOnAssistantMessages = true;
	} else if (withoutReasoning.ok) {
		rows.push(["reasoning pass-back", "rejects reasoning_content"]);
		notes.push(`${id}: an assistant message with "reasoning_content" is rejected. pi sends this field back when a reply of the model had it (see "reasoning field" in the row "basic request"), and when "requiresReasoningContentOnAssistantMessages" is set. Then the next request fails.`);
	} else rows.push(["reasoning pass-back", `failed (${why(withReasoning)})`]);

	const limitField = maxTokens ? "max_tokens" : maxCompletionTokens ? "max_completion_tokens" : undefined;
	if (limitCheck && limitField) {
		const large = await call(CHAT, { ...base, messages: user(OK), [limitField]: 4000000 });
		if (large.ok) rows.push(["very large output limit", "accepted (no limit information)"]);
		else {
			const text = why(large);
			const context = text.match(/maximum context length (?:is|of) (\d+)/i);
			const output = text.match(/(?:less than or equal to|at most|must be <=|maximum value (?:is|of))\s*(\d+)/i);
			if (context) {
				rows.push(["very large output limit", `rejected; the endpoint names the context limit ${context[1]}`]);
				if (!limits.has(id)) model.contextWindow = Number(context[1]);
			} else if (output) {
				rows.push(["very large output limit", `rejected; the endpoint names the output limit ${output[1]}`]);
				model.maxTokens = Number(output[1]);
			} else rows.push(["very large output limit", `rejected (${text})`]);
		}
	}
	return { rows, compat, notes, model, drop, reachable: true, named };
}

const results = new Map();
for (const id of targets) {
	const before = requests;
	process.stderr.write(`probing ${id} ... `);
	results.set(id, await probeModel(id));
	process.stderr.write(`${requests - before} requests\n`);
}
const reachable = [...results.entries()].filter(([, r]) => r.reachable);

// 3. Suggested values. A compat flag or a refused field that every probed model has goes to the endpoint level.
const suggestion = {};
const commonCompat = {};
let commonDrop = [];
if (reachable.length > 0) {
	for (const [key, value] of Object.entries(reachable[0][1].compat)) {
		if (reachable.every(([, r]) => r.compat[key] === value)) commonCompat[key] = value;
	}
	commonDrop = reachable[0][1].drop.filter((field) => reachable.every(([, r]) => r.drop.includes(field)));
}
if (Object.keys(commonCompat).length > 0) suggestion.compat = commonCompat;
if (commonDrop.length > 0) suggestion.dropRequestFields = commonDrop;
for (const [id, r] of reachable) {
	const own = Object.fromEntries(Object.entries(r.compat).filter(([key]) => !(key in commonCompat)));
	const ownDrop = r.drop.filter((field) => !commonDrop.includes(field));
	const fields = { ...r.model, ...(Object.keys(own).length > 0 ? { compat: own } : {}), ...(ownDrop.length > 0 ? { dropRequestFields: ownDrop } : {}) };
	if (Object.keys(fields).length === 0) continue;
	suggestion.models ??= {};
	for (const served of [id, ...[...sameAs.entries()].filter(([, probed]) => probed === id).map(([other]) => other)]) suggestion.models[served] = fields;
}

const notes = [];
for (const id of served.filter(isChat)) {
	const { profile, from } = resolve(id);
	const named = results.get(id)?.named;
	const liveName = reported.has(id) || (named !== undefined && named !== id);
	if (!profile && !liveName) notes.push(`${id}: the endpoint gives no model name, and no profile matches the id. Add "${id}": "<model name>" to aliases.json.`);
	else if (!profile) notes.push(`${id}: no profile matches "${reported.get(id) ?? named}". pi runs this model with its default behavior. Add a profile, or add "${id}": "<model name>" to aliases.json if a profile for the model exists.`);
	else if (from === "aliases.json" && !liveName) notes.push(`${id}: the profile comes from aliases.json. The endpoint gives no model name, so a changed target cannot be found automatically. Keep aliases.json correct.`);
}
for (const [id, limit] of limits) if (isChat(id)) notes.push(`${id}: the model list gives the context limit ${limit}. The extension uses it automatically.`);
for (const [, r] of results) notes.push(...r.notes);

const profileCell = (id) => {
	const { profile, from } = resolve(id);
	if (!profile) return "no profile";
	if ((profile.kind ?? "chat") !== "chat") return `${profile.id} (not a chat model)`;
	return from === "the endpoint" ? profile.id : `${profile.id} (from ${from})`;
};
const lines = [
	"# Endpoint facts for pi-model-harness",
	"",
	`- Date: ${new Date().toISOString().slice(0, 10)}`,
	`- Endpoint: ${args.includes("--show-url") ? baseUrl : "(not written; use --show-url)"}`,
	`- Model list: ${listOk ? `ok, ${list.json.data.length} models` : `failed (${listProblem}); the ids come from aliases.json and --models`}`,
	`- Test requests sent: ${requests}`,
	"",
	"## Served models",
	"",
	"| Served id | Endpoint name | Context limit | Profile |",
	"|---|---|---|---|",
	...served.map((id) => `| ${cell(id)} | ${cell(reported.get(id) ?? "-")} | ${limits.get(id) ?? "-"} | ${cell(profileCell(id))} |`),
	"",
	'"Endpoint name" is the "root" field of the model list. "-" means that the endpoint does not give it.',
	"",
	"## Probe results",
	"",
	...[...results.entries()].flatMap(([id, r]) => [`### ${id}`, "", "| Check | Result |", "|---|---|", ...r.rows.map(([check, result]) => `| ${cell(check)} | ${cell(result)} |`), ""]),
	...(sameAs.size > 0 ? ["Not probed:", "", ...[...sameAs.entries()].map(([id, probed]) => `- ${id}: same model as ${probed}. Not probed.`), ""] : []),
	"## Suggested config.json values",
	"",
	"Merge these values into config.json. An empty object means that no change is necessary.",
	"",
	"```json",
	JSON.stringify(suggestion, null, 2),
	"```",
	"",
	"## Notes",
	"",
	...(notes.length > 0 ? notes.map((note) => `- ${note}`) : ["- None."]),
	"",
	"## Checks to do by hand",
	"",
	"The probe cannot find these facts. Find them by hand, and keep them with this report.",
	"",
	"- The API kind of the proxy (chat completions or responses), and its upstream address.",
	"- The limits for each model that the endpoint does not report: tokens for each request, requests for each minute, requests at the same time.",
	"- The serving settings of each locally served model: engine and version, tool call parser, multi-token prediction.",
	'- The purpose of each served id that has no profile, and of each id whose name ends in "-batch".',
	"- Python 3.12 or later, and a package index that the HexaHarness launcher can use.",
	"",
];
writeFileSync(outPath, lines.join("\n"));
console.log(`report: ${outPath}`);
process.exit(reachable.length > 0 || (targets.length === 0 && listOk) ? 0 : 1);
