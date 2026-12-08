// Unit tests of apply.ts. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeTools, exportEnv, processState, recordsOf, restoreBase, sameTools } from "../../extensions/model-harness/apply.ts";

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
	// A profile without tools changes nothing. The base tools hold no tool that an earlier profile added.
	assert.deepEqual(computeTools({ baseTools: base, knownTools: known, profile: { id: "p", match: [] }, role: "main", cliRestrictsTools: false }), base);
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

test("computeTools: a tool of the base stays, with or without a command-line tool flag", () => {
	assert.deepEqual(computeTools({ baseTools: ["read", "parallel_execute"], knownTools: known, profile: { id: "p", match: [] }, role: "main", cliRestrictsTools: false }), ["read", "parallel_execute"]);
	assert.deepEqual(computeTools({ baseTools: ["read", "parallel_execute"], knownTools: known, profile: { id: "p", match: [] }, role: "main", cliRestrictsTools: true }), ["read", "parallel_execute"]);
});

test("sameTools: the two lists have the same names, in any order", () => {
	assert.equal(sameTools(["a", "b"], ["b", "a"]), true);
	assert.equal(sameTools(["a"], ["a", "b"]), false);
	assert.equal(sameTools([], []), true);
});

const r1 = { base: ["read", "write", "bash"], applied: ["read", "bash"] }; // a profile that disables write
const r2 = { base: ["read", "write", "bash"], applied: ["read", "write", "bash", "parallel_execute"] }; // a profile that enables parallel_execute

test("restoreBase gives the base of the newest record that set the active tools; with no such record, the active tools", () => {
	assert.deepEqual(restoreBase(["bash", "read"], [r2, r1]), ["read", "write", "bash"]); // the active tools are the list that r1 set
	assert.deepEqual(restoreBase(["read", "write", "bash"], [r2, r1]), ["read", "write", "bash"]); // no record has this list: pi built it
	assert.deepEqual(restoreBase(["read"], []), ["read"]);
	assert.deepEqual(restoreBase(["read", "bash"], [{ base: ["read", "bash", "ls"], applied: ["bash", "read"] }, r1]), ["read", "bash", "ls"]); // the newest record wins
});

test("recordsOf gives the tool records of the session entries, newest first, and skips other entries and data of the wrong form", () => {
	const entries = [
		{ type: "message" },
		{ type: "custom", customType: "model-harness-tools", data: r1 },
		{ type: "custom", customType: "other", data: r2 },
		{ type: "custom", customType: "model-harness-tools", data: { base: "read", applied: [] } }, // wrong form
		{ type: "custom", customType: "model-harness-tools" }, // no data
		{ type: "custom", customType: "model-harness-tools", data: r2 },
	];
	assert.deepEqual(recordsOf(entries), [r2, r1]);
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
