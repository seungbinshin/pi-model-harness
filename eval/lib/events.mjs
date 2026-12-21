// Counts of one evaluation run: from the JSON lines of "pi --mode json", from the model-harness log, and from HexaHarness events.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const parse = (line) => {
	try {
		const value = JSON.parse(line);
		return value && typeof value === "object" ? value : undefined;
	} catch {
		return undefined;
	}
};
const num = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * Counts from the JSON lines that "pi --mode json" prints. add(line) takes one line; a line that is not JSON is skipped.
 * turns: lines with type "turn_end". toolCalls: lines with type "tool_execution_end". Tokens: for each "turn_end" line, from message.usage:
 * inputTokens += input + cacheRead + cacheWrite, outputTokens += output (numbers only). Both are null when no line has usage.
 * A usage whose numbers are all 0 is not usage: pi gives zeros when the endpoint reports no usage.
 * errorTurns: failed model requests (pi 1.8.0 still exits with status 0). The harness's own error marker counts toward repairFailures instead.
 * firstError: message.errorMessage of the first such line, as one line of 200 characters or less. It is for the console only, never for the record.
 * extensionErrors: lines with type "extension_error".
 * @returns {{ add(line: string): void, result(): { turns: number, toolCalls: number, inputTokens: number | null, outputTokens: number | null, errorTurns: number, repairFailures: number, firstError: string, extensionErrors: number } }}
 */
export function createEventCounter() {
	let turns = 0;
	let toolCalls = 0;
	let extensionErrors = 0;
	let errorTurns = 0;
	let repairFailures = 0;
	let firstError = "";
	/** @type {number | null} */
	let inputTokens = null;
	/** @type {number | null} */
	let outputTokens = null;
	return {
		add(line) {
			const event = parse(line);
			if (!event) return;
			if (event.type === "turn_end") {
				turns++;
				if (event.message?.stopReason === "error") {
					const message = String(event.message.errorMessage ?? "no error message");
					if (message.startsWith("HARNESS-REPAIR-FAILED: ")) repairFailures++;
					else if (++errorTurns === 1) firstError = message.replace(/\s+/g, " ").trim().slice(0, 200);
				}
				const usage = event.message?.usage;
				if (!usage || typeof usage !== "object") return;
				const input = num(usage.input) + num(usage.cacheRead) + num(usage.cacheWrite);
				const output = num(usage.output);
				if (input === 0 && output === 0) return;
				inputTokens = (inputTokens ?? 0) + input;
				outputTokens = (outputTokens ?? 0) + output;
			} else if (event.type === "tool_execution_end") toolCalls++;
			else if (event.type === "extension_error") extensionErrors++;
		},
		result: () => ({ turns, toolCalls, inputTokens, outputTokens, errorTurns, repairFailures, firstError, extensionErrors }),
	};
}

/**
 * Counts from the shared model-harness log of one run. A repair_failed event is not another retry.
 * @param {string} text
 * @param {number} mainFailures main-session JSON markers, used when the corresponding log lines are missing
 * @returns {{ repairs: { toolCallAsText: number, emptyResponse: number }, repairFailures: number, budget: { soft: number, hard: number } }}
 */
export function countHarnessLog(text, mainFailures = 0) {
	const out = { repairs: { toolCallAsText: 0, emptyResponse: 0 }, repairFailures: 0, budget: { soft: 0, hard: 0 } };
	let loggedMain = 0;
	for (const line of text.split(/\r?\n/)) {
		const row = parse(line);
		const event = row?.event;
		if (event === "repair_tool_call_as_text") out.repairs.toolCallAsText++;
		else if (event === "repair_empty_response") out.repairs.emptyResponse++;
		else if (event === "repair_failed") {
			if (row.role === "subagent") out.repairFailures++;
			else loggedMain++;
		} else if (event === "budget_soft") out.budget.soft++;
		else if (event === "budget_hard") out.budget.hard++;
	}
	out.repairFailures += Math.max(loggedMain, mainFailures);
	return out;
}

/**
 * Counts from <work>/.hexaharness/events/*.jsonl: lines whose event_type is "trip-wire.fired" and whose payload.name is "sensor-regression" or "repeated-error".
 * null when the directory is not there.
 * @param {string} eventsDir
 * @returns {{ sensorRegression: number, repeatedError: number } | null}
 */
export function countHexaEvents(eventsDir) {
	if (!existsSync(eventsDir)) return null;
	const out = { sensorRegression: 0, repeatedError: 0 };
	for (const file of readdirSync(eventsDir).filter((f) => f.endsWith(".jsonl"))) {
		let text;
		try {
			text = readFileSync(join(eventsDir, file), "utf8");
		} catch {
			continue;
		}
		for (const line of text.split(/\r?\n/)) {
			const event = parse(line);
			if (event?.event_type !== "trip-wire.fired") continue;
			if (event.payload?.name === "sensor-regression") out.sensorRegression++;
			else if (event.payload?.name === "repeated-error") out.repeatedError++;
		}
	}
	return out;
}
