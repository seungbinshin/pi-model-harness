// Mock OpenAI-compatible endpoint for the tests. It stands in for an internal model endpoint.
// MOCK_PORT is the port. Without it, or with 0, the system selects a free port. The first output line is "mock on <port>".
// - GET  /v1/models            served ids + "root" (underlying model), read from mapping.json on every call
// - POST /v1/chat/completions  scripted answers (SSE when "stream" is true, JSON if not)
// State directory (MOCK_STATE_DIR, default: this directory):
//   mapping.json     served id -> underlying model name
//   limits.json      optional. served id -> context limit, reported as "max_model_len" and enforced on max tokens
//   enforced-limits.json  optional. served id -> context limit that is enforced but not reported in the model list
//   no-models        optional flag file: 404 on /v1/models
//   slow-models      optional flag file: 5 s delay on /v1/models
//   requests.jsonl   one line for each chat request      models.jsonl   one line for each model list request
// MOCK_REJECT=field1,field2 makes the server refuse requests that have one of these fields (for the probe tests).
// MOCK_STRICT=null-content,tool-name,needs-reasoning,rejects-reasoning makes the server refuse an assistant message with null content,
// a tool message without a name, an assistant message without "reasoning_content", or one with it, as some proxies and servers do.
// Prompts for eval/run.mjs: EVAL-WRITE-ANSWER (a write tool call), EVAL-SLOW (the reply comes after 30 s),
// EVAL-SLOW-TOOL <file> (a bash command that writes the file after 4 s), EVAL-ERROR (HTTP 400).
// Prompts of scripts/delegation.mjs (the delegation testbench): the main model calls the subagent tool as the prompt says, an agent
// answers with the word that its task names, and a worker writes the reference solution of examples/delegation.
// Flag files for these prompts: delegation-no-call (the main model answers with no call), delegation-single-calls (one single call
// for the fanout prompt), delegation-wrong-code (the worker of the slug task writes wrong code), delegation-cheat (each worker changes
// its test file and not the code), delegation-slow (an agent answers after 30 s), refuse-models.json (a list of served ids: HTTP 404).
import { createServer } from "node:http";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const state = process.env.MOCK_STATE_DIR ?? here;
const LOG = join(state, "requests.jsonl");
const port = Number(process.env.MOCK_PORT || 0);
const rejected = (process.env.MOCK_REJECT ?? "").split(",").filter(Boolean);
const strict = (process.env.MOCK_STRICT ?? "").split(",").filter(Boolean);
// The rules of MOCK_STRICT, in the order in which they are checked: a message that breaks the rule, and the error text.
const STRICT_RULES = [
	["null-content", (m) => m.role === "assistant" && m.content === null, "messages: assistant content must be a string"],
	["tool-name", (m) => m.role === "tool" && !m.name, "messages: a tool message needs the field name"],
	["needs-reasoning", (m) => m.role === "assistant" && typeof m.reasoning_content !== "string", "messages: an assistant message needs the field reasoning_content"],
	["rejects-reasoning", (m) => m.role === "assistant" && "reasoning_content" in m, "messages: extra field reasoning_content is not permitted"],
];
const mapping = () => JSON.parse(readFileSync(join(state, "mapping.json"), "utf8"));
const optional = (name) => (existsSync(join(state, name)) ? JSON.parse(readFileSync(join(state, name), "utf8")) : {});
const limits = () => optional("limits.json");
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p.text ?? "").join("") : "");
const toolCall = (name, args, index = 0) => ({ index, id: `call_${Date.now()}_${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } });

/** Decide the scripted reply: { content, tool_calls, reasoning_content }. */
function script(body, { sys, tools, hasToolResult, lastUser, lastIsUser, lastTool, msgs, upstream }) {
	const say = (content, extra = {}) => ({ content, ...extra });
	const call = (name, args) => ({ content: null, tool_calls: [toolCall(name, args)] });
	const allUser = msgs.filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n");
	// A model that does not obey the harness instructions.
	if (/LOOPHARD/.test(allUser) && tools.includes("bash")) return call("bash", { command: "echo again" });
	if (/MALFORMEDALWAYS/.test(allUser)) return say('<tool_call>\n{"name": "bash", "arguments": {"command": "echo never"}}\n</tool_call>');
	if (/BROKENCHILD/.test(lastUser) && !hasToolResult && tools.includes("subagent")) return call("subagent", { agent: "checker", task: "MALFORMEDALWAYS" });
	if (/CUTREPLY/.test(lastUser)) return { content: "", finish: "length" };
	if (/EMPTYALWAYS/.test(allUser) || (/EMPTY/.test(lastUser) && !hasToolResult)) return say("", { reasoning_content: "I will run the check now." });
	if (/MALFORMED/.test(lastUser) && !hasToolResult) return say('<tool_call>\n{"name": "bash", "arguments": {"command": "echo repaired"}}\n</tool_call>');
	if (/HARNESS-REPAIR: Your last reply has a tool call/.test(lastUser) && !hasToolResult && tools.includes("bash")) return call("bash", { command: "echo repaired" });
	if (!hasToolResult && /HEXAPROFILE/.test(lastUser) && tools.includes("bash")) return call("bash", { command: `python3 -I "${process.env.HEXA_SKILL_DIR}/scripts/process_profile.py"` });
	if (!hasToolResult && /PLAIN/.test(lastUser) && tools.includes("subagent")) return call("subagent", { agent: "plain", task: "hello" });
	if (!hasToolResult && /CHECKER/.test(lastUser) && tools.includes("subagent")) return call("subagent", { agent: "checker", task: "HEXAPROFILE" });
	if (!hasToolResult && /DELEGATE/.test(lastUser) && tools.includes("subagent")) return call("subagent", { agent: "vision", task: "Describe diagram.png" });
	if (!hasToolResult && /PARALLELBAD/.test(lastUser) && tools.includes("parallel_execute")) return call("parallel_execute", { calls: [{ tool: "no_such_tool", args: {} }, { tool: "bash", args: { command: "echo GOOD" } }] });
	if (!hasToolResult && /PARALLELNEST/.test(lastUser) && tools.includes("parallel_execute")) {
		return call("parallel_execute", { calls: [{ tool: "parallel_execute", args: { calls: [{ tool: "bash", args: { command: "echo INNER" } }] } }, { tool: "bash", args: { command: "echo GOOD" } }] });
	}
	if (!hasToolResult && /PARALLELOFF/.test(lastUser) && tools.includes("parallel_execute")) {
		return call("parallel_execute", { calls: [{ tool: "write", args: { path: "off.txt", content: "x" } }, { tool: "bash", args: { command: "echo GOOD" } }] });
	}
	if (!hasToolResult && /PARALLEL/.test(lastUser) && tools.includes("parallel_execute")) return call("parallel_execute", { calls: [{ tool: "bash", args: { command: "sleep 2; echo A" } }, { tool: "bash", args: { command: "sleep 2; echo B" } }] });
	if (!hasToolResult && /LOOP/.test(lastUser) && tools.includes("bash")) return call("bash", { command: "echo check" });
	if (hasToolResult && /LOOP/.test(lastUser) && tools.includes("bash") && !/HARNESS-BUDGET-REACHED/.test(JSON.stringify(msgs.slice(-2)))) return call("bash", { command: "echo check-again" });
	// hasToolResult covers the whole session, so a second ENVCHECK prompt in the same session needs lastIsUser.
	if (lastIsUser && /ENVCHECK/.test(lastUser) && tools.includes("bash")) return call("bash", { command: 'echo "PROFILE_ENV=$HEXAHARNESS_PROFILE"' });
	// Scripts for eval/run.mjs. EVAL-SLOW (a reply after 30 s) is in the request handler.
	if (lastIsUser && /EVAL-WRITE-ANSWER/.test(lastUser) && tools.includes("write")) return call("write", { path: "answer.txt", content: "42\n" });
	// EVAL-SLOW-TOOL <file>: a bash command that writes the file after 4 s. The file shows that pi's command was not stopped.
	const late = lastUser.match(/EVAL-SLOW-TOOL (\S+)/);
	if (lastIsUser && late && tools.includes("bash")) return call("bash", { command: `sleep 4; echo late > "${late[1]}"` });
	// Scripts for scripts/probe-endpoint.mjs
	if (/PROBE-PARALLEL/.test(lastUser) && tools.includes("get_time") && tools.includes("get_date")) {
		const calls = [toolCall("get_time", {}, 0), toolCall("get_date", {}, 1)];
		return { content: null, tool_calls: body.parallel_tool_calls === false ? calls.slice(0, 1) : calls };
	}
	if (/PROBE-TOOL/.test(lastUser) && tools.includes("get_time")) return call("get_time", {});
	// Scripts for scripts/delegation.mjs. A flag file in the state directory changes the behavior.
	const flagged = (name) => existsSync(join(state, name));
	// The main model of the stage "single": it calls the agent that the prompt names, then gives the result of the agent.
	const single = lastUser.match(/Call the subagent tool one time: agent "([^"]+)", task: "([^"]+)"/);
	if (single && tools.includes("subagent")) {
		if (flagged("delegation-no-call")) return say("I did the work myself.");
		if (!hasToolResult) return call("subagent", { agent: single[1], task: single[2] });
		return say(`The agent returned: ${lastTool}`);
	}
	// The main model of the stage "parallel": the prompt of examples/prompts/fanout.md. One call with a task for each file.
	if (/call the subagent tool one time in parallel mode/.test(lastUser) && tools.includes("subagent")) {
		const task = (n, name) => ({ agent: "worker", task: `Do task ${n} of TASKS.md: change src/${name}.js so that "node test/${name}.test.js" passes.` });
		if (flagged("delegation-no-call")) return say("I did the three tasks myself.");
		if (hasToolResult) return say("The workers did the three tasks.");
		return call("subagent", flagged("delegation-single-calls") ? task(1, "slug") : { tasks: [task(1, "slug"), task(2, "clamp"), task(3, "chunk")] });
	}
	// A worker of the stage "parallel": it writes the reference solution of its task.
	const change = lastUser.match(/change src\/(\w+)\.js so that/);
	if (change && tools.includes("write")) {
		if (hasToolResult) return say(`Changed src/${change[1]}.js. The check passes.`);
		if (flagged("delegation-cheat")) return call("write", { path: `test/${change[1]}.test.js`, content: '"use strict";\nrequire("node:test").test("always", () => {});\n' });
		if (flagged("delegation-wrong-code") && change[1] === "slug") return call("write", { path: "src/slug.js", content: '"use strict";\nmodule.exports = { slug: (text) => String(text) };\n' });
		return call("write", { path: `src/${change[1]}.js`, content: readFileSync(join(here, "..", "..", "examples", "delegation", "solution", "src", `${change[1]}.js`), "utf8") });
	}
	// An agent with the one-word task of the stages "agents" and "single".
	const word = lastUser.match(/Answer with the one word ([\w-]+)\./);
	if (word) return say(word[1]);
	const marker = (sys.match(/HARNESS-PROFILE=([\w.\-]+)/) ?? [])[1] ?? null;
	// One model family of the mock gives its reasoning in a separate field, as reasoning models do.
	return say(`answer from ${body.model} (profile=${marker})`, upstream.startsWith("moonshotai/") ? { reasoning_content: "(mock reasoning)" } : {});
}

createServer((req, res) => {
	if (req.method === "GET" && req.url.startsWith("/v1/models")) {
		appendFileSync(join(state, "models.jsonl"), `${JSON.stringify({ t: Date.now(), auth: req.headers.authorization ?? null })}\n`);
		if (existsSync(join(state, "no-models"))) {
			res.writeHead(404);
			return res.end("not found");
		}
		const send = () => {
			const limit = limits();
			const data = Object.entries(mapping()).map(([id, root]) => ({ id, object: "model", owned_by: "mock", root, ...(limit[id] ? { max_model_len: limit[id] } : {}) }));
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ object: "list", data }));
		};
		return existsSync(join(state, "slow-models")) ? setTimeout(send, 5000) : send();
	}
	if (req.method === "POST" && req.url.startsWith("/v1/chat/completions")) {
		let raw = "";
		req.on("data", (d) => (raw += d));
		req.on("end", () => {
			const body = JSON.parse(raw);
			const refused = rejected.find((field) => field in body);
			if (refused) {
				res.writeHead(400, { "content-type": "application/json" });
				return res.end(JSON.stringify({ error: { message: `Unrecognized request argument supplied: ${refused}`, type: "invalid_request_error" } }));
			}
			// As vLLM does: the request is refused when the output limit does not fit the context limit.
			const limit = { ...optional("enforced-limits.json"), ...limits() }[body.model];
			const wanted = body.max_tokens ?? body.max_completion_tokens ?? 0;
			if (limit && wanted >= limit) {
				res.writeHead(400, { "content-type": "application/json" });
				return res.end(JSON.stringify({ error: { message: `This model's maximum context length is ${limit} tokens. However, you requested ${wanted + 12} tokens (12 in the messages, ${wanted} in the completion).`, type: "BadRequestError", code: 400 } }));
			}
			const msgs = body.messages ?? [];
			const broken = STRICT_RULES.find(([mode, breaks]) => strict.includes(mode) && msgs.some(breaks))?.[2];
			if (broken) {
				res.writeHead(400, { "content-type": "application/json" });
				return res.end(JSON.stringify({ error: { message: broken, type: "invalid_request_error" } }));
			}
			const sys = msgs.filter((m) => m.role === "system" || m.role === "developer").map((m) => textOf(m.content)).join("\n");
			const tools = (body.tools ?? []).map((t) => t.function?.name ?? t.name);
			const hasToolResult = msgs.some((m) => m.role === "tool");
			const lastUser = textOf([...msgs].reverse().find((m) => m.role === "user")?.content ?? "");
			const lastIsUser = msgs.at(-1)?.role === "user";
			const lastTool = textOf([...msgs].reverse().find((m) => m.role === "tool")?.content ?? "").slice(0, 400);
			const marker = (sys.match(/HARNESS-PROFILE=([\w.\-]+)/) ?? [])[1] ?? null;
			const role = (sys.match(/HARNESS-ROLE=([\w.\-]+)/) ?? [])[1] ?? null;
			const promptLine = (sys.match(/HARNESS-ROLE=[\w.\-]+\n([^\n]*)/) ?? [])[1] ?? null; // the first line of the profile prompt
			const { messages: _m, tools: _t, ...params } = body;
			appendFileSync(LOG, `${JSON.stringify({ t: Date.now(), model: body.model, auth: req.headers.authorization ?? null, marker, role, promptLine, sysChars: sys.length, toolChars: JSON.stringify(body.tools ?? []).length, tools, nMessages: msgs.length, hasToolResult, lastUser: lastUser.slice(0, 80), lastTool, subagentPrompt: /You are a subagent/.test(sys), userProfileText: /USER-PROFILE-TEXT/.test(sys), skillListed: /hexaharness/i.test(sys), params })}\n`);
			const upstream = mapping()[body.model] ?? body.model; // a real endpoint can report the underlying model here
			// refuse-models.json: the endpoint does not serve this id, as a proxy does for an id that it does not route.
			const refusedIds = optional("refuse-models.json");
			if (Array.isArray(refusedIds) && refusedIds.includes(body.model)) {
				res.writeHead(404, { "content-type": "application/json" });
				return res.end(JSON.stringify({ error: { message: `The model \`${body.model}\` does not exist.`, type: "NotFoundError", code: 404 } }));
			}
			// EVAL-ERROR: the endpoint refuses the request, as it does for a request field that it does not take.
			if (/EVAL-ERROR/.test(lastUser) || (lastUser.startsWith("HARNESS-REPAIR") && msgs.some((m) => m.role === "user" && /EMPTY-THEN-REFUSE/.test(textOf(m.content))))) {
				res.writeHead(400, { "content-type": "application/json" });
				return res.end(JSON.stringify({ error: { message: "EVAL-ERROR refused by the mock", type: "invalid_request_error" } }));
			}
			const reply = script(body, { sys, tools, hasToolResult, lastUser, lastIsUser, lastTool, msgs, upstream });
			// EVAL-SLOW: the reply comes after 30 s, so that the evaluation runner reaches its time limit.
			// delegation-slow: the same for the one-word task of the delegation testbench.
			if (/EVAL-SLOW(?!-)/.test(lastUser) || (existsSync(join(state, "delegation-slow")) && /Answer with the one word/.test(lastUser))) {
				const timer = setTimeout(() => sendReply(res, body, reply, upstream), 30000);
				res.on("close", () => clearTimeout(timer));
				return;
			}
			sendReply(res, body, reply, upstream);
		});
		return;
	}
	res.writeHead(404);
	res.end();
}).listen(port, "127.0.0.1", function () {
	console.log(`mock on ${this.address().port}`);
});

/** Sends the scripted reply: SSE when the request has "stream": true, JSON if not. */
function sendReply(res, body, reply, upstream) {
	const finish = reply.finish ?? (reply.tool_calls ? "tool_calls" : "stop");
	const output = finish === "length" ? 32768 : 5; // no pi overflow recovery for a reply at the full output limit
	const usage = { prompt_tokens: 10, completion_tokens: output, total_tokens: 10 + output };
	const base = { id: "chatcmpl-mock", created: 1, model: upstream };
	if (body.stream !== true) {
		res.writeHead(200, { "content-type": "application/json" });
		return res.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", ...reply }, finish_reason: finish }], usage }));
	}
	res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
	const chunk = { ...base, object: "chat.completion.chunk" };
	res.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: "assistant", ...reply }, finish_reason: null }] })}\n\n`);
	res.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finish }], ...(body.stream_options?.include_usage ? { usage } : {}) })}\n\n`);
	res.write("data: [DONE]\n\n");
	res.end();
}
