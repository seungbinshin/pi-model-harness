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
	assert.equal(guards.onTurnEnd(empty, p), undefined);
});

test("a tool call as plain text gets a repair, up to the count of the profile", () => {
	const guards = new RunGuards();
	const p = profile({ repair: { toolCallAsText: 1 } });
	assert.deepEqual(guards.onTurnEnd(asText, p), { kind: "repair_tool_call_as_text", instruction: TEXT_REPAIR, count: 1 });
	assert.equal(guards.onTurnEnd(asText, p), undefined);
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
		for (const turn of [withTool, empty, asText]) assert.equal(guards.onTurnEnd(turn, p), undefined);
	};
	run();
	guards.reset();
	assert.equal(guards.turns, 0);
	run();
});

test("no profile, or a profile with no budget and no repair, gives no action", () => {
	for (const p of [undefined, profile({})]) {
		const guards = new RunGuards();
		for (const turn of [empty, asText, withTool, plain, withTool, withTool]) assert.equal(guards.onTurnEnd(turn, p), undefined);
		assert.equal(guards.onToolCall(p), undefined);
	}
});
