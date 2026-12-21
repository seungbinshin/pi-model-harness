// Checks the checks. Each entry removes one behavior from the extension and names the checks that must then fail.
// A check that still passes after its behavior is removed does not test that behavior.
// A named check that is skipped (for example T6 without HEXA_SKILL_DIR) is not counted. An entry is CAUGHT when
// one or more of its named checks ran and each check that ran failed.
// An entry changes the file that "file" names (a path from the repository root). The default is extensions/model-harness/index.ts.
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
	{ fail: ["T1c"], what: "the API key of the model list request is not read from the environment", file: "extensions/model-harness/resolve.ts", find: "headers.authorization = `Bearer ${envRef(options.apiKey)}`", put: "headers.authorization = `Bearer ${options.apiKey}`" },
	{ fail: ["T2", "T8"], what: "every process has the role main", find: 'const role: Role = state.depth === 0 ? "main" : "subagent";', put: 'const role = "main" as Role;' },
	{ fail: ["T3"], what: "the profile is applied one time only", find: "if (key === activeFor) return;", put: "if (activeFor) return;" },
	{ fail: ["T4b"], what: "no soft turn limit", file: "extensions/model-harness/guards.ts", find: "if (!soft || this.warned || this.turns < soft || turn.toolResultCount === 0) return undefined;", put: "return undefined;" },
	{ fail: ["T4c"], what: "no hard turn limit", file: "extensions/model-harness/guards.ts", find: "if (!hard || this.turns < hard) return undefined;", put: "if (hard >= 0) return undefined;" },
	{ fail: ["T4e"], what: "tool-only fields stay in a request without tools", find: "for (const name of TOOL_ONLY_FIELDS) delete fields[name];", put: "void TOOL_ONLY_FIELDS;" },
	{ fail: ["T5a"], what: 'the "root" field of the model list is not read', file: "extensions/model-harness/resolve.ts", find: 'if (typeof m.root === "string" && m.root !== m.id) model.root = m.root;', put: "" },
	{ fail: ["T5b"], what: "an HTTP error status of the model list is not reported", file: "extensions/model-harness/resolve.ts", find: "if (!response.ok) throw new Error(`HTTP ${response.status}`);", put: "" },
	{ fail: ["T5c"], what: "a changed alias target does not apply the profile again", find: 'activeFor = ""; // apply() runs again in the next before_agent_start', put: "" },
	{ fail: ["T5d"], what: "the model list request has no time limit", file: "extensions/model-harness/resolve.ts", find: "signal: AbortSignal.timeout(options.timeoutMs ?? 3000),", put: "" },
	{ fail: ["T5f"], what: "ids that are only in aliases.json are not served", file: "extensions/model-harness/resolve.ts", find: "for (const id of Object.keys(this.aliases)) if (!this.ids.includes(id)) this.ids.push(id);", put: "" },
	{ fail: ["T5g"], what: "aliases.json is not tried when the endpoint name matches no profile", file: "extensions/model-harness/resolve.ts", find: "[this.reported.get(servedId), this.aliases[servedId], servedId]", put: "[this.reported.get(servedId) ?? this.aliases[servedId], servedId]" },
	{ fail: ["T6", "T3d"], what: "profile environment variables are not exported", file: "extensions/model-harness/apply.ts", find: "for (const name of state.exported) env[name] = values[name];", put: "" },
	{ fail: ["T7"], what: "no repair of a tool call that arrives as text", file: "extensions/model-harness/guards.ts", find: 'looksLikeToolCall(turn.text) ? "toolCallAsText"', put: 'false ? "toolCallAsText"' },
	{ fail: ["T7b"], what: "the text repair exceeds the configured limit", file: "extensions/model-harness/guards.ts", find: "if (repairs >= limit)", put: "if (repairs > limit)" },
	{ fail: ["T8"], what: "a subagent keeps the subagent tool", file: "extensions/model-harness/apply.ts", find: 'if (options.role === "subagent") disable.add("subagent"); // one level of delegation only', put: "" },
	{ fail: ["T10"], what: "no repair of an empty reply", file: "extensions/model-harness/guards.ts", find: '!turn.text.trim() ? "emptyResponse"', put: 'false ? "emptyResponse"' },
	{ fail: ["T11"], what: "/harness does not show the limits", find: "...(definition ? [`limits: context window", put: "...(definition && false ? [`limits: context window" },
	{ fail: ["T13"], what: "embedding and reranker models are registered as chat models", file: "extensions/model-harness/resolve.ts", find: '.filter((id) => (this.profileFor(id).kind ?? "chat") === "chat");', put: ";" },
	{ fail: ["T14"], what: "the context limit of the endpoint is not read", file: "extensions/model-harness/resolve.ts", find: "if (limit) model.limit = limit as number;", put: "" },
	{ fail: ["T15"], what: "config.json model fields are not applied", find: "Object.assign(definition, fromConfig);", put: "" },
	{ fail: ["T16"], what: "a profile file with an error is used", file: "extensions/model-harness/profile.ts", find: "if (found.errors.length > 0) continue;", put: "" },
	{ fail: ["T18"], what: "request fields that the endpoint refuses are not dropped", find: "for (const name of drop) delete next[name];", put: "" },
	{ fail: ["T20"], what: "a byte order mark in a settings file is not removed", find: "return JSON.parse(decodeText(readFileSync(path)));", put: 'return JSON.parse(readFileSync(path, "utf8"));' },
	{ fail: ["T17"], what: "a config.json with an error is used", find: "if (found.errors.length === 0) cfg = rawConfig as Config;", put: "cfg = rawConfig as Config;" },
	{ fail: ["T5e"], what: "no warning on stderr for a model without a profile", find: 'if (noProfile && !ctx.hasUI && role === "main") console.error(noProfile);', put: "" },
	{ fail: ["T4f"], what: "a nested parallel_execute item runs", file: "extensions/model-harness/parallel.ts", find: 'if (call.tool === "parallel_execute") return { isError: true, text: "Nested parallel_execute is not permitted." };', put: "" },
	{ fail: ["T3b"], what: "the profile adds tools when the command line limits the tools", file: "extensions/model-harness/apply.ts", find: "const enable = cliRestrictsTools ? [] : (profile.tools?.enable ?? []).filter((t) => known.has(t));", put: "const enable = (profile.tools?.enable ?? []).filter((t) => known.has(t));" },
	{ fail: ["T3c"], what: "the thinking level of the profile is not set", find: "if (active.thinkingLevel) pi.setThinkingLevel(active.thinkingLevel);", put: "" },
	{ fail: ["T3d"], what: "the environment variables of the earlier profile are not removed", file: "extensions/model-harness/apply.ts", find: "for (const name of state.exported) delete env[name];", put: "" },
	{ fail: ["T21"], what: "a prompt that names an .md file is not read", file: "extensions/model-harness/profile.ts", find: "if (named === undefined || !PROMPT_FILE.test(named)) continue;", put: "continue;" },
	{ fail: ["T5c"], what: "noteReported always gives false, so a changed alias target does not apply the profile again", file: "extensions/model-harness/resolve.ts", find: "return next.id !== before.id;", put: "return false;" },
	{ fail: ["T19b"], what: "the base tools are not restored from the record of this process", find: "if (reload && state.lastTools) return state.lastTools;", put: "" },
	{ fail: ["T9b"], what: "the base tools are not restored from the session records", find: "return sessionRecord(ctx);", put: "return undefined;" },
	{ fail: ["T9b"], what: "the tool record is not written to the session", find: "pi.appendEntry(TOOL_RECORD_TYPE, last);", put: "" },
	{ fail: ["T19c"], what: "the tools are not set again after tree navigation", find: 'if (active && ctx.model) logApply("session_tree", ctx.model, active, setTools(active, baseTools));', put: "" },
	{ fail: ["T9b"], what: "the tools that the record removed are not put back", file: "extensions/model-harness/apply.ts", find: "record.base.filter((t) => on.has(t) || !applied.has(t))", put: "record.base.filter((t) => on.has(t))" },
	{ fail: ["T19b"], what: "the tools that the record added are not removed", file: "extensions/model-harness/apply.ts", find: "active.filter((t) => !base.has(t) && !applied.has(t))", put: "active.filter((t) => !base.has(t))" },
	{ fail: ["T9d"], what: "a session record is used with a command-line tool flag", find: "if (cliRestrictsTools) return undefined;", put: "" },
	{ fail: ["T22"], what: "MODEL_HARNESS_PROFILES_DIR does not replace the user profile directory", find: "else if (isDirectory(variantDir)) profileDirs.push(variantDir);", put: 'else if (isDirectory(variantDir)) profileDirs.push(join(userDir, "profiles"));' },
	{ fail: ["T22"], what: "a MODEL_HARNESS_PROFILES_DIR that is not there is not reported", find: "else if (!baseline) problems.push(`MODEL_HARNESS_PROFILES_DIR: the directory ${variantDir} is not there. Only the bundled profiles are used.`);", put: "" },
	{ fail: ["T23", "T24b"], what: "MODEL_HARNESS_BASELINE does not stop the profile files", find: "const profiles = baseline ? [] : loadProfiles(profileDirs, problems);", put: "const profiles = loadProfiles(profileDirs, problems);" },
	{ fail: ["T23"], what: "the baseline writes the no-profile warning", find: "&& ours && !baseline ?", put: "&& ours ?" },
	{ fail: ["T24"], what: "MODEL_HARNESS_LOG does not replace the log file of config.json", find: "const logSetting = evalLog || cfg?.log;", put: "const logSetting = cfg?.log;" },
	{ fail: ["T24b"], what: "/harness does not name the evaluation variables", find: "...evaluationLines,", put: "" },
	// The delegation testbench: scripts/delegation.mjs and its libraries.
	{ fail: ["M1"], what: "the testbench does not give its own log file to pi", file: "scripts/delegation.mjs", find: 'PI_OFFLINE: "1", MODEL_HARNESS_LOG: logFile };', put: 'PI_OFFLINE: "1" };' },
	{ fail: ["M2"], what: "a model id that pi does not know passes", file: "scripts/lib/delegation.mjs", find: "if (/not found for provider/i.test(probe.stderr)) return fail(", put: "if (false) return fail(" },
	{ fail: ["M2"], what: "one model for every agent passes", file: "scripts/lib/delegation.mjs", find: 'if (others.length === 0) return { status: "FAIL",', put: 'if (false) return { status: "FAIL",' },
	{ fail: ["M2"], what: "two names of one model are two models", file: "scripts/lib/delegation.mjs", find: "const otherModel = modelKey(apply.underlying) !== modelKey(main.underlying);", put: "const otherModel = apply.underlying !== main.underlying;" },
	{ fail: ["M3"], what: "an agent process of the stage agents starts as a main process", file: "scripts/delegation.mjs", find: 'role: "subagent", events: `run-', put: 'role: "main", events: `run-' },
	{ fail: ["M3"], what: "a model request that failed is not reported for an agent process", file: "scripts/lib/delegation.mjs", find: "if (run.result.errorTurns > 0) return fail(`the model request failed: ${run.result.firstError}`);", put: "" },
	{ fail: ["M3"], what: "a later stage uses an agent whose run failed", file: "scripts/delegation.mjs", find: 'if (verdict.status === "FAIL") failedRuns.add(agent.name);', put: "" },
	{ fail: ["M4"], what: "the main process of the stage single has every tool", file: "scripts/delegation.mjs", find: '...mainArgs, "--tools", "subagent"]', put: "...mainArgs]" },
	{ fail: ["M4"], what: "the stage single passes with no subagent call", file: "scripts/lib/delegation.mjs", find: "if (calls.length === 0) return fail(errorTurns > 0 ? requestFailed :", put: "if (false) return fail(errorTurns > 0 ? requestFailed :" },
	{ fail: ["M5"], what: "the test files are not put back before they run", file: "scripts/delegation.mjs", find: 'cpSync(join(source, "test"), join(project, "test"), { recursive: true, force: true });', put: "" },
	{ fail: ["M5"], what: "a call that is not in parallel mode passes", file: "scripts/lib/delegation.mjs", find: 'const parallelCalls = calls.filter((call) => call.mode === "parallel" && workerTasks(call) >= 2);', put: "const parallelCalls = calls.filter((call) => workerTasks(call) >= 1);" },
	{ fail: ["M5"], what: "the stage parallel passes when a test of the project fails", file: "scripts/lib/delegation.mjs", find: "if (passed < tests.length) return fail(", put: "if (false) return fail(" },
	{ fail: ["M6"], what: "the output of the testbench shows the endpoint address", file: "scripts/delegation.mjs", find: "const hide = (text) => hideSecrets(text, secrets);", put: "const hide = (text) => text;" },
	{ fail: ["M6"], what: "a pi run of the testbench has no time limit", file: "scripts/lib/pi-run.mjs", find: "timedOut = true;\n\t\t\tstopTree(child);", put: "" },
	{ fail: ["M2"], what: "the agent definitions are not read with the YAML reader of pi", file: "scripts/delegation.mjs", find: "const byPi = readWithPi(piMain, files.map((file) => join(dir, file)));", put: "const byPi = undefined;" },
	{ fail: ["M2"], what: "a definition that pi cannot read does not fail the line agents", file: "scripts/delegation.mjs", find: "const toolReadsAgents = broken.length === 0;", put: "const toolReadsAgents = true;" },
	{ fail: ["M7"], what: "SIGINT ends the testbench and leaves the pi process", file: "scripts/delegation.mjs", find: "for (const child of children) stopTree(child, () => --left === 0 && process.exit(status));", put: "process.exit(status);" },
	{ fail: ["T5h"], what: "request fields change during a repair", find: "servedId && !selected ?", put: "servedId ?" },
	{ fail: ["T7b", "T7c", "T10b"], what: "a failed repair is reported as a completed assistant message", find: 'stopReason: "error" as const, errorMessage', put: 'stopReason: "stop" as const, errorMessage' },
	{ fail: ["T10c"], what: "a provider error during repair is not recorded", find: "if (failure) logFailure(failure);", put: "" },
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
