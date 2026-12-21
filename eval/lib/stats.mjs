// Figures of evaluation runs: summaries for each model, variant and task, the adoption rule, and the Markdown report.

/**
 * One record line of eval/run.mjs. A figure that the run does not have is null.
 * @typedef {object} RunRecord
 * @property {string} task
 * @property {string} model
 * @property {string} variant
 * @property {boolean} success
 * @property {number | null} [checkPassed]   the score that check.sh wrote: passed checks
 * @property {number | null} [checkTotal]    the score that check.sh wrote: all checks
 * @property {number | null} [wallMs]
 * @property {number | null} [turns]
 * @property {number | null} [toolCalls]
 * @property {number | null} [errorTurns]
 * @property {number | null} [inputTokens]
 * @property {number | null} [outputTokens]
 * @property {{ toolCallAsText: number, emptyResponse: number } | null} [repairs]
 * @property {number | null} [repairFailures]      absent on older schema 1 records
 * @property {{ soft: number, hard: number } | null} [budget]
 * @property {{ sensorRegression: number, repeatedError: number } | null} [hexaharness]
 */

/**
 * @typedef {object} Summary
 * @property {string} model
 * @property {string} variant
 * @property {string} task                       a task id, or "(all)"
 * @property {number} runs
 * @property {number} successRate                0 to 1
 * @property {number | null} scoreMean            the mean score (0 to 1) of the runs of scored tasks; null when no task is scored
 * @property {number | null} turnsMedian
 * @property {number | null} toolCallsMedian
 * @property {number | null} tokensMedian         input plus output tokens
 * @property {number | null} wallSecondsMedian    the time of the pi step
 * @property {number} repairs                     repair requests of all runs
 * @property {number} repairFailures              recorded failed repairs across main and subagent runs
 * @property {number} budgetStops                 runs in which the soft or the hard turn limit fired
 * @property {number} errorRuns                   runs with a model request that ended with an error
 * @property {number | null} harnessEvents        HexaHarness trip wires of all runs; null when no run has HexaHarness events
 */

export const ALL = "(all)";
const isNum = (value) => typeof value === "number" && Number.isFinite(value);
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * [] -> null; an even count -> the mean of the two middle values.
 * @param {number[]} values
 * @returns {number | null}
 */
export function median(values) {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The token figure of a run: input plus output, null when the run has neither. */
const tokensOf = (r) => (isNum(r.inputTokens) || isNum(r.outputTokens) ? (isNum(r.inputTokens) ? r.inputTokens : 0) + (isNum(r.outputTokens) ? r.outputTokens : 0) : null);

/** The score of a run as a part of 1, or null when the run has no valid score. */
const scoreOf = (r) =>
	Number.isInteger(r.checkPassed) && Number.isInteger(r.checkTotal) && r.checkTotal >= 1 && r.checkPassed >= 0 && r.checkPassed <= r.checkTotal ? r.checkPassed / r.checkTotal : null;

/** A median of every run that has the figure. */
const medianOf = (records, figure) => median(records.map(figure).filter(isNum));

/**
 * @param {string} model @param {string} variant @param {string} task @param {RunRecord[]} records
 * @param {Set<string>} scoredTasks the tasks of this model that have a score in one or more runs of any variant
 * @returns {Summary}
 */
function summaryOf(model, variant, task, records, scoredTasks) {
	const withHexa = records.filter((r) => r.hexaharness && typeof r.hexaharness === "object");
	// A run of a scored task that has no score (a check that did not run or did not end) counts 0.
	const scoredRuns = records.filter((r) => scoredTasks.has(r.task));
	return {
		model,
		variant,
		task,
		runs: records.length,
		successRate: records.filter((r) => r.success === true).length / records.length,
		scoreMean: scoredRuns.length === 0 ? null : scoredRuns.reduce((sum, r) => sum + (scoreOf(r) ?? 0), 0) / scoredRuns.length,
		turnsMedian: medianOf(records, (r) => r.turns),
		toolCallsMedian: medianOf(records, (r) => r.toolCalls),
		tokensMedian: medianOf(records, tokensOf),
		wallSecondsMedian: medianOf(records, (r) => (isNum(r.wallMs) ? r.wallMs / 1000 : null)),
		repairs: records.reduce((sum, r) => sum + (r.repairs ? (isNum(r.repairs.toolCallAsText) ? r.repairs.toolCallAsText : 0) + (isNum(r.repairs.emptyResponse) ? r.repairs.emptyResponse : 0) : 0), 0),
		repairFailures: records.reduce((sum, r) => sum + num(r.repairFailures), 0),
		budgetStops: records.filter((r) => r.budget && (num(r.budget.soft) > 0 || num(r.budget.hard) > 0)).length,
		errorRuns: records.filter((r) => num(r.errorTurns) > 0).length,
		harnessEvents: withHexa.length === 0 ? null : withHexa.reduce((sum, r) => sum + num(r.hexaharness?.sensorRegression) + num(r.hexaharness?.repeatedError), 0),
	};
}
const num = (value) => (isNum(value) ? value : 0);

/**
 * Groups run records. One Summary for each model + variant + task, and one with the task "(all)" for each model + variant.
 * The score mean: a task is a scored task of a model when one or more of its runs (of any variant) has a score.
 * Order: model, variant, task; "(all)" last.
 * @param {RunRecord[]} records
 * @returns {Summary[]}
 */
export function summarize(records) {
	/** @type {Map<string, { model: string, variant: string, records: RunRecord[] }>} */
	const groups = new Map();
	for (const r of records) {
		const key = JSON.stringify([r.model, r.variant]);
		if (!groups.has(key)) groups.set(key, { model: r.model, variant: r.variant, records: [] });
		groups.get(key)?.records.push(r);
	}
	/** @type {Map<string, Set<string>>} model -> the tasks with a score in one or more runs */
	const scored = new Map();
	for (const r of records) {
		if (scoreOf(r) === null) continue;
		if (!scored.has(r.model)) scored.set(r.model, new Set());
		scored.get(r.model)?.add(r.task);
	}
	const out = [];
	for (const g of [...groups.values()].sort((a, b) => order(a.model, b.model) || order(a.variant, b.variant))) {
		const scoredTasks = scored.get(g.model) ?? new Set();
		const tasks = [...new Set(g.records.map((r) => r.task))].sort(order);
		for (const task of tasks) out.push(summaryOf(g.model, g.variant, task, g.records.filter((r) => r.task === task), scoredTasks));
		out.push(summaryOf(g.model, g.variant, ALL, g.records, scoredTasks));
	}
	return out;
}

const percent = (rate) => `${Math.round(rate * 100)}%`;
const figure = (value, digits = 1) => (value === null || value === undefined || !isNum(value) ? "-" : Number.isInteger(value) ? String(value) : value.toFixed(digits));

/**
 * The adoption rule of the design: the success rate is not lower than the baseline, and the token median or the turn median is lower.
 * adopt null: no decision. A figure that is missing on one side is not "lower".
 * @param {Summary} candidate
 * @param {Summary | undefined} baseline
 * @returns {{ adopt: boolean | null, reason: string }}
 */
export function decide(candidate, baseline) {
	if (!baseline) return { adopt: null, reason: "no baseline" };
	// An aborted repair can make the turn or token count look better, even when check.sh passes.
	if (candidate.repairFailures > 0 || baseline.repairFailures > 0) {
		return { adopt: null, reason: `repair failures in the variant (${candidate.repairFailures}) or baseline (${baseline.repairFailures}). Check the failed responses and rerun both.` };
	}
	const figures = `success ${percent(candidate.successRate)} / ${percent(baseline.successRate)}, token median ${figure(candidate.tokensMedian)} / ${figure(baseline.tokensMedian)}, turn median ${figure(candidate.turnsMedian)} / ${figure(baseline.turnsMedian)} (variant / baseline)`;
	if (candidate.successRate < baseline.successRate) return { adopt: false, reason: `the success rate is lower: ${figures}` };
	const tokens = isNum(candidate.tokensMedian) && isNum(baseline.tokensMedian);
	const turns = isNum(candidate.turnsMedian) && isNum(baseline.turnsMedian);
	if (!tokens && !turns) return { adopt: null, reason: `the token median and the turn median cannot be compared: a figure is missing (${figures})` };
	const lower = [];
	if (tokens && candidate.tokensMedian < baseline.tokensMedian) lower.push("the token median");
	if (turns && candidate.turnsMedian < baseline.turnsMedian) lower.push("the turn median");
	if (lower.length === 0) return { adopt: false, reason: `no figure is lower: ${figures}` };
	return { adopt: true, reason: `${lower.join(" and ")} ${lower.length > 1 ? "are" : "is"} lower and the success rate is not lower: ${figures}` };
}

/** task -> runs, of the task summaries of one model + variant. */
const taskSet = (summaries, model, variant) =>
	JSON.stringify(summaries.filter((s) => s.model === model && s.variant === variant && s.task !== ALL).map((s) => [s.task, s.runs]).sort((a, b) => order(a[0], b[0])));

/**
 * One decision for each model + variant that is not the baseline. It compares the "(all)" summaries. No baseline for the model: adopt null, reason "no baseline".
 * A task set or a run count that differs from the baseline: adopt null, reason "the task set differs from the baseline".
 * Then: request errors in the variant or in the baseline give adopt null. A request error can come from an endpoint limit
 * or from a request field that the endpoint refuses: a figure from such a run is not a figure of the model.
 * @param {Summary[]} summaries
 * @param {string} baselineVariant
 * @returns {Array<{ model: string, variant: string, adopt: boolean | null, reason: string }>}
 */
export function decisions(summaries, baselineVariant) {
	const out = [];
	for (const s of summaries) {
		if (s.task !== ALL || s.variant === baselineVariant) continue;
		const baseline = summaries.find((b) => b.task === ALL && b.model === s.model && b.variant === baselineVariant);
		if (baseline && taskSet(summaries, s.model, s.variant) !== taskSet(summaries, s.model, baselineVariant)) {
			out.push({ model: s.model, variant: s.variant, adopt: null, reason: "the task set differs from the baseline" });
			continue;
		}
		if (baseline && (s.errorRuns > 0 || baseline.errorRuns > 0)) {
			const reason = `request errors: ${s.errorRuns} run(s) of the variant and ${baseline.errorRuns} run(s) of the baseline have a model request that ended with an error. Find the cause and run them again.`;
			out.push({ model: s.model, variant: s.variant, adopt: null, reason });
			continue;
		}
		out.push({ model: s.model, variant: s.variant, ...decide(s, baseline) });
	}
	return out;
}

const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const HEADER = "| Task | Runs | Success | Score | Turns | Tool calls | Tokens | Wall s | Repairs | Repair failures | Budget stops | Error runs | HexaHarness events |";

/**
 * One table for each model + variant (medians; a missing figure is "-"; Score is the mean score in percent), with a last row "(all)".
 * For each model with a variant that is not the baseline: a decision table.
 * @param {Summary[]} summaries
 * @param {{ baseline?: string }} [options]
 * @returns {string}
 */
export function toMarkdown(summaries, { baseline = "default" } = {}) {
	const lines = ["# Evaluation report", ""];
	const all = decisions(summaries, baseline);
	const models = [...new Set(summaries.map((s) => s.model))];
	for (const model of models) {
		const variants = [...new Set(summaries.filter((s) => s.model === model).map((s) => s.variant))];
		for (const variant of variants) {
			lines.push(`## ${cell(model)} / ${cell(variant)}`, "", HEADER, "|---|---|---|---|---|---|---|---|---|---|---|---|---|");
			for (const s of summaries.filter((x) => x.model === model && x.variant === variant)) {
				const cells = [s.task, s.runs, percent(s.successRate), isNum(s.scoreMean) ? percent(s.scoreMean) : "-", figure(s.turnsMedian), figure(s.toolCallsMedian), figure(s.tokensMedian), figure(s.wallSecondsMedian), s.repairs, s.repairFailures, s.budgetStops, s.errorRuns, figure(s.harnessEvents)];
				lines.push(`| ${cells.map(cell).join(" | ")} |`);
			}
			lines.push("");
		}
		const own = all.filter((d) => d.model === model);
		if (own.length === 0) {
			lines.push(`No decision: the results have no variant other than the baseline "${cell(baseline)}".`, "");
			continue;
		}
		lines.push(`## ${cell(model)}: decisions against the baseline "${cell(baseline)}"`, "", "| Variant | Decision | Reason |", "|---|---|---|");
		for (const d of own) lines.push(`| ${cell(d.variant)} | ${d.adopt === true ? "adopt" : d.adopt === false ? "do not adopt" : "no decision"} | ${cell(d.reason)} |`);
		lines.push("");
	}
	return `${lines.join("\n").trimEnd()}\n`;
}
