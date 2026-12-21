// Unit tests of guards.ts. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { looksLikeToolCall, RunGuards } from "../../extensions/model-harness/guards.ts";
import type { Profile } from "../../extensions/model-harness/profile.ts";

const EMPTY_REPAIR = "HARNESS-REPAIR: Your last reply had no tool call and no text. Continue the task: send the next tool call or the final answer.";
const TEXT_REPAIR = "HARNESS-REPAIR: Your last reply has a tool call as plain text. No tool ran. Send the same call again as a tool call.";
const empty = { completed: true, toolResultCount: 0, text: "", hasToolCall: false };
const asText = { completed: true, toolResultCount: 0, text: '<tool_call>{"name":"bash"}</tool_call>', hasToolCall: false };
const withTool = { completed: true, toolResultCount: 1, text: "", hasToolCall: true };
const plain = { completed: true, toolResultCount: 0, text: "done", hasToolCall: false };
const profile = (fields: Partial<Profile>): Profile => ({ id: "p", match: [], ...fields });

test("looksLikeToolCall finds a tool call that is written as text", () => {
	for (const text of ['<tool_call>{"name":"bash"}</tool_call>', "<function=bash>", '<invoke name="bash">', '{"name": "bash", "arguments": {"command": "ls"}}']) assert.equal(looksLikeToolCall(text), true, text);
});

test("looksLikeToolCall gives false for plain text", () => {
	for (const text of ["I will run the tests now.", "Pass the arguments to the function.", ""]) assert.equal(looksLikeToolCall(text), false, text);
});

test("an empty reply gets a repair, up to the count of the profile", () => {
	const guards = new RunGuards();
	const p = profile({ repair: { emptyResponse: 2 } });
	assert.deepEqual(guards.onTurnEnd(empty, p), { kind: "repair_empty_response", instruction: EMPTY_REPAIR, count: 1 });
	assert.deepEqual(guards.onTurnEnd(empty, p), { kind: "repair_empty_response", instruction: EMPTY_REPAIR, count: 2 });
	assert.deepEqual(guards.onTurnEnd(empty, p), { kind: "repair_failed", failure: { kind: "emptyResponse", reason: "exhausted", repairs: 2 } });
});

test("a tool call as plain text gets a repair, up to the count of the profile", () => {
	const guards = new RunGuards();
	const p = profile({ repair: { toolCallAsText: 1 } });
	assert.deepEqual(guards.onTurnEnd(asText, p), { kind: "repair_tool_call_as_text", instruction: TEXT_REPAIR, count: 1 });
	assert.deepEqual(guards.onTurnEnd(asText, p), { kind: "repair_failed", failure: { kind: "toolCallAsText", reason: "exhausted", repairs: 1 } });
});

test("a turn that did not complete gets no repair, and it is counted", () => {
	const guards = new RunGuards();
	assert.equal(guards.onTurnEnd({ ...empty, completed: false }, profile({ repair: { emptyResponse: 2 } })), undefined);
	assert.equal(guards.turns, 1);
});

test("the soft limit gives one instruction when the turn count reaches softTurns", () => {
	const guards = new RunGuards();
	const p = profile({ budget: { softTurns: 3, hardTurns: 6 } });
	assert.equal(guards.onTurnEnd(withTool, p), undefined);
	assert.equal(guards.onTurnEnd(withTool, p), undefined);
	assert.deepEqual(guards.onTurnEnd(withTool, p), { kind: "budget_soft", count: 3, instruction: "HARNESS-BUDGET-REACHED after 3 turns. Stop checks. State the result and what is not verified." });
	assert.equal(guards.onTurnEnd(withTool, p), undefined); // one time only
});

test("the soft limit needs a tool result in the turn", () => {
	const guards = new RunGuards();
	const p = profile({ budget: { softTurns: 3, hardTurns: 6 } });
	for (let turn = 1; turn <= 3; turn++) assert.equal(guards.onTurnEnd(plain, p), undefined);
});

test("the hard limit blocks tool calls when the turn count reaches hardTurns", () => {
	const guards = new RunGuards();
	const p = profile({ budget: { softTurns: 3, hardTurns: 6 } });
	assert.equal(guards.onToolCall(p), undefined);
	for (let turn = 1; turn <= 5; turn++) {
		guards.onTurnEnd(withTool, p);
		assert.equal(guards.onToolCall(p), undefined, `turn ${turn}`);
	}
	guards.onTurnEnd(withTool, p);
	assert.deepEqual(guards.onToolCall(p), { reason: "Turn budget is used. Give the final answer now.", turns: 6 });
});

test("reset starts a new run: turns is 0, and the soft limit and the repairs can occur again", () => {
	const guards = new RunGuards();
	const p = profile({ budget: { softTurns: 1 }, repair: { emptyResponse: 1, toolCallAsText: 1 } });
	const run = () => {
		assert.equal(guards.onTurnEnd(withTool, p)?.kind, "budget_soft");
		assert.equal(guards.onTurnEnd(empty, p)?.kind, "repair_empty_response");
		assert.equal(guards.onTurnEnd(asText, p)?.kind, "repair_tool_call_as_text");
		assert.equal(guards.onTurnEnd(withTool, p), undefined);
		assert.equal(guards.onTurnEnd(empty, p)?.kind, "repair_failed");
	};
	run();
	guards.reset();
	assert.equal(guards.turns, 0);
	run();
});

test("no profile, or a profile with no budget and no repair, gives no action", () => {
	for (const p of [undefined, profile({}), profile({ repair: { emptyResponse: 0, toolCallAsText: 0 } })]) {
		const guards = new RunGuards();
		for (const turn of [empty, asText, withTool, plain, withTool, withTool]) assert.equal(guards.onTurnEnd(turn, p), undefined);
		assert.equal(guards.onToolCall(p), undefined);
	}
});

test("a code example or ordinary data does not ask for a tool call", () => {
	for (const text of ['The tag is <tool_call>.', '```xml\n<function=bash>\n```', '{"arguments":{}}', '{"name":"","arguments":{}}', '{"name":"bash","arguments":[]}']) {
		assert.equal(looksLikeToolCall(text), false, text);
	}
});

test("a preamble, a function wrapper or an array may precede a call", () => {
	for (const text of ['Checking now.\n<tool_call>{"name":"bash"}</tool_call>', '{"type":"function","function":{"name":"bash","arguments":{}}}', '[{"name":"read","arguments":{}}]']) {
		assert.equal(looksLikeToolCall(text), true, text);
	}
});

test("a retry that switches to a disabled failure type cannot silently succeed", () => {
	const g = new RunGuards();
	const p = profile({ repair: { toolCallAsText: 1, emptyResponse: 0 } });
	assert.equal(g.onTurnEnd(empty, p), undefined);
	assert.equal(g.onTurnEnd(asText, p)?.kind, "repair_tool_call_as_text");
	assert.deepEqual(g.onAssistantEnd(empty, p), { kind: "emptyResponse", repairs: 0, reason: "exhausted" });
});

test("a structured call, a tool result and an incomplete turn never request repair", () => {
	const g = new RunGuards();
	const p = profile({ repair: { emptyResponse: 1, toolCallAsText: 1 }, budget: { softTurns: 1 } });
	for (const turn of [{ ...asText, hasToolCall: true }, { ...withTool, completed: false }, { ...empty, completed: false }]) {
		assert.equal(g.onAssistantEnd(turn, p), undefined);
		assert.equal(g.onTurnEnd(turn, p), undefined);
	}
	assert.equal(g.onTurnEnd({ ...asText, toolResultCount: 1 }, p)?.kind, "budget_soft");
	assert.equal(g.onSettled(false), undefined);
});

test("a malformed retry can switch type without resetting either budget or counting the failure as an attempt", () => {
	const g = new RunGuards();
	const p = profile({ repair: { emptyResponse: 1, toolCallAsText: 1 } });
	assert.equal(g.onAssistantEnd(empty, p), undefined);
	assert.equal(g.onTurnEnd(empty, p)?.kind, "repair_empty_response");
	assert.equal(g.onAssistantEnd(asText, p), undefined);
	assert.equal(g.onTurnEnd(asText, p)?.kind, "repair_tool_call_as_text");
	const failure = { kind: "emptyResponse", repairs: 1, reason: "exhausted" };
	assert.deepEqual(g.onAssistantEnd(empty, p), failure);
	assert.deepEqual(g.onTurnEnd({ ...empty, completed: false }, p), { kind: "repair_failed", failure });
	assert.equal(g.onSettled(false), undefined);
});

test("the hard limit stops a repair even when attempts remain and precludes a soft continuation", () => {
	const p = profile({ repair: { emptyResponse: 5 }, budget: { hardTurns: 2, softTurns: 2 } });
	const g = new RunGuards();
	assert.equal(g.onTurnEnd(empty, p)?.kind, "repair_empty_response");
	assert.deepEqual(g.onAssistantEnd(empty, p), { kind: "emptyResponse", reason: "hard_limit", repairs: 1 });
	assert.equal(g.onTurnEnd({ ...empty, completed: false }, p)?.kind, "repair_failed");
	g.reset();
	assert.equal(g.onTurnEnd(plain, p), undefined);
	assert.equal(g.onTurnEnd(withTool, p), undefined);
});

test("a provider error or abort during a repair only becomes a failure at settlement", () => {
	const p = profile({ repair: { emptyResponse: 2 } });
	for (const aborted of [false, true]) {
		const g = new RunGuards();
		assert.equal(g.onTurnEnd(empty, p)?.kind, "repair_empty_response");
		assert.equal(g.onTurnEnd({ ...empty, completed: false }, p), undefined);
		assert.deepEqual(g.onSettled(aborted), { kind: "emptyResponse", reason: aborted ? "aborted" : "error", repairs: 1 });
		assert.equal(g.onSettled(aborted), undefined);
	}
});

test("a successful pi retry and a new run clear pending repair state", () => {
	const p = profile({ repair: { emptyResponse: 1 } });
	for (const end of [plain, withTool, undefined]) {
		const g = new RunGuards();
		g.onTurnEnd(empty, p);
		g.onTurnEnd({ ...empty, completed: false }, p);
		if (end) g.onTurnEnd(end, p);
		else g.reset();
		assert.equal(g.onSettled(false), undefined);
	}
});
