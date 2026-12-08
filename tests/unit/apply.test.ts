// Unit tests of apply.ts. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeTools, exportEnv, processState } from "../../extensions/model-harness/apply.ts";

test("processState gives depth 0 to the first pi process and depth 1 to a pi process that it starts", () => {
	const env: Record<string, string | undefined> = {};
	assert.equal(processState(env, {}).depth, 0);
	assert.equal(env.MODEL_HARNESS_DEPTH, "1"); // what a child process inherits
	assert.equal(processState({ ...env }, {}).depth, 1);
});

test("processState keeps the depth when pi loads the extension again in the same process", () => {
	const env: Record<string, string | undefined> = {};
	const store = {};
	const first = processState(env, store);
	const again = processState(env, store); // /new, /resume, /fork and /reload load the extension again
	assert.equal(again.depth, 0);
	assert.equal(again, first);
	assert.equal(env.MODEL_HARNESS_DEPTH, "1");
});

const base = ["read", "bash", "edit", "write", "subagent", "parallel_execute"];
const known = [...base, "ls"];

test("computeTools without a command-line tool flag: the profile disables and enables tools, and a subagent loses subagent", () => {
	// parallel_execute does not stay from an earlier profile: only tools.enable gives it.
	assert.deepEqual(computeTools({ baseTools: base, knownTools: known, profile: { id: "p", match: [] }, role: "main", cliRestrictsTools: false }), ["read", "bash", "edit", "write", "subagent"]);
	// A tool that pi does not know is not added, and no name is in the list two times.
	assert.deepEqual(computeTools({ baseTools: base, knownTools: known, profile: { id: "p", match: [], tools: { enable: ["parallel_execute", "no_such_tool", "read"], disable: ["write"] } }, role: "main", cliRestrictsTools: false }), ["read", "bash", "edit", "subagent", "parallel_execute"]);
	assert.deepEqual(computeTools({ baseTools: base, knownTools: known, profile: { id: "p", match: [], tools: { enable: ["parallel_execute"] } }, role: "subagent", cliRestrictsTools: false }), ["read", "bash", "edit", "write", "parallel_execute"]);
});

test("computeTools with a command-line tool flag: the profile adds no tool, and a tool that the command line names stays", () => {
	assert.deepEqual(computeTools({ baseTools: ["read", "ls"], knownTools: known, profile: { id: "p", match: [], tools: { enable: ["parallel_execute"] } }, role: "subagent", cliRestrictsTools: true }), ["read", "ls"]);
	// A tool flag of the command line that names parallel_execute keeps it. A profile can still disable it.
	assert.deepEqual(computeTools({ baseTools: ["read", "parallel_execute"], knownTools: known, profile: { id: "p", match: [] }, role: "main", cliRestrictsTools: true }), ["read", "parallel_execute"]);
	assert.deepEqual(computeTools({ baseTools: ["read", "parallel_execute"], knownTools: known, profile: { id: "p", match: [], tools: { disable: ["parallel_execute"] } }, role: "main", cliRestrictsTools: true }), ["read"]);
});

test("exportEnv sets the variables of the profile and removes the variables of the earlier profile", () => {
	const env: Record<string, string | undefined> = {};
	const state = { depth: 0, exported: [] as string[] };
	exportEnv({ id: "a", match: [], env: { A: "1", B: "2" } }, state, env);
	assert.equal(env.A, "1");
	assert.equal(env.B, "2");
	assert.deepEqual(state.exported, ["A", "B"]);
	exportEnv({ id: "b", match: [], env: { B: "3" } }, state, env);
	assert.equal(env.A, undefined);
	assert.equal(env.B, "3");
	exportEnv({ id: "c", match: [] }, state, env);
	assert.equal(env.B, undefined);
	assert.deepEqual(state.exported, []);
	assert.deepEqual(env, {}); // the names are removed, not set to a value
});
