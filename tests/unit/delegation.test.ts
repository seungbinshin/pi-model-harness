// Unit tests of scripts/lib/delegation.mjs: the pure parts of the delegation testbench.
// Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	agentOf,
	applyOf,
	childArgs,
	collectRun,
	describeExtensionFiles,
	errorLine,
	fanoutPrompt,
	judgeAgentProbe,
	judgeOtherModels,
	judgeParallel,
	judgeRun,
	judgeSingle,
	modelKey,
	parseAgent,
	probeArgs,
	readLog,
} from "../../scripts/lib/delegation.mjs";
import { normalizeModelName } from "../../extensions/model-harness/profile.ts";
import { parseOptions } from "../../scripts/delegation.mjs";

// --- parseAgent ---
/** The definition in a text that pi uses. A text that pi does not use stops the test. */
const definition = (text: string) => {
	const agent = parseAgent(text);
	if ("problem" in agent) throw new Error(`pi does not use this text: ${agent.problem}`);
	return agent;
};

test("parseAgent: name, description, tools and model of a definition, and the text after the front matter", () => {
	const agent = parseAgent("---\nname: scout\ndescription: Finds files\ntools: read, grep, find, ls\nmodel: internal/small-latest\n---\n\nFind the files.\n");
	assert.deepEqual(agent, { name: "scout", description: "Finds files", tools: ["read", "grep", "find", "ls"], model: "internal/small-latest", prompt: "\nFind the files.\n" });
});

test("parseAgent: no tools line and no model line", () => {
	const agent = definition("---\nname: worker\ndescription: Does one task\n---\nDo the task.\n");
	assert.equal(agent.tools, undefined);
	assert.equal(agent.model, undefined);
	assert.equal(agent.name, "worker");
});

test("parseAgent: quotes, a comment, a list in brackets, a list on lines, CRLF and a byte order mark", () => {
	assert.equal(definition('---\nname: "a b"\ndescription: \'x: y\'\nmodel: internal/llm-latest   # the fast model\n---\n').model, "internal/llm-latest");
	assert.equal(definition('---\nname: "a b"\ndescription: \'x: y\'\n---\n').name, "a b");
	assert.equal(definition('---\nname: "a b"\ndescription: \'x: y\'\n---\n').description, "x: y");
	assert.deepEqual(definition("---\nname: a\ndescription: d\ntools: [read, 'bash']\n---\n").tools, ["read", "bash"]);
	assert.deepEqual(definition("---\nname: a\ndescription: d\ntools:\n  - read\n  - ls\nmodel: m\n---\n").tools, ["read", "ls"]);
	assert.equal(definition("---\nname: a\ndescription: d\ntools:\n  - read\n  - ls\nmodel: m\n---\n").model, "m");
	assert.equal(definition("\uFEFF---\r\nname: a\r\ndescription: d\r\nmodel: m\r\n---\r\nBody\r\n").model, "m");
	// A "#" in a value with no space before it is part of the value.
	assert.equal(definition("---\nname: a\ndescription: issue#12\n---\n").description, "issue#12");
});

test("parseAgent: a file that pi does not use gives the reason", () => {
	assert.deepEqual(parseAgent("Just text.\n"), { problem: "no front matter" });
	assert.deepEqual(parseAgent("---\nname: a\n"), { problem: "the front matter has no end line" });
	assert.deepEqual(parseAgent("---\ndescription: d\n---\n"), { problem: "no name" });
	assert.deepEqual(parseAgent("---\nname: a\n---\n"), { problem: "no description" });
	assert.deepEqual(parseAgent("---\nname: a\ndescription:\n---\n"), { problem: "no description" });
});

// --- agentOf ---
test("agentOf: the fields of a front matter that pi read, by the rules of pi's subagent example", () => {
	assert.deepEqual(agentOf({ name: "scout", description: "Finds files", tools: "read, grep ,ls", model: "internal/small-latest" }, "Find."), { name: "scout", description: "Finds files", tools: ["read", "grep", "ls"], model: "internal/small-latest", prompt: "Find." });
	assert.deepEqual(agentOf({ name: "a", description: "d", tools: ["read", " bash ", 5, ""] }, ""), { name: "a", description: "d", tools: ["read", "bash"], prompt: "" });
	// A tools value of another kind gives the default tools. A model that is not text is no model.
	assert.deepEqual(agentOf({ name: "a", description: "d", tools: 5, model: 7 }, "x"), { name: "a", description: "d", prompt: "x" });
	assert.deepEqual(agentOf({ name: "a", description: "d", tools: [] }, "x"), { name: "a", description: "d", prompt: "x" });
});

test("agentOf: pi does not use a definition with no name or no description", () => {
	assert.deepEqual(agentOf({ description: "d" }, ""), { problem: "no name" });
	assert.deepEqual(agentOf({ name: 5, description: "d" }, ""), { problem: "no name" });
	assert.deepEqual(agentOf({ name: "a" }, ""), { problem: "no description" });
	assert.deepEqual(agentOf({ name: "a", description: ["d"] }, ""), { problem: "no description" });
	assert.deepEqual(agentOf({}, "Just text."), { problem: "no front matter" });
	assert.deepEqual(agentOf(undefined, "x"), { problem: "no front matter" });
});

// --- probeArgs, childArgs ---
test("probeArgs and childArgs: the options that pi's subagent example gives to the child process", () => {
	const scout = { name: "scout", model: "internal/small-latest", tools: ["read", "ls"] };
	assert.deepEqual(probeArgs(scout), ["--model", "internal/small-latest", "--tools", "read,ls"]);
	assert.deepEqual(probeArgs({ name: "worker" }), []);
	assert.deepEqual(childArgs(scout, { promptFile: "/tmp/p.md", task: "Do it." }), ["--mode", "json", "-p", "--no-session", "--model", "internal/small-latest", "--tools", "read,ls", "--append-system-prompt", "/tmp/p.md", "Task: Do it."]);
	// An agent with no model line runs on the model of the main session.
	assert.deepEqual(childArgs({ name: "worker" }, { mainModel: "internal/big-latest", task: "Do it." }), ["--mode", "json", "-p", "--no-session", "--model", "internal/big-latest", "Task: Do it."]);
});

// --- fanoutPrompt ---
test("fanoutPrompt: the front matter is removed and the goal replaces $@ and $ARGUMENTS", () => {
	assert.equal(fanoutPrompt('---\ndescription: Split\nargument-hint: "<goal>"\n---\nGoal: $@\n\nAgain: $ARGUMENTS\n', "Do the tasks."), "Goal: Do the tasks.\n\nAgain: Do the tasks.\n");
	assert.equal(fanoutPrompt("Goal: $@\n", "x $& y"), "Goal: x $& y\n");
});

test("fanoutPrompt: the other argument forms of a pi prompt template give what pi gives for /fanout <goal>", () => {
	const goal = "Do the three tasks.";
	assert.equal(fanoutPrompt("A: ${@:-nothing}\nB: ${ARGUMENTS:-nothing}\n", goal), "A: Do the three tasks.\nB: Do the three tasks.\n");
	assert.equal(fanoutPrompt("First: $1. Second: $2. Sixth: [$6]\n", goal), "First: Do. Second: the. Sixth: []\n");
	assert.equal(fanoutPrompt("${1:-x} ${9:-none}\n", goal), "Do none\n");
	assert.equal(fanoutPrompt("Rest: ${@:2}\nTwo: ${@:2:2}\n", goal), "Rest: the three tasks.\nTwo: the three\n");
	// The goal is not read again as a template.
	assert.equal(fanoutPrompt("Goal: $@\n", "pay $1 now"), "Goal: pay $1 now\n");
});

test("fanoutPrompt: a template with no place for the goal gets the goal at its end", () => {
	assert.equal(fanoutPrompt("---\ndescription: d\n---\nUse worker agents.\n", "Do the tasks."), "Use worker agents.\n\nDo the tasks.\n");
	assert.equal(fanoutPrompt("Use worker agents.", "Do the tasks."), "Use worker agents.\n\nDo the tasks.\n");
});

// --- readLog ---
test("readLog: the apply lines and the startup problems, and a line that is not JSON is skipped", () => {
	const text = [
		'{"time":"2026-12-15T01:31:05.097Z","pid":698,"role":"main","event":"startup","problems":["p1"]}',
		'{"time":"2026-12-15T01:31:05.132Z","pid":698,"role":"main","event":"apply","model":"internal/big-latest","underlying":"moonshotai/Kimi-K3.1-Pro","profile":"kimi-k3.1-pro","tools":["subagent"]}',
		"half a li",
		'{"time":"2026-12-15T01:31:05.594Z","pid":709,"role":"subagent","event":"apply","model":"internal/vision-latest","underlying":"Qwen/Qwen3.6-35B-A3B","profile":"qwen3.6-35b-a3b","tools":["read","ls"]}',
		'{"time":"2026-12-15T01:31:06.000Z","pid":709,"role":"subagent","event":"parallel_execute","calls":2}',
	].join("\n");
	const log = readLog(text);
	assert.deepEqual(log.problems, ["p1"]);
	assert.equal(log.applies.length, 2);
	assert.deepEqual(log.applies[1], { pid: 709, role: "subagent", model: "internal/vision-latest", underlying: "Qwen/Qwen3.6-35B-A3B", profile: "qwen3.6-35b-a3b", tools: ["read", "ls"], timeMs: Date.parse("2026-12-15T01:31:05.594Z") });
	assert.deepEqual(readLog(""), { applies: [], problems: [] });
});

test("applyOf: the last apply line of the process, or the one line when the process id is not the id of pi", () => {
	const a = { pid: 1, role: "main", model: "m1", underlying: "u1", profile: "p1", tools: [], timeMs: 1 };
	const b = { ...a, pid: 2, model: "m2" };
	const later = { ...a, model: "m3" };
	assert.equal(applyOf([a, b, later], 1), later);
	assert.equal(applyOf([a, b], 2), b);
	// pi was started through a wrapper: the id of the wrapper is not the id in the log. One line is not ambiguous.
	assert.equal(applyOf([b], 77), b);
	assert.equal(applyOf([a, b], 77), undefined);
	assert.equal(applyOf([], 1), undefined);
	assert.equal(applyOf([a], undefined), a);
});

// --- collectRun ---
const line = (record: Record<string, unknown>) => JSON.stringify(record);
const assistant = (text: string, extra: Record<string, unknown> = {}) => ({ role: "assistant", content: [{ type: "thinking", thinking: "t" }, { type: "text", text }], stopReason: "stop", ...extra });
const childResult = (extra: Record<string, unknown> = {}) => ({ agent: "scout", exitCode: 0, stderr: "", model: "internal/small-latest", stopReason: "stop", usage: { turns: 1 }, messages: [], ...extra });

test("collectRun: a single call, its result, the final answer and the turn count", () => {
	const run = collectRun();
	run.add(line({ type: "tool_execution_start", toolCallId: "c1", toolName: "subagent", args: { agent: "scout", task: "Say MH-1" } }));
	run.add("not json");
	run.add(line({ type: "tool_execution_end", toolCallId: "c1", toolName: "subagent", isError: false, durationMs: 533, result: { content: [{ type: "text", text: "MH-1" }], details: { mode: "single", results: [childResult()] } } }));
	run.add(line({ type: "turn_end", message: assistant("") }));
	run.add(line({ type: "message_end", message: { role: "user", content: "x" } }));
	run.add(line({ type: "message_end", message: assistant("The agent said MH-1.") }));
	run.add(line({ type: "turn_end", message: assistant("The agent said MH-1.") }));
	const result = run.result();
	assert.equal(result.turns, 2);
	assert.equal(result.errorTurns, 0);
	assert.equal(result.finalText, "The agent said MH-1.");
	assert.deepEqual(result.calls, [{ id: "c1", mode: "single", agents: ["scout"], done: true, isError: false, durationMs: 533, text: "MH-1", results: [{ agent: "scout", exitCode: 0, stopReason: "stop", model: "internal/small-latest", turns: 1, problem: "" }] }]);
});

test("collectRun: the mode of a call comes from its arguments", () => {
	const mode = (args: unknown) => {
		const run = collectRun();
		run.add(line({ type: "tool_execution_start", toolCallId: "c", toolName: "subagent", args }));
		return [run.result().calls[0].mode, run.result().calls[0].agents];
	};
	assert.deepEqual(mode({ tasks: [{ agent: "worker", task: "a" }, { agent: "worker", task: "b" }, { agent: "scout", task: "c" }] }), ["parallel", ["worker", "worker", "scout"]]);
	assert.deepEqual(mode({ chain: [{ agent: "scout", task: "a" }, { agent: "worker", task: "{previous}" }] }), ["chain", ["scout", "worker"]]);
	assert.deepEqual(mode({ agent: "scout", task: "a" }), ["single", ["scout"]]);
	// pi's example refuses a call that has two modes, or none.
	assert.deepEqual(mode({ agent: "scout", task: "a", tasks: [{ agent: "worker", task: "b" }] }), ["invalid", []]);
	assert.deepEqual(mode({}), ["invalid", []]);
	assert.deepEqual(mode("text"), ["invalid", []]);
});

test("collectRun: a call of another tool is not a subagent call, and a call with no end is not done", () => {
	const run = collectRun();
	run.add(line({ type: "tool_execution_start", toolCallId: "b1", toolName: "bash", args: { command: "ls" } }));
	run.add(line({ type: "tool_execution_end", toolCallId: "b1", toolName: "bash", isError: false, result: { content: [] } }));
	run.add(line({ type: "tool_execution_start", toolCallId: "c1", toolName: "subagent", args: { agent: "scout", task: "x" } }));
	const result = run.result();
	assert.equal(result.toolCalls, 1);
	assert.equal(result.calls.length, 1);
	assert.equal(result.calls[0].done, false);
});

test("collectRun: the problem of a child result, and an error turn of the main model", () => {
	const run = collectRun();
	run.add(line({ type: "tool_execution_start", toolCallId: "c1", toolName: "subagent", args: { tasks: [{ agent: "worker", task: "a" }, { agent: "worker", task: "b" }, { agent: "worker", task: "c" }, { agent: "worker", task: "d" }] } }));
	run.add(line({
		type: "tool_execution_end", toolCallId: "c1", toolName: "subagent", isError: true, durationMs: 9,
		result: { content: [{ type: "text", text: "Parallel: 1/4 succeeded" }], details: { mode: "parallel", results: [
			childResult({ agent: "worker" }),
			childResult({ agent: "worker", exitCode: 1, stderr: "Warning: w\nError: Model x is ambiguous\nmore" }),
			childResult({ agent: "worker", stopReason: "error", errorMessage: "404 The model does not exist" }),
			childResult({ agent: "worker", stopReason: "aborted" }),
		] } },
	}));
	run.add(line({ type: "turn_end", message: assistant("", { stopReason: "error", errorMessage: "400 bad\n request" }) }));
	const result = run.result();
	assert.deepEqual(result.calls[0].results.map((r: { problem: string }) => r.problem), ["", "exit 1: Error: Model x is ambiguous", "the model request failed: 404 The model does not exist", "the run was stopped"]);
	assert.equal(result.errorTurns, 1);
	assert.equal(result.firstError, "400 bad request");
});

test("collectRun: a child that pi's example did not start has the message of the example as its problem", () => {
	const run = collectRun();
	run.add(line({ type: "tool_execution_start", toolCallId: "c1", toolName: "subagent", args: { agent: "nobody", task: "x" } }));
	run.add(line({
		type: "tool_execution_end", toolCallId: "c1", toolName: "subagent", isError: true, durationMs: 1,
		result: { content: [{ type: "text", text: "Agent failed" }], details: { mode: "single", results: [
			{ agent: "nobody", agentSource: "unknown", task: "x", status: "failed", exitCode: null, messages: [], stderr: "", usage: { turns: 0 }, errorMessage: 'Unknown agent: "nobody". Available agents: "scout".' },
		] } },
	}));
	assert.equal(run.result().calls[0].results[0].problem, 'Unknown agent: "nobody". Available agents: "scout".');
	// A status of the example with no message, and a stop by the user.
	const problemOf = (result: Record<string, unknown>) => {
		const one = collectRun();
		one.add(line({ type: "tool_execution_start", toolCallId: "c", toolName: "subagent", args: { agent: "a", task: "x" } }));
		one.add(line({ type: "tool_execution_end", toolCallId: "c", toolName: "subagent", isError: true, result: { content: [], details: { results: [result] } } }));
		return one.result().calls[0].results[0].problem;
	};
	assert.equal(problemOf({ agent: "a", status: "failed", exitCode: null, stderr: "" }), "the subagent did not start");
	assert.equal(problemOf({ agent: "a", status: "aborted", exitCode: null, stderr: "", errorMessage: "Subagent was aborted" }), "the run was stopped");
	assert.equal(problemOf({ agent: "a", status: "completed", exitCode: 0, stderr: "", stopReason: "stop" }), "");
	// The exit status and the error line of stderr say more than the message "Subagent exited with code 1".
	assert.equal(problemOf({ agent: "a", status: "failed", exitCode: 1, stderr: "Error: no key\n", errorMessage: "Subagent exited with code 1" }), "exit 1: Error: no key");
});

// --- errorLine ---
test("errorLine: the line of stderr that names the error, not a warning before it", () => {
	assert.equal(errorLine("Warning: something small\nError: the real cause\n    at x (y.js:1:1)\n"), "Error: the real cause");
	assert.equal(errorLine("(node:1) ExperimentalWarning: x\nerror: lower case too\n"), "error: lower case too");
	// With no error line: the last line that has text.
	assert.equal(errorLine("first\nsecond\n\n"), "second");
	assert.equal(errorLine(""), "");
	assert.equal(errorLine(undefined), "");
});

// --- parseOptions of scripts/delegation.mjs ---
test("parseOptions: the defaults, and each option", () => {
	assert.deepEqual(parseOptions([]), { agentDir: undefined, main: undefined, static: false, stages: ["agents", "single", "parallel"], agent: undefined, timeoutMs: 600000, workDir: undefined, help: false });
	const options = parseOptions(["--agent-dir", "/a", "--main", "internal/big-latest", "--stages", "parallel, agents,agents", "--agent", "scout", "--timeout-ms", "5000", "--work-dir", "/w"]);
	assert.deepEqual(options, { agentDir: "/a", main: "internal/big-latest", static: false, stages: ["agents", "parallel"], agent: "scout", timeoutMs: 5000, workDir: "/w", help: false });
	assert.equal(parseOptions(["--static"]).static, true);
	assert.equal(parseOptions(["-h"]).help, true);
});

test("parseOptions: an unknown option, a missing value and a value that is not permitted are errors", () => {
	assert.throws(() => parseOptions(["--bogus"]), /Unknown option: --bogus/);
	assert.throws(() => parseOptions(["--main"]), /--main needs a value/);
	assert.throws(() => parseOptions(["--stages", "agents,nothing"]), /unknown stage nothing/);
	assert.throws(() => parseOptions(["--stages", ","]), /no stage/);
	assert.throws(() => parseOptions(["--timeout-ms", "0"]), /--timeout-ms needs a number/);
	assert.throws(() => parseOptions(["--timeout-ms", "1e3"]), /--timeout-ms needs a number/);
	assert.throws(() => parseOptions(["--static", "--stages", "agents"]), /cannot be used together/);
});

// --- describeExtensionFiles ---
test("describeExtensionFiles: the copy in the agent directory against the example of the installed pi", () => {
	const example = { "index.ts": "A", "agents.ts": "B" };
	assert.equal(describeExtensionFiles({ "index.ts": "A", "agents.ts": "B" }, example, "1.8.0"), "the files are the same as the example of pi 1.8.0");
	assert.equal(describeExtensionFiles({ "index.ts": "A\r\n", "agents.ts": "B" }, { "index.ts": "A\n", "agents.ts": "B" }, "1.8.0"), "the files are the same as the example of pi 1.8.0");
	assert.match(describeExtensionFiles({ "index.ts": "A2", "agents.ts": "B" }, example, "1.9.0"), /index\.ts is not the same as the example of pi 1\.9\.0/);
	assert.match(describeExtensionFiles({ "index.ts": "A2", "agents.ts": "B2" }, example, "1.9.0"), /index\.ts and agents\.ts are not the same as the example of pi 1\.9\.0/);
	assert.match(describeExtensionFiles({ "index.ts": "A" }, example, "1.8.0"), /agents\.ts is not the same/);
	assert.match(describeExtensionFiles({}, example, "1.8.0"), /not in extensions\/subagent of the agent directory/);
	assert.match(describeExtensionFiles({ "index.ts": "A", "agents.ts": "B" }, undefined, undefined), /not compared/);
});

// --- judgeAgentProbe ---
const main = { model: "internal/big-latest", underlying: "moonshotai/Kimi-K3.1-Pro", profile: "kimi-k3.1-pro" };
const smallApply = { pid: 1, role: "subagent", model: "internal/small-latest", underlying: "Qwen/Qwen3.6-35B-A3B", profile: "qwen3.6-35b-a3b", tools: ["read", "ls"], timeMs: 1 };

test("judgeAgentProbe: an agent that starts on another model is ok", () => {
	const verdict = judgeAgentProbe({ agent: { name: "scout", model: "internal/small-latest", tools: ["read", "ls"] }, probe: { exit: 0, stderr: "", apply: smallApply }, main });
	assert.equal(verdict.status, "ok");
	assert.equal(verdict.detail, "internal/small-latest (Qwen/Qwen3.6-35B-A3B), profile qwen3.6-35b-a3b, tools read,ls");
	assert.equal(verdict.otherModel, true);
	assert.deepEqual(verdict.resolved, { model: "internal/small-latest", underlying: "Qwen/Qwen3.6-35B-A3B", profile: "qwen3.6-35b-a3b" });
});

test("judgeAgentProbe: no model line is a warning, and the agent runs on the model of the main session", () => {
	const verdict = judgeAgentProbe({ agent: { name: "plain" }, probe: undefined, main });
	assert.equal(verdict.status, "warn");
	assert.match(verdict.detail, /no model line: it runs on the model of the main session \(internal\/big-latest\)/);
	assert.equal(verdict.otherModel, false);
	assert.deepEqual(verdict.resolved, main);
});

test("judgeAgentProbe: a model id that pi does not know fails", () => {
	const custom = judgeAgentProbe({
		agent: { name: "scout", model: "internal/nope-latest" },
		probe: { exit: 0, stderr: 'Warning: Model "nope-latest" not found for provider "internal". Using custom model id.\n', apply: { ...smallApply, model: "internal/nope-latest", underlying: "nope-latest", profile: "_default" } },
		main,
	});
	assert.equal(custom.status, "FAIL");
	assert.match(custom.detail, /pi does not know the model "internal\/nope-latest"/);
	assert.match(custom.detail, /pi --list-models/);
	const ambiguous = judgeAgentProbe({ agent: { name: "worker", model: "claude-sonnet-4-5" }, probe: { exit: 1, stderr: 'Error: Model "claude-sonnet-4-5" is ambiguous across providers: a, b.\nmore\n', apply: undefined }, main });
	assert.equal(ambiguous.status, "FAIL");
	assert.match(ambiguous.detail, /pi cannot start with the model "claude-sonnet-4-5": Error: Model "claude-sonnet-4-5" is ambiguous across providers: a, b\./);
	assert.equal(ambiguous.otherModel, false);
	const warned = judgeAgentProbe({ agent: { name: "worker", model: "x" }, probe: { exit: 1, stderr: "Warning: old setting\nError: the cause\n", apply: undefined }, main });
	assert.match(warned.detail, /pi cannot start with the model "x": Error: the cause/);
	const silent = judgeAgentProbe({ agent: { name: "worker", model: "m" }, probe: { exit: 0, stderr: "", apply: undefined }, main });
	assert.equal(silent.status, "FAIL");
	assert.match(silent.detail, /the model-harness extension wrote no log line/);
	const slow = judgeAgentProbe({ agent: { name: "worker", model: "m" }, probe: { exit: null, stderr: "", apply: undefined, timedOut: true }, main });
	assert.equal(slow.status, "FAIL");
	assert.match(slow.detail, /pi did not start in the time limit/);
});

test("judgeAgentProbe: notes for another id, the same model as the main session, and no profile", () => {
	const renamed = judgeAgentProbe({ agent: { name: "vision", model: "internal/Qwen3.6-35B-A3B" }, probe: { exit: 0, stderr: "", apply: { ...smallApply, model: "internal/vision-latest", tools: ["read", "bash", "edit", "write"] } }, main });
	assert.equal(renamed.status, "ok");
	assert.match(renamed.detail, /pi read "internal\/Qwen3\.6-35B-A3B" as internal\/vision-latest/);
	// A model line with no provider is the same id.
	const bare = judgeAgentProbe({ agent: { name: "vision", model: "small-latest" }, probe: { exit: 0, stderr: "", apply: smallApply }, main });
	assert.doesNotMatch(bare.detail, /pi read/);
	const same = judgeAgentProbe({ agent: { name: "twin", model: "internal/extra-latest" }, probe: { exit: 0, stderr: "", apply: { ...smallApply, model: "internal/extra-latest", underlying: "moonshotai/Kimi-K3.1-Pro", profile: "kimi-k3.1-pro" } }, main });
	assert.equal(same.status, "ok");
	assert.equal(same.otherModel, false);
	assert.match(same.detail, /the same model as the main session/);
	const noProfile = judgeAgentProbe({ agent: { name: "odd", model: "internal/opaque-latest" }, probe: { exit: 0, stderr: "", apply: { ...smallApply, model: "internal/opaque-latest", underlying: "Ergo", profile: "_default" } }, main });
	assert.equal(noProfile.status, "warn");
	assert.match(noProfile.detail, /no profile matches this model/);
	assert.equal(noProfile.otherModel, true);
	// No tools line: pi gives the default tools.
	const defaults = judgeAgentProbe({ agent: { name: "worker", model: "internal/small-latest" }, probe: { exit: 0, stderr: "", apply: smallApply }, main });
	assert.match(defaults.detail, /tools read,ls$/);
});

test("modelKey: the same rule as the extension uses for a model name, so two names of one model are equal", () => {
	for (const name of ["moonshotai/Kimi-K3.1-Pro", "Kimi-K3.1-Pro", "Kimi K3.1_Pro", "/srv/weights/model-a", "Qwen/Qwen3.6-35B-A3B", ""]) assert.equal(modelKey(name), normalizeModelName(name));
	assert.equal(modelKey("moonshotai/Kimi-K3.1-Pro"), modelKey("Kimi-K3.1-Pro"));
	assert.notEqual(modelKey("Qwen/Qwen3.6-35B-A3B"), modelKey("Qwen/Qwen4-35B-A3B"));
});

test("judgeAgentProbe: the endpoint name and the alias name of one model are the same model", () => {
	// The endpoint reports "moonshotai/Kimi-K3.1-Pro" for the main id. aliases.json has "Kimi-K3.1-Pro" for the id of the agent.
	const verdict = judgeAgentProbe({ agent: { name: "twin", model: "internal/extra-latest" }, probe: { exit: 0, stderr: "", apply: { ...smallApply, model: "internal/extra-latest", underlying: "Kimi-K3.1-Pro", profile: "kimi-k3.1-pro" } }, main });
	assert.equal(verdict.otherModel, false);
	assert.match(verdict.detail, /the same model as the main session/);
});

// --- judgeOtherModels ---
test("judgeOtherModels: one agent or more must run on a model that is not the model of the main session", () => {
	const ok = judgeOtherModels([{ name: "scout", status: "ok", otherModel: true }, { name: "plain", status: "warn", otherModel: false }, { name: "bad", status: "FAIL", otherModel: false }], main);
	assert.equal(ok.status, "ok");
	assert.equal(ok.detail, "1 of 2 agents that can start runs on a model that is not the model of the main session: scout");
	const none = judgeOtherModels([{ name: "plain", status: "warn", otherModel: false }, { name: "twin", status: "ok", otherModel: false }], main);
	assert.equal(none.status, "FAIL");
	assert.match(none.detail, /every agent runs on the model of the main session \(moonshotai\/Kimi-K3\.1-Pro\)/);
	const dead = judgeOtherModels([{ name: "bad", status: "FAIL", otherModel: false }], main);
	assert.equal(dead.status, "FAIL");
	assert.match(dead.detail, /no agent can start/);
});

// --- judgeRun ---
type Run = Parameters<typeof judgeSingle>[0]["run"];
type Call = Run["result"]["calls"][number];
type ChildResult = Call["results"][number];
const goodRun = (text: string, extra: Partial<Run> = {}): Run => ({ exit: 0, timedOut: false, wallMs: 3210, stderr: "", result: { calls: [], finalProblem: "", finalText: text, turns: 1, errorTurns: 0, firstError: "", toolCalls: 0 }, ...extra });

test("judgeRun: the answer of one agent process", () => {
	const ok = judgeRun({ run: goodRun("Ready."), apply: smallApply, word: "READY", timeoutMs: 600000 });
	assert.deepEqual(ok, { status: "ok", detail: "READY in 3.2 s, 1 turn" });
	assert.match(judgeRun({ run: goodRun("", { timedOut: true, exit: null }), apply: smallApply, word: "READY", timeoutMs: 600000 }).detail, /no answer in 600 s \(the time limit\)/);
	assert.match(judgeRun({ run: goodRun("", { exit: 1, stderr: "Error: boom\nx" }), apply: undefined, word: "READY", timeoutMs: 1 }).detail, /pi ended with status 1: Error: boom/);
	const refused = judgeRun({ run: { ...goodRun(""), result: { calls: [], finalProblem: "", finalText: "", turns: 1, errorTurns: 1, firstError: "404 The model does not exist", toolCalls: 0 } }, apply: smallApply, word: "READY", timeoutMs: 1 });
	assert.equal(refused.status, "FAIL");
	assert.match(refused.detail, /the model request failed: 404 The model does not exist/);
	assert.match(judgeRun({ run: goodRun("READY"), apply: undefined, word: "READY", timeoutMs: 1 }).detail, /no line of this process with the role subagent/);
	assert.match(judgeRun({ run: goodRun("READY"), apply: { ...smallApply, role: "main" }, word: "READY", timeoutMs: 1 }).detail, /no line of this process with the role subagent/);
	const wrong = judgeRun({ run: goodRun("I can help with that.\nWhat do you need?"), apply: smallApply, word: "READY", timeoutMs: 1 });
	assert.equal(wrong.status, "FAIL");
	assert.match(wrong.detail, /the answer does not have the word READY: "I can help with that\. What do you need\?"/);
	assert.match(judgeRun({ run: goodRun(""), apply: smallApply, word: "READY", timeoutMs: 1 }).detail, /the answer is empty/);
});

// --- judgeSingle ---
const singleCall = (extra: Partial<Call> = {}): Call => ({ id: "c1", mode: "single", agents: ["scout"], done: true, isError: false, durationMs: 500, text: "MH-abc123", results: [{ agent: "scout", exitCode: 0, stopReason: "stop", model: "internal/small-latest", turns: 1, problem: "" }], ...extra });
const mainRun = (calls: Call[], finalText: string, extra: Partial<Run> = {}): Run => ({ exit: 0, timedOut: false, wallMs: 12340, stderr: "", result: { calls, finalText, finalProblem: "", turns: 2, errorTurns: 0, firstError: "", toolCalls: calls.length }, ...extra });
const single = (run: Run, applies: Parameters<typeof judgeSingle>[0]["applies"] = [smallApply]) => judgeSingle({ run, agent: { name: "scout" }, token: "MH-abc123", applies, expectedModel: "internal/small-latest", timeoutMs: 600000 });

test("judgeSingle: the main model calls the agent, the agent returns the token, the main model gives it", () => {
	assert.deepEqual(single(mainRun([singleCall()], "The agent returned MH-abc123.")), { status: "ok", detail: "the main model called subagent (agent scout); internal/small-latest returned the token; 12.3 s" });
	// A second call after a call that failed is good too. The detail gives the count.
	const twice = single(mainRun([singleCall({ isError: true, text: "failed", results: [{ agent: "scout", exitCode: 1, stopReason: "stop", model: "m", turns: 0, problem: "exit 1: boom" }] }), singleCall({ id: "c2" })], "MH-abc123"));
	assert.equal(twice.status, "ok");
	assert.match(twice.detail, /2 subagent calls/);
});

test("judgeSingle: each way to fail has its own text", () => {
	assert.match(single(mainRun([], "MH-abc123")).detail, /the main model did not call the subagent tool\. Its answer: "MH-abc123"/);
	assert.match(single(mainRun([singleCall({ mode: "parallel", agents: ["scout", "scout"] })], "x")).detail, /not in single mode for the agent "scout" \(it sent: parallel scout,scout\)/);
	assert.match(single(mainRun([singleCall({ agents: ["vision"] })], "x")).detail, /not in single mode for the agent "scout" \(it sent: single vision\)/);
	assert.match(single(mainRun([singleCall({ isError: true, text: "Agent failed", results: [{ agent: "scout", exitCode: 1, stopReason: "stop", model: "m", turns: 0, problem: "exit 1: Error: no model" }] })], "x")).detail, /the subagent failed: exit 1: Error: no model/);
	// An agent name that pi's example does not know: the example gives a result that did not start.
	assert.match(single(mainRun([singleCall({ isError: true, text: "Agent failed", results: [{ agent: "scout", exitCode: null, stopReason: "", model: "", turns: 0, problem: 'Unknown agent: "scout". Available agents: none.' }] })], "x")).detail, /the subagent failed: Unknown agent: "scout"\. Available agents: none\./);
	// An error of the tool with no result list.
	assert.match(single(mainRun([singleCall({ isError: true, text: "Invalid parameters. Provide exactly one mode.", results: [] })], "x")).detail, /the subagent tool gave an error: Invalid parameters\. Provide exactly one mode\./);
	assert.match(single(mainRun([singleCall({ text: "I am ready." })], "x")).detail, /the agent did not return the token: "I am ready\."/);
	assert.match(single(mainRun([singleCall()], "MH-abc123"), [{ ...smallApply, model: "internal/big-latest" }]).detail, /no subagent process with the model internal\/small-latest \(it has: internal\/big-latest\)/);
	assert.match(single(mainRun([singleCall()], "MH-abc123"), []).detail, /no subagent process with the model internal\/small-latest \(it has: none\)/);
	assert.match(single(mainRun([singleCall()], "Done.")).detail, /the main model did not give the token of the agent in its answer: "Done\."/);
	assert.match(single(mainRun([singleCall({ done: false, text: "", results: [] })], "")).detail, /the subagent call did not end/);
	assert.match(single(mainRun([], "", { timedOut: true, exit: null })).detail, /no answer in 600 s/);
	assert.match(single(mainRun([], "", { exit: 3, stderr: "Error: x" })).detail, /pi ended with status 3: Error: x/);
	const failed = single({ ...mainRun([], ""), result: { calls: [], finalProblem: "", finalText: "", turns: 1, errorTurns: 1, firstError: "500 upstream", toolCalls: 0 } });
	assert.match(failed.detail, /a request of the main model failed: 500 upstream/);
	for (const verdict of [single(mainRun([], "x")), failed]) assert.equal(verdict.status, "FAIL");
});

// --- judgeParallel ---
const workerApply = (pid: number, timeMs: number) => ({ pid, role: "subagent", model: "internal/llm-latest", underlying: "deepseek-ai/DeepSeek-V4.1-Flash-1017", profile: "deepseek-v4.1-flash-1017", tools: ["read", "bash", "edit", "write"], timeMs });
const workerResult = (extra: Partial<ChildResult> = {}): ChildResult => ({ agent: "worker", exitCode: 0, stopReason: "stop", model: "internal/llm-latest", turns: 3, problem: "", ...extra });
const parallelCall = (n = 3, extra: Partial<Call> = {}): Call => ({ id: "p1", mode: "parallel", agents: Array.from({ length: n }, () => "worker"), done: true, isError: false, durationMs: 61000, text: `Parallel: ${n}/${n} succeeded`, results: Array.from({ length: n }, () => workerResult()), ...extra });
const tests3 = [{ name: "slug", passed: true }, { name: "clamp", passed: true }, { name: "chunk", passed: true }];
const parallel = (run: Run, applies: Parameters<typeof judgeParallel>[0]["applies"] = [workerApply(11, 1000), workerApply(12, 1300), workerApply(13, 1150)], tests: Parameters<typeof judgeParallel>[0]["tests"] = tests3) =>
	judgeParallel({ run, applies, expectedModel: "internal/llm-latest", tests, timeoutMs: 600000 });

test("a failed final reply overrides a valid token and passing worker tests, even with exit 0", () => {
	for (const type of ["message_end", "turn_end"]) {
		const run = collectRun();
		run.add(line({ type: "turn_end", message: assistant("", { stopReason: "error", errorMessage: "earlier error" }) }));
		run.add(line({ type, message: assistant("<tool_call>MH-abc123</tool_call>", { stopReason: "error", errorMessage: "HARNESS-REPAIR-FAILED: exhausted" }) }));
		const result = run.result();
		for (const verdict of [
			single({ ...goodRun(""), result: { ...result, calls: [singleCall()] } }),
			parallel({ ...goodRun(""), result: { ...result, calls: [parallelCall()] } }),
		]) {
			assert.equal(verdict.status, "FAIL");
			assert.match(verdict.detail, /HARNESS-REPAIR-FAILED: exhausted/);
		}
	}
});

test("a final abort fails delegation, and a successful retry clears only the final problem", () => {
	const run = collectRun();
	run.add(line({ type: "turn_end", message: assistant("", { stopReason: "error" }) }));
	assert.equal(parallel({ ...goodRun(""), result: { ...run.result(), calls: [parallelCall()] } }).status, "FAIL");
	run.add(line({ type: "turn_end", message: assistant("MH-abc123") }));
	const recovered = run.result();
	assert.equal(recovered.errorTurns, 1);
	assert.equal(single({ ...goodRun(""), result: { ...recovered, calls: [singleCall()] } }).status, "ok");
	assert.equal(parallel({ ...goodRun(""), result: { ...recovered, calls: [parallelCall()] } }).status, "ok");
	run.add(line({ type: "turn_end", message: assistant("MH-abc123", { stopReason: "aborted" }) }));
	assert.equal(single({ ...goodRun(""), result: { ...run.result(), calls: [singleCall()] } }).status, "FAIL");
});

test("judgeParallel: one parallel call, worker processes on the model of the worker, and the tests pass", () => {
	assert.deepEqual(parallel(mainRun([parallelCall()], "Done.", { wallMs: 92400 })), {
		status: "ok",
		detail: "1 parallel call with 3 tasks for worker; 3 worker processes on internal/llm-latest started in 0.3 s; tests 3/3; 92.4 s (subagent call 61.0 s)",
	});
});

test("judgeParallel: each way to fail has its own text", () => {
	assert.match(parallel(mainRun([], "I did the three tasks.")).detail, /the main model did not call the subagent tool: it did the work alone \(tests 3\/3\)/);
	assert.match(parallel(mainRun([singleCall({ agents: ["worker"] }), singleCall({ id: "c2", agents: ["worker"] })], "x")).detail, /the main model called subagent 2 times, but not in parallel mode with 2 or more tasks for the agent "worker" \(it sent: single worker; single worker\)/);
	assert.match(parallel(mainRun([parallelCall(1)], "x")).detail, /but not in parallel mode with 2 or more tasks for the agent "worker" \(it sent: parallel worker\)/);
	assert.match(parallel(mainRun([parallelCall(2, { agents: ["scout", "worker"] })], "x")).detail, /it sent: parallel scout,worker/);
	const oneBad = parallelCall(3, { isError: true, results: [workerResult(), workerResult({ exitCode: 1, problem: "exit 1: boom" }), workerResult()] });
	assert.match(parallel(mainRun([oneBad], "x")).detail, /1 of 3 subagents failed: exit 1: boom/);
	assert.match(parallel(mainRun([parallelCall(3, { isError: true, text: "Too many parallel tasks (9). Max is 8.", results: [] })], "x")).detail, /the subagent tool gave an error: Too many parallel tasks \(9\)\. Max is 8\./);
	assert.match(parallel(mainRun([parallelCall()], "x"), [workerApply(11, 1000)]).detail, /the harness log has 1 subagent process with the model internal\/llm-latest; 2 or more are necessary/);
	assert.match(parallel(mainRun([parallelCall()], "x"), undefined, [{ name: "slug", passed: true }, { name: "clamp", passed: false }, { name: "chunk", passed: false }]).detail, /tests 1\/3 \(failed: clamp, chunk\)/);
	assert.match(parallel(mainRun([parallelCall(3, { done: false })], "x")).detail, /the subagent call did not end/);
	assert.match(parallel(mainRun([], "", { timedOut: true, exit: null })).detail, /no answer in 600 s/);
	for (const verdict of [parallel(mainRun([], "x")), parallel(mainRun([parallelCall(1)], "x"))]) assert.equal(verdict.status, "FAIL");
});

test("judgeParallel: two apply lines of one process are one process", () => {
	const verdict = parallel(mainRun([parallelCall()], "x"), [workerApply(11, 1000), workerApply(11, 1500), workerApply(11, 1900)]);
	assert.equal(verdict.status, "FAIL");
	assert.match(verdict.detail, /the harness log has 1 subagent process with the model internal\/llm-latest; 2 or more are necessary/);
	const two = parallel(mainRun([parallelCall(2)], "x", { wallMs: 5000 }), [workerApply(11, 1000), workerApply(11, 1500), workerApply(12, 1200)]);
	assert.match(two.detail, /2 worker processes on internal\/llm-latest started in 0\.2 s/);
});

test("judgeParallel: a second parallel call is counted, and other calls before it are permitted", () => {
	const verdict = parallel(mainRun([singleCall({ agents: ["scout"] }), parallelCall(2), parallelCall(2, { id: "p2" })], "Done."), [workerApply(1, 0), workerApply(2, 100), workerApply(3, 9000), workerApply(4, 9100)]);
	assert.equal(verdict.status, "ok");
	assert.match(verdict.detail, /^2 parallel calls with 4 tasks for worker; 4 worker processes/);
});
