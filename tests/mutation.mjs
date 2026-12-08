// Checks the checks. Each entry removes one behavior from the extension and names the checks that must then fail.
// A check that still passes after its behavior is removed does not test that behavior.
// Usage: node tests/mutation.mjs [entry number ...]     (the extension file is restored after each entry)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "extensions", "model-harness", "index.ts");
const original = readFileSync(file, "utf8");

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
	{ fail: ["T6"], what: "profile environment variables are not exported", find: "for (const name of state.exported) process.env[name] = active.env![name];", put: "" },
	{ fail: ["T7"], what: "no repair of a tool call that arrives as text", find: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < (active?.repair?.toolCallAsText ?? 0)) {", put: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < 0) {" },
	{ fail: ["T7b"], what: "the text repair has no limit", find: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && textRepairs < (active?.repair?.toolCallAsText ?? 0)) {", put: "} else if (LOOKS_LIKE_TOOL_CALL.test(text) && (active?.repair?.toolCallAsText ?? 0) > 0) {" },
	{ fail: ["T8"], what: "a subagent keeps the subagent tool", find: 'if (role === "subagent") disable.add("subagent"); // one level of delegation only', put: "" },
	{ fail: ["T10"], what: "no repair of an empty reply", find: 'if (!hasToolCall && text.trim() === "" && emptyRepairs < (active?.repair?.emptyResponse ?? 0)) {', put: 'if (!hasToolCall && text.trim() === "" && emptyRepairs < 0) {' },
	{ fail: ["T11"], what: "/harness does not show the limits", find: "...(definition ? [`limits: context window", put: "...(definition && false ? [`limits: context window" },
	{ fail: ["T13"], what: "embedding and reranker models are registered as chat models", find: '.filter((id) => (resolve(id).kind ?? "chat") === "chat");', put: ";" },
	{ fail: ["T14"], what: "the context limit of the endpoint is not read", find: "if (limit) limits.set(m.id, limit as number);", put: "" },
	{ fail: ["T15"], what: "config.json model fields are not applied", find: "Object.assign(definition, fromConfig);", put: "" },
	{ fail: ["T16"], what: "a profile file with an error is used", find: "if (found.errors.length === 0) byId.set((value as Profile).id, value as Profile);", put: "byId.set((value as Profile).id, value as Profile);" },
	{ fail: ["T18"], what: "request fields that the endpoint refuses are not dropped", find: "for (const name of drop) delete next[name];", put: "" },
	{ fail: ["T20"], what: "a byte order mark in a settings file is not removed", find: "return JSON.parse(decodeText(readFileSync(path)));", put: 'return JSON.parse(readFileSync(path, "utf8"));' },
	{ fail: ["T17"], what: "a config.json with an error is used", find: "if (found.errors.length === 0) cfg = rawConfig as Config;", put: "cfg = rawConfig as Config;" },
];

const only = process.argv.slice(2).map(Number);
let missed = 0;
try {
	MUTATIONS.forEach((m, index) => {
		if (only.length > 0 && !only.includes(index + 1)) return;
		if (original.split(m.find).length !== 2) {
			missed++;
			return console.log(`ERROR  ${index + 1}  ${m.what}: the text to change must be in the file exactly one time`);
		}
		writeFileSync(file, original.replace(m.find, m.put));
		const run = spawnSync(process.execPath, [join(root, "tests", "run.mjs"), ...m.fail], { encoding: "utf8", env: { ...process.env, PI_TEST_TIMEOUT_MS: "15000" } });
		writeFileSync(file, original);
		const failed = m.fail.filter((id) => new RegExp(`^FAIL  ${id}  `, "m").test(run.stdout));
		const caught = failed.length === m.fail.length;
		if (!caught) missed++;
		console.log(`${caught ? "CAUGHT" : "MISSED"}  ${index + 1}  ${m.what}  ->  ${m.fail.map((id) => `${id} ${failed.includes(id) ? "failed" : "DID NOT FAIL"}`).join(", ")}`);
	});
} finally {
	writeFileSync(file, original);
}
console.log(`\n${missed === 0 ? "Every removed behavior was caught." : `${missed} removed behavior(s) were not caught.`}`);
process.exit(missed ? 1 : 0);
