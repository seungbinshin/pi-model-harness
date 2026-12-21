// Unit tests of eval/lib/events.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { countHarnessLog, countHexaEvents, createEventCounter } from "../../eval/lib/events.mjs";

const dirs: string[] = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
});

// Real lines of "pi --mode json" (pi 1.8.0), cut.
const TURN_END = '{"type":"turn_end","message":{"role":"assistant","content":[{"type":"toolCall","id":"c1","name":"bash","arguments":{"command":"echo check"}}],"usage":{"input":10,"output":5,"cacheRead":0,"cacheWrite":0,"reasoning":0,"totalTokens":15},"stopReason":"toolUse"},"toolResults":[]}';
const TOOL_END = '{"type":"tool_execution_end","toolCallId":"c1","toolName":"bash","result":{"content":[{"type":"text","text":"check\\n"}]},"isError":false,"durationMs":14}';
// A real turn_end line of a request that the endpoint refused (pi 1.8.0 exits with status 0), cut.
const REFUSED = '{"type":"turn_end","message":{"role":"assistant","content":[],"usage":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"totalTokens":0},"stopReason":"error","errorMessage":"400: {\\"message\\":\\"Unrecognized request argument supplied: temperature\\",\\"type\\":\\"invalid_request_error\\"}","durationMs":33},"toolResults":[]}';
const turnEnd = (usage?: Record<string, number>) => JSON.stringify({ type: "turn_end", message: { role: "assistant", content: [], ...(usage ? { usage } : {}) }, toolResults: [] });

test("createEventCounter counts turns, tool calls, tokens and extension errors; a line that is not JSON is skipped", () => {
	const counter = createEventCounter();
	for (const line of [TURN_END, TOOL_END, turnEnd(), "not json", '{"type":"extension_error","error":"x"}']) counter.add(line);
	assert.deepEqual(counter.result(), { turns: 2, toolCalls: 1, inputTokens: 10, outputTokens: 5, errorTurns: 0, repairFailures: 0, firstError: "", extensionErrors: 1 });
});

test("createEventCounter separates the harness failure marker from provider errors and keeps the token counts", () => {
	const counter = createEventCounter();
	counter.add(JSON.stringify({ type: "turn_end", message: { stopReason: "error", errorMessage: "HARNESS-REPAIR-FAILED: exhausted", usage: { input: 3, output: 7 } } }));
	counter.add(REFUSED);
	const r = counter.result();
	assert.deepEqual([r.turns, r.inputTokens, r.outputTokens, r.errorTurns, r.repairFailures], [2, 3, 7, 1, 1]);
	assert.match(r.firstError, /^400:/);
});

test("createEventCounter counts model requests that ended with an error, and keeps the first message as one short line", () => {
	const counter = createEventCounter();
	counter.add(REFUSED);
	const result = counter.result();
	assert.equal(result.errorTurns, 1);
	assert.ok(result.firstError.startsWith("400:"), result.firstError);
	assert.ok(!/[\r\n]/.test(result.firstError) && result.firstError.length <= 200);
	assert.deepEqual([result.inputTokens, result.outputTokens], [null, null]);
	const long = createEventCounter();
	long.add(JSON.stringify({ type: "turn_end", message: { role: "assistant", content: [], stopReason: "error", errorMessage: `first line\n${"x".repeat(500)}` } }));
	long.add(REFUSED);
	assert.equal(long.result().errorTurns, 2);
	assert.ok(long.result().firstError.startsWith("first line x") && long.result().firstError.length <= 200);
});

test("createEventCounter adds cache tokens to the input tokens", () => {
	const counter = createEventCounter();
	counter.add(TURN_END);
	counter.add(turnEnd({ input: 1, output: 2, cacheRead: 7, cacheWrite: 0 }));
	assert.deepEqual([counter.result().inputTokens, counter.result().outputTokens], [18, 7]);
});

test("createEventCounter: no usage gives null tokens; a usage of zeros (pi's value when the endpoint reports none) is no usage", () => {
	const none = createEventCounter();
	none.add(turnEnd());
	assert.deepEqual([none.result().inputTokens, none.result().outputTokens], [null, null]);
	const zeros = createEventCounter();
	zeros.add(turnEnd({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 }));
	assert.deepEqual([zeros.result().turns, zeros.result().inputTokens, zeros.result().outputTokens], [1, null, null]);
});

test("countHarnessLog counts the repair and budget events of a model-harness log", () => {
	const lines = [
		{ event: "repair_tool_call_as_text", repairs: 1 },
		{ event: "repair_tool_call_as_text", repairs: 2 },
		{ event: "repair_empty_response", repairs: 1 },
		{ event: "budget_soft", turns: 3 },
		{ event: "budget_hard", turns: 6 },
		{ event: "apply", profile: "x" },
	].map((r) => JSON.stringify(r));
	const text = [...lines, "not json"].join("\n");
	assert.deepEqual(countHarnessLog(text), { repairs: { toolCallAsText: 2, emptyResponse: 1 }, repairFailures: 0, budget: { soft: 1, hard: 1 } });
});

test("countHarnessLog keeps failed repairs separate from retries in the shared main and subagent log", () => {
	const text = [
		{ event: "repair_empty_response", role: "main", repairs: 1 },
		{ event: "repair_failed", role: "main", kind: "emptyResponse", reason: "exhausted", repairs: 1 },
		{ event: "repair_failed", role: "subagent", kind: "toolCallAsText", reason: "hard_limit", repairs: 0 },
	].map((entry) => JSON.stringify(entry)).join("\r\n");
	assert.deepEqual(countHarnessLog(text), { repairs: { toolCallAsText: 0, emptyResponse: 1 }, repairFailures: 2, budget: { soft: 0, hard: 0 } });
	assert.equal(countHarnessLog(text, 1).repairFailures, 2); // main error also appeared in JSON
	assert.equal(countHarnessLog(text.split("\r\n").at(-1)!, 1).repairFailures, 2); // only the subagent could log its failure
	assert.equal(countHarnessLog("", 1).repairFailures, 1);
});

test("countHexaEvents counts the trip wires sensor-regression and repeated-error; no directory gives null", () => {
	const root = mkdtempSync(join(tmpdir(), "pi-model-harness-unit-"));
	dirs.push(root);
	assert.equal(countHexaEvents(join(root, "no-such-dir")), null);
	const dir = join(root, ".hexaharness", "events");
	mkdirSync(dir, { recursive: true });
	const line = (event_type: string, name?: string) => JSON.stringify({ event_type, payload: name ? { name } : {}, task_id: "t1", timestamp: "2026-12-08T00:00:00Z" });
	writeFileSync(join(dir, "2026-12-07.jsonl"), [line("trip-wire.fired", "sensor-regression"), line("trip-wire.fired", "repeated-error"), "not json"].join("\n"));
	writeFileSync(join(dir, "2026-12-08.jsonl"), [line("trip-wire.fired", "sensor-regression"), line("trip-wire.fired", "budget"), line("task.started")].join("\n"));
	writeFileSync(join(dir, "notes.txt"), line("trip-wire.fired", "sensor-regression"));
	assert.deepEqual(countHexaEvents(dir), { sensorRegression: 2, repeatedError: 1 });
});
