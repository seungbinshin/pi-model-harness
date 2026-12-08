// Checks the checks. Each entry removes one behavior from the extension and names the checks that must then fail.
// A check that still passes after its behavior is removed does not test that behavior.
// A named check that is skipped (for example T6 without HEXA_SKILL_DIR) is not counted. An entry is CAUGHT when
// one or more of its named checks ran and each check that ran failed.
// An entry changes the file that "file" names (a path from the repository root). The default is the extension file.
// Usage: node tests/mutation.mjs [entry number ...]     (each changed file is restored after each entry)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_FILE = "extensions/model-harness/index.ts";
const originals = new Map(); // path of a changed file -> its text before the first change

const MUTATIONS = [
	{ fail: ["T1b"], what: "endpoint compat flags are not merged", find: "const compat = { ...(cfg.compat ?? {}), ", put: "const compat = { " },
	{ fail: ["T1c"], what: "the API key of the model list request is not read from the environment", find: "headers.authorization = `Bearer ${envRef(cfg.apiKey)}`", put: "headers.authorization = `Bearer ${cfg.apiKey}`" },
	{ fail: ["T2", "T8"], what: "every process has the role main", find: 'const role: Role = state.depth === 0 ? "main" : "subagent";', put: 'const role = "main" as Role;' },
	{ fail: ["T3"], what: "the profile is applied one time only", find: "if (key === activeFor) return;", put: "if (activeFor) return;" },
	{ fail: ["T4b"], what: "no soft turn limit", find: "if (!soft || warned || turns < soft || event.toolResults.length === 0) return undefined;", put: "return undefined;" },
	{ fail: ["T4c"], what: "no hard turn limit", find: "if (!hard || turns < hard) return undefined;", put: "if (hard >= 0) return undefined;" },
	{ fail: ["T4e"], what: "tool-only fields stay in a request without tools", find: "for (const name of TOOL_ONLY_FIELDS) delete fields[name];", put: "void TOOL_ONLY_FIELDS;" },
	{ fail: ["T5a"], what: 'the "root" field of the model list is not read', find: 'if (typeof m.root === "string" && m.root !== m.id) reported.set(m.id, m.root);', put: "" },
	{ fail: ["T5b"], what: "an HTTP error status of the model list is not reported", find: "if (!response.ok) throw new Error(`HTTP ${response.status}`);", put: "" },
	{ fail: ["T5c"], what: "a changed alias target does not apply the profile again", find: 'activeFor = ""; // apply() runs again in the next before_agent_start', put: "" },
	{ fail: ["T5d"], what: "the model list request has no time limit", find: "signal: AbortSignal.timeout(cfg.discoveryTimeoutMs ?? 3000),", put: "" },
	{ fail: ["T5f"], what: "ids that are only in aliases.json are not served", find: "for (const id of Object.keys(staticAliases)) if (!served.includes(id)) served.push(id);", put: "" },
	{ fail: ["T5g"], what: "aliases.json is not tried when the endpoint name matches no profile", find: "[reported.get(servedId), staticAliases[servedId], servedId]", put: "[reported.get(servedId) ?? staticAliases[servedId], servedId]" },
	{ fail: ["T6", "T3d"], what: "profile environment variables are not exported", find: "for (const name of state.exported) process.env[name] = active.env![name];", put: "" },
	{ fail: ["T7"], what: "no repair of a tool call that arrives as text", find: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < (active?.repair?.toolCallAsText ?? 0)) {", put: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < 0) {" },
	{ fail: ["T7b"], what: "the text repair has no limit", find: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < (active?.repair?.toolCallAsText ?? 0)) {", put: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && (active?.repair?.toolCallAsText ?? 0) > 0) {" },
	{ fail: ["T8"], what: "a subagent keeps the subagent tool", find: 'if (role === "subagent") disable.add("subagent"); // one level of delegation only', put: "" },
	{ fail: ["T10"], what: "no repair of an empty reply", find: 'if (!hasToolCall && text.trim() === "" && emptyRepairs < (active?.repair?.emptyResponse ?? 0)) {', put: 'if (!hasToolCall && text.trim() === "" && emptyRepairs < 0) {' },
	{ fail: ["T11"], what: "/harness does not show the limits", find: "...(definition ? [`limits: context window", put: "...(definition && false ? [`limits: context window" },
	{ fail: ["T13"], what: "embedding and reranker models are registered as chat models", find: '.filter((id) => (resolve(id).kind ?? "chat") === "chat");', put: ";" },
	{ fail: ["T14"], what: "the context limit of the endpoint is not read", find: "if (limit) limits.set(m.id, limit as number);", put: "" },
	{ fail: ["T15"], what: "config.json model fields are not applied", find: "Object.assign(definition, fromConfig);", put: "" },
	{ fail: ["T16"], what: "a profile file with an error is used", file: "extensions/model-harness/profile.ts", find: "if (found.errors.length > 0) continue;", put: "" },
	{ fail: ["T18"], what: "request fields that the endpoint refuses are not dropped", find: "for (const name of drop) delete next[name];", put: "" },
	{ fail: ["T20"], what: "a byte order mark in a settings file is not removed", find: "return JSON.parse(decodeText(readFileSync(path)));", put: 'return JSON.parse(readFileSync(path, "utf8"));' },
	{ fail: ["T17"], what: "a config.json with an error is used", find: "if (found.errors.length === 0) cfg = rawConfig as Config;", put: "cfg = rawConfig as Config;" },
	{ fail: ["T5e"], what: "no warning on stderr for a model without a profile", find: 'if (noProfile && !ctx.hasUI && role === "main") console.error(noProfile);', put: "" },
	{ fail: ["T4f"], what: "a nested parallel_execute item runs", find: 'if (call.tool === "parallel_execute") return { isError: true, text: "Nested parallel_execute is not permitted." };', put: "" },
	{ fail: ["T3b"], what: "the profile adds tools when the command line limits the tools", find: "const enable = cliRestrictsTools ? [] : (active.tools?.enable ?? []).filter((t) => known.has(t));", put: "const enable = (active.tools?.enable ?? []).filter((t) => known.has(t));" },
	{ fail: ["T3c"], what: "the thinking level of the profile is not set", find: "if (active.thinkingLevel) pi.setThinkingLevel(active.thinkingLevel);", put: "" },
	{ fail: ["T3d"], what: "the environment variables of the earlier profile are not removed", find: "for (const name of state.exported) delete process.env[name];", put: "" },
	{ fail: ["T21"], what: "a prompt that names an .md file is not read", file: "extensions/model-harness/profile.ts", find: "if (named === undefined || !PROMPT_FILE.test(named)) continue;", put: "continue;" },
	{ fail: ["T3b"], what: "parallel_execute that the command line names is removed", find: '(cliRestrictsTools || t !== "parallel_execute")', put: 't !== "parallel_execute"' },
];

const only = process.argv.slice(2).map(Number);
let missed = 0;
try {
	MUTATIONS.forEach((m, index) => {
		if (only.length > 0 && !only.includes(index + 1)) return;
		const file = join(root, m.file ?? DEFAULT_FILE);
		if (!originals.has(file)) originals.set(file, readFileSync(file, "utf8"));
		const original = originals.get(file);
		if (original.split(m.find).length !== 2) {
			missed++;
			return console.log(`ERROR  ${index + 1}  ${m.what}: the text to change must be in ${m.file ?? DEFAULT_FILE} exactly one time`);
		}
		writeFileSync(file, original.replace(m.find, m.put));
		const run = spawnSync(process.execPath, [join(root, "tests", "run.mjs"), ...m.fail], { encoding: "utf8", env: { ...process.env, PI_TEST_TIMEOUT_MS: "15000" } });
		writeFileSync(file, original);
		const outcome = (id) => (new RegExp(`^SKIP  ${id}  `, "m").test(run.stdout) ? "skipped" : new RegExp(`^FAIL  ${id}  `, "m").test(run.stdout) ? "failed" : "DID NOT FAIL");
		const outcomes = m.fail.map(outcome);
		const ran = outcomes.filter((o) => o !== "skipped");
		const caught = ran.length > 0 && ran.every((o) => o === "failed");
		if (!caught) missed++;
		console.log(`${caught ? "CAUGHT" : "MISSED"}  ${index + 1}  ${m.what}  ->  ${m.fail.map((id, i) => `${id} ${outcomes[i]}`).join(", ")}`);
	});
} finally {
	for (const [file, text] of originals) writeFileSync(file, text);
}
console.log(`\n${missed === 0 ? "Every removed behavior was caught." : `${missed} removed behavior(s) were not caught.`}`);
process.exit(missed ? 1 : 0);
