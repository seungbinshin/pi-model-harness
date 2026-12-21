// Unit tests of eval/lib/stats.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, decisions, median, summarize, toMarkdown } from "../../eval/lib/stats.mjs";

/** A run record of a run that ended with check.sh. fields replace the default figures. */
function record(task: string, n: number, fields: Record<string, unknown> = {}) {
	return {
		schema: 1, task, n, model: "m", variant: "v", startedAt: "2026-12-08T00:00:00.000Z", wallMs: 1000, success: true, phase: "done", checkExit: 0, piExit: 0, timedOut: false,
		turns: 2, toolCalls: 1, inputTokens: 10, outputTokens: 5, repairs: { toolCallAsText: 0, emptyResponse: 0 }, budget: { soft: 0, hard: 0 }, hexaharness: null, extensionErrors: 0,
		...fields,
	};
}

/** The 4 records of the brief: task "a" passes two times, task "b" fails two times and has no token figures. */
function sample(variant = "v", tasks = ["a", "b"]) {
	const out = [];
	if (tasks.includes("a")) {
		out.push(record("a", 1, { variant, turns: 2, inputTokens: 10, outputTokens: 5, wallMs: 1000, repairs: { toolCallAsText: 1, emptyResponse: 0 } }));
		out.push(record("a", 2, { variant, turns: 4, inputTokens: 30, outputTokens: 5, wallMs: 3000, repairs: { toolCallAsText: 1, emptyResponse: 0 } }));
	}
	if (tasks.includes("b")) {
		for (const n of [1, 2]) out.push(record("b", n, { variant, success: false, phase: "check", checkExit: 1, inputTokens: null, outputTokens: null }));
	}
	return out;
}

const summary = (successRate: number, tokensMedian: number | null, turnsMedian: number | null) => ({
	model: "m", variant: "v", task: "(all)", runs: 4, successRate, scoreMean: null, turnsMedian, toolCallsMedian: 1, tokensMedian, wallSecondsMedian: 1, repairs: 0, repairFailures: 0, budgetStops: 0, errorRuns: 0, harnessEvents: null,
});

test("median: no value gives null; an even count gives the mean of the two middle values", () => {
	assert.equal(median([]), null);
	assert.equal(median([3]), 3);
	assert.equal(median([4, 1, 3]), 3);
	assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("summarize gives one summary for each task and one for (all); a missing figure is null, not 0", () => {
	const all = summarize(sample());
	const a = all.find((s) => s.task === "a");
	const b = all.find((s) => s.task === "b");
	const total = all.find((s) => s.task === "(all)");
	assert.deepEqual(all.map((s) => s.task), ["a", "b", "(all)"]);
	assert.deepEqual([a?.runs, a?.successRate, a?.turnsMedian, a?.tokensMedian, a?.wallSecondsMedian, a?.repairs], [2, 1, 3, 25, 2, 2]);
	assert.equal(b?.successRate, 0);
	assert.equal(b?.tokensMedian, null);
	assert.deepEqual([total?.runs, total?.successRate, total?.tokensMedian], [4, 0.5, 25]);
	assert.equal(total?.harnessEvents, null); // no run has HexaHarness events
});

test("summarize: a run without pi figures (setup failed) is counted in runs, but not in the medians", () => {
	const setup = record("a", 3, { success: false, phase: "setup", wallMs: null, turns: null, toolCalls: null, inputTokens: null, outputTokens: null, repairs: null, budget: null });
	const a = summarize([...sample("v", ["a"]), setup]).find((s) => s.task === "a");
	assert.deepEqual([a?.runs, a?.turnsMedian, a?.wallSecondsMedian, a?.repairs], [3, 3, 2, 2]);
	assert.ok(Math.abs((a?.successRate ?? 0) - 2 / 3) < 1e-9);
});

test("summarize: budget stops count the runs with a budget event; HexaHarness events are summed", () => {
	const records = [
		record("a", 1, { budget: { soft: 1, hard: 2 }, hexaharness: { sensorRegression: 1, repeatedError: 1 } }),
		record("a", 2, { budget: { soft: 1, hard: 0 }, hexaharness: { sensorRegression: 0, repeatedError: 0 } }),
		record("a", 3),
	];
	const a = summarize(records).find((s) => s.task === "a");
	assert.equal(a?.budgetStops, 2);
	assert.equal(a?.harnessEvents, 2);
});

test("summarize: error runs count the runs with a model request that ended with an error; a record without the field counts as 0", () => {
	const records = [record("a", 1, { errorTurns: 2 }), record("a", 2, { errorTurns: 0 }), record("a", 3)];
	assert.equal(summarize(records).find((s) => s.task === "a")?.errorRuns, 1);
});

test("summarize adds repair failures across runs and keeps check scores, attempts and request errors independent", () => {
	const rows = summarize([
		record("a", 1, { repairFailures: 2, repairs: { toolCallAsText: 1, emptyResponse: 2 }, checkPassed: 3, checkTotal: 3 }),
		record("b", 1, { repairFailures: 1 }),
		record("c", 1), // schema 1 before repair failures were recorded
		record("d", 1, { repairFailures: null, success: false, phase: "setup" }),
	]);
	assert.deepEqual(rows.map((s) => s.repairFailures), [2, 1, 0, 0, 3]);
	assert.deepEqual([rows[0].successRate, rows[0].scoreMean, rows[0].repairs, rows[0].errorRuns], [1, 1, 3, 0]);
});

test("decisions withhold adoption after a failed repair on either side, even if all checks pass and turns drop", () => {
	const baseline = record("a", 1, { variant: "default", turns: 4 });
	const candidate = record("a", 1, { turns: 2 });
	const compare = (a: typeof baseline, b: typeof candidate) => decisions(summarize([a, b]), "default")[0];
	assert.equal(compare(baseline, candidate).adopt, true);
	for (const rows of [[{ ...baseline, repairFailures: 1 }, candidate], [baseline, { ...candidate, repairFailures: 1 }]]) {
		const result = compare(rows[0], rows[1]);
		assert.equal(result.adopt, null);
		assert.match(result.reason, /^repair failures/);
		assert.match(toMarkdown(summarize(rows)), /\| v \| no decision \| repair failures/);
	}
	const failed = { ...candidate, repairFailures: 1, errorTurns: 1 };
	assert.match(compare(baseline, failed).reason, /^request errors:/);
});

test("decisions: request errors in the variant or the baseline give no decision", () => {
	const withError = (variant: string) => sample(variant).map((r, i) => (i === 0 ? { ...r, errorTurns: 1 } : r));
	for (const records of [[...sample("default"), ...withError("v2")], [...withError("default"), ...sample("v2")]]) {
		const [d] = decisions(summarize(records), "default");
		assert.equal(d.adopt, null);
		assert.ok(d.reason.startsWith("request errors:"), d.reason);
	}
	const [d] = decisions(summarize([...withError("default"), ...withError("v2")]), "default");
	assert.equal(d.reason, "request errors: 1 run(s) of the variant and 1 run(s) of the baseline have a model request that ended with an error. Find the cause and run them again.");
	// The checks for the baseline and the task set come first.
	assert.equal(decisions(summarize(withError("v2")), "default")[0].reason, "no baseline");
	assert.equal(decisions(summarize([...sample("default"), ...withError("v2").slice(1)]), "default")[0].reason, "the task set differs from the baseline");
});

test("decide: adopt when the success rate is not lower and the token or the turn median is lower", () => {
	const base = summary(0.5, 100, 10);
	const tokens = decide(summary(0.5, 90, 10), base);
	assert.equal(tokens.adopt, true);
	assert.match(tokens.reason, /90/);
	assert.match(tokens.reason, /100/);
	assert.equal(decide(summary(0.6, 100, 9), base).adopt, true);
	const worse = decide(summary(0.4, 50, 5), base);
	assert.equal(worse.adopt, false);
	assert.match(worse.reason, /success rate is lower/);
	assert.match(worse.reason, /40%/);
	const same = decide(summary(0.5, 100, 10), base);
	assert.equal(same.adopt, false);
	assert.match(same.reason, /no figure is lower/);
});

test("decide: a missing figure is not lower; with no figure to compare there is no decision", () => {
	assert.equal(decide(summary(0.5, null, 9), summary(0.5, 100, 10)).adopt, true);
	const missing = decide(summary(0.5, null, null), summary(0.5, null, null));
	assert.equal(missing.adopt, null);
	assert.match(missing.reason, /token median/);
	assert.match(missing.reason, /turn median/);
	assert.deepEqual(decide(summary(0.5, 90, 10), undefined), { adopt: null, reason: "no baseline" });
});

test("decisions: one for each variant that is not the baseline; a different task set or no baseline gives no decision", () => {
	const summaries = summarize([...sample("default"), ...sample("v2"), ...sample("v3", ["a"])]);
	const got = decisions(summaries, "default");
	assert.deepEqual(got.map((d) => d.variant), ["v2", "v3"]);
	assert.equal(got[0].model, "m");
	assert.equal(got[0].adopt, false); // the same figures: no figure is lower
	assert.deepEqual([got[1].adopt, got[1].reason], [null, "the task set differs from the baseline"]);
	// A different run count is a different task set too.
	const fewer = summarize([...sample("default"), ...sample("v4").slice(1)]);
	assert.equal(decisions(fewer, "default")[0].reason, "the task set differs from the baseline");
	const noBaseline = decisions(summarize([...sample("v2"), ...sample("v3")]), "default");
	assert.equal(noBaseline.length, 2);
	assert.ok(noBaseline.every((d) => d.adopt === null && d.reason === "no baseline"));
});

test("toMarkdown prints every column, with - for a missing figure and never NaN, null or undefined", () => {
	const text = toMarkdown(summarize(sample()));
	assert.ok(text.includes("| Task | Runs | Success | Score | Turns | Tool calls | Tokens | Wall s | Repairs | Repair failures | Budget stops | Error runs | HexaHarness events |"), text);
	const row = text.split("\n").find((line) => line.startsWith("| b | 2 | 0% |")) ?? "";
	assert.ok(row, text);
	const cells = row.split("|").map((cell) => cell.trim());
	assert.equal(cells[4], "-"); // Score: the sample has no score
	assert.equal(cells[7], "-"); // Tokens: task b has no token figures
	assert.equal(text.split("\n").find((line) => line.startsWith("|---"))?.split("|").length, cells.length);
	assert.ok(text.includes("| (all) | 4 | 50% |"), text);
	assert.doesNotMatch(text, /NaN|null|undefined/);
});

test("toMarkdown prints a decision table for a model with a variant that is not the baseline", () => {
	const both = toMarkdown(summarize([...sample("default"), ...sample("v2")]), { baseline: "default" });
	assert.match(both, /\| v2 \| do not adopt \| no figure is lower/);
	const alone = toMarkdown(summarize(sample("v2")), { baseline: "default" });
	assert.match(alone, /\| v2 \| no decision \| no baseline \|/);
	const onlyBaseline = toMarkdown(summarize(sample("default")), { baseline: "default" });
	assert.match(onlyBaseline, /No decision: the results have no variant other than the baseline "default"\./);
	for (const text of [both, alone, onlyBaseline]) assert.doesNotMatch(text, /NaN|null|undefined/);
});

test("summarize: the score mean of a scored task counts a run without a score as 0; a task with no score gives null", () => {
	const records = [
		record("t", 1, { variant: "a", success: false, phase: "check", checkExit: 1, checkPassed: 2, checkTotal: 4 }),
		record("t", 2, { variant: "a", success: false, phase: "pi-timeout", checkExit: null, checkPassed: null, checkTotal: null }),
		record("t", 1, { variant: "b", checkPassed: 4, checkTotal: 4 }),
		record("u", 1, { variant: "a" }),
	];
	const of = (variant: string, task: string) => summarize(records).find((s) => s.variant === variant && s.task === task);
	assert.equal(of("a", "t")?.scoreMean, 0.25);
	assert.equal(of("b", "t")?.scoreMean, 1);
	assert.equal(of("a", "u")?.scoreMean, null);
	assert.equal(of("a", "(all)")?.scoreMean, 0.25); // the two runs of "t"; "u" is not a scored task
	assert.equal(of("b", "(all)")?.scoreMean, 1);
});

test("summarize: a task is scored for one model only when that model has a score for it", () => {
	const records = [record("t", 1, { model: "m1", checkPassed: 1, checkTotal: 2 }), record("t", 1, { model: "m2", success: false })];
	const all = summarize(records);
	assert.equal(all.find((s) => s.model === "m1" && s.task === "t")?.scoreMean, 0.5);
	assert.equal(all.find((s) => s.model === "m2" && s.task === "t")?.scoreMean, null);
});

test("summarize: a score that is not valid is not a score", () => {
	const records = [record("t", 1, { checkPassed: 3, checkTotal: 0 }), record("t", 2, { checkPassed: "2", checkTotal: 4 })];
	assert.equal(summarize(records).find((s) => s.task === "t")?.scoreMean, null);
});

test("toMarkdown: the Score column is after Success, in percent, and - for a task without a score", () => {
	const records = [
		record("t", 1, { variant: "a", success: false, checkPassed: 1, checkTotal: 4 }),
		record("u", 1, { variant: "a" }),
	];
	const md = toMarkdown(summarize(records), { baseline: "a" });
	assert.match(md, /\| Task \| Runs \| Success \| Score \| Turns \|/);
	assert.match(md, /\| t \| 1 \| 0% \| 25% \|/);
	assert.match(md, /\| u \| 1 \| 100% \| - \|/);
	assert.doesNotMatch(md, /NaN|null|undefined/);
});
