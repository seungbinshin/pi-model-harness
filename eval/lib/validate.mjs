// The verdict of the two validation runs of one task (eval/validate.mjs).
// Run 1: setup.sh, check.sh. Run 2: setup.sh, the solution, check.sh.

/** The exit status of a setup.sh or check.sh that needs a program that is not installed. The script writes "MISSING: <program>" to stderr. */
export const MISSING_TOOL_STATUS = 97;

const lastLine = (text) => (text ?? "").trim().split(/\r?\n/).pop()?.trim() ?? "";
const withLine = (reason, text) => (lastLine(text) ? `${reason}: ${lastLine(text)}` : reason);
const exitText = (step) => (step.timedOut ? "timed out" : `exit ${step.status}`);

/**
 * @typedef {{ status: number | null, timedOut: boolean, stderrTail: string }} Step
 * @typedef {object} Run
 * @property {Step} setup
 * @property {{ status: number | null, stderrTail: string } | "none"} [solution]   run 2 only; "none": the task has no solution
 * @property {Step} [check]                                                         not there when an earlier step stopped the run
 * @property {{ passed: number, total: number } | null} score
 */

/**
 * "ok": the check fails before the solution and passes with it. "no tool": a script needs a program that is not installed (status 97).
 * "FAIL": the task or its solution is not correct; the reason says what.
 * @param {Run} run1
 * @param {Run} run2
 * @returns {{ verdict: "ok" | "no tool" | "FAIL", reason: string }}
 */
export function verdictOf(run1, run2) {
	for (const step of [run1.setup, run1.check, run2.setup, run2.check]) {
		if (step?.status !== MISSING_TOOL_STATUS) continue;
		const missing = step.stderrTail.split(/\r?\n/).reverse().find((line) => line.trim().startsWith("MISSING: "));
		return { verdict: "no tool", reason: missing?.trim() ?? "MISSING: a program (a script ended with status 97)" };
	}
	const fail = (reason) => ({ verdict: /** @type {const} */ ("FAIL"), reason });
	for (const run of [run1, run2]) if (run.setup.status !== 0) return fail(withLine(`setup.sh ${exitText(run.setup)}`, run.setup.stderrTail));
	if (run1.check?.status === 0) return fail("the check passes before the solution");
	if (run2.solution === "none" || run2.solution === undefined) return fail("no solution");
	if (run2.solution.status !== 0) return fail(withLine("the solution did not apply", run2.solution.stderrTail));
	if (!run2.check || run2.check.status !== 0) return fail(withLine(`the check fails with the solution (${run2.check ? exitText(run2.check) : "it did not run"})`, run2.check?.stderrTail ?? ""));
	if (run2.score && run2.score.passed < run2.score.total) return fail(`the solution passes ${run2.score.passed} of ${run2.score.total} checks`);
	return { verdict: "ok", reason: "" };
}
