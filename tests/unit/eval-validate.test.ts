// Unit tests of eval/lib/validate.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { verdictOf } from "../../eval/lib/validate.mjs";

const step = (status: number | null, stderrTail = "", timedOut = false) => ({ status, timedOut, stderrTail });
/** Run 1 of a correct task: the setup passes, the check fails. */
const unsolved = (fields: Record<string, unknown> = {}) => ({ setup: step(0), check: step(1), score: { passed: 0, total: 2 }, ...fields });
/** Run 2 of a correct task: the setup passes, the solution applies, the check passes. */
const solved = (fields: Record<string, unknown> = {}) => ({ setup: step(0), solution: { status: 0, stderrTail: "" }, check: step(0), score: { passed: 2, total: 2 }, ...fields });

test("verdictOf: the check fails before the solution and passes with it: ok", () => {
	assert.deepEqual(verdictOf(unsolved(), solved()), { verdict: "ok", reason: "" });
	assert.equal(verdictOf(unsolved({ score: null }), solved({ score: null })).verdict, "ok");
});

test("verdictOf: status 97 in a setup or a check is a missing tool, with the MISSING line", () => {
	const missing = step(97, "some text\nMISSING: iverilog\n");
	assert.deepEqual(verdictOf({ setup: missing, score: null }, { setup: missing, score: null }), { verdict: "no tool", reason: "MISSING: iverilog" });
	assert.deepEqual(verdictOf(unsolved({ check: step(97, "MISSING: python3") }), solved()), { verdict: "no tool", reason: "MISSING: python3" });
	assert.equal(verdictOf(unsolved(), solved({ check: step(97, "") })).verdict, "no tool");
});

test("verdictOf: a setup that fails", () => {
	const result = verdictOf({ setup: step(3, "cp: cannot stat 'x'\n"), score: null }, solved());
	assert.equal(result.verdict, "FAIL");
	assert.match(result.reason, /^setup\.sh exit 3: cp: cannot stat 'x'$/);
	assert.match(verdictOf({ setup: step(null, "", true), score: null }, solved()).reason, /^setup\.sh timed out/);
});

test("verdictOf: a check that passes before the solution", () => {
	assert.deepEqual(verdictOf(unsolved({ check: step(0) }), solved()), { verdict: "FAIL", reason: "the check passes before the solution" });
});

test("verdictOf: no solution", () => {
	assert.deepEqual(verdictOf(unsolved(), { setup: step(0), solution: "none", score: null }), { verdict: "FAIL", reason: "no solution" });
});

test("verdictOf: a solution that does not apply", () => {
	const result = verdictOf(unsolved(), { setup: step(0), solution: { status: 1, stderrTail: "error: patch failed: a.txt:1\n" }, score: null });
	assert.deepEqual(result, { verdict: "FAIL", reason: "the solution did not apply: error: patch failed: a.txt:1" });
});

test("verdictOf: a check that fails with the solution", () => {
	assert.deepEqual(verdictOf(unsolved(), solved({ check: step(1, "FAIL  case 3\n"), score: { passed: 1, total: 2 } })), { verdict: "FAIL", reason: "the check fails with the solution (exit 1): FAIL  case 3" });
	assert.match(verdictOf(unsolved(), solved({ check: step(null, "", true) })).reason, /^the check fails with the solution \(timed out\)$/);
});

test("verdictOf: a check that passes with the solution but with a score that is not full", () => {
	assert.deepEqual(verdictOf(unsolved(), solved({ score: { passed: 1, total: 2 } })), { verdict: "FAIL", reason: "the solution passes 1 of 2 checks" });
});
