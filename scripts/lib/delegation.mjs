// The pure parts of the delegation testbench (scripts/delegation.mjs): agent definitions, the records of a pi run,
// the model-harness log, and the verdict of each check. No function here starts a process or reads a file.

/**
 * The line of stderr that names the error: the first line that starts with "Error", or the last line that has text.
 * pi can print warnings before the error.
 * @param {string | undefined} stderr
 * @returns {string}
 */
export function errorLine(stderr) {
	const lines = String(stderr ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
	return lines.find((line) => /^error\b/i.test(line)) ?? lines.at(-1) ?? "";
}
/** One line, with the white space made single, and 160 characters at most. */
const brief = (text, max = 160) => {
	const line = String(text ?? "").replace(/\s+/g, " ").trim();
	return line.length > max ? `${line.slice(0, max - 3)}...` : line;
};
const seconds = (ms) => (ms / 1000).toFixed(1);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const hasWord = (text, word) => String(text ?? "").toLowerCase().includes(String(word).toLowerCase());

/**
 * A model name in the form that the extension compares: lower case, no path before the name, "-" for spaces and "_".
 * The rule is normalizeModelName of extensions/model-harness/profile.ts. An endpoint can report "vendor/Name" for one id,
 * and aliases.json can have "Name" for another id of the same model: the keys of the two are equal.
 * @param {string} name
 * @returns {string}
 */
export const modelKey = (name) => String(name).toLowerCase().replace(/^.*\//, "").replace(/[\s_]+/g, "-");

// --- Agent definitions ---

/** The front matter lines and the text after them. undefined when the text has no front matter; body undefined when it has no end line. */
function splitFrontMatter(text) {
	const clean = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	if (!clean.startsWith("---\n")) return undefined;
	const lines = clean.split("\n");
	const end = lines.indexOf("---", 1);
	if (end < 0) return { lines: lines.slice(1), body: undefined };
	return { lines: lines.slice(1, end), body: lines.slice(end + 1).join("\n") };
}

/** A YAML scalar of the kinds that agent definitions use: quotes are removed, and a comment after an unquoted value is removed. */
function scalar(raw) {
	const value = raw.trim();
	const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value);
	return quoted ? quoted[1] : value.replace(/\s+#.*$/, "").trim();
}

/**
 * One agent definition from the text of a file: front matter with name, description, tools and model, then the system prompt.
 * This reader knows the plain forms of YAML only. The testbench uses it when it cannot use the reader of the pi package.
 * pi does not use a file with no name or no description: { problem } gives the reason.
 * tools: "a, b", "[a, b]" or a list on lines. A definition with no tools line gets the default tools of pi.
 * @param {string} text
 * @returns {{ name: string, description: string, tools?: string[], model?: string, prompt: string } | { problem: string }}
 */
export function parseAgent(text) {
	const parts = splitFrontMatter(text);
	if (!parts) return { problem: "no front matter" };
	if (parts.body === undefined) return { problem: "the front matter has no end line" };
	/** @type {Record<string, string | string[]>} */
	const fields = {};
	let listKey;
	for (const line of parts.lines) {
		const item = /^\s+-\s+(.*)$/.exec(line);
		if (item && listKey) {
			/** @type {string[]} */ (fields[listKey]).push(scalar(item[1]));
			continue;
		}
		const pair = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
		if (!pair) continue;
		const value = pair[2].trim();
		if (value === "") {
			fields[pair[1]] = [];
			listKey = pair[1];
			continue;
		}
		listKey = undefined;
		const inline = /^\[(.*)\]$/.exec(value.replace(/\s+#.*$/, "").trim());
		fields[pair[1]] = inline ? inline[1].split(",").map(scalar) : scalar(value);
	}
	return agentOf(fields, parts.body);
}

/**
 * An agent definition from a front matter that was read already, by the rules of pi's subagent example (agents.ts of pi 1.8.0):
 * name and description must be text; tools is "a, b" or a list; model is text. Other values are ignored.
 * @param {Record<string, unknown> | undefined} frontmatter
 * @param {string} body the text after the front matter: the system prompt of the agent
 * @returns {{ name: string, description: string, tools?: string[], model?: string, prompt: string } | { problem: string }}
 */
export function agentOf(frontmatter, body) {
	const fields = frontmatter && typeof frontmatter === "object" ? frontmatter : {};
	if (Object.keys(fields).length === 0) return { problem: "no front matter" };
	if (typeof fields.name !== "string" || !fields.name) return { problem: "no name" };
	if (typeof fields.description !== "string" || !fields.description) return { problem: "no description" };
	const rawTools = Array.isArray(fields.tools) ? fields.tools : typeof fields.tools === "string" ? fields.tools.split(",") : [];
	const tools = rawTools.filter((t) => typeof t === "string").map((t) => t.trim()).filter(Boolean);
	return {
		name: fields.name,
		description: fields.description,
		...(tools.length > 0 ? { tools } : {}),
		...(typeof fields.model === "string" && fields.model ? { model: fields.model } : {}),
		prompt: body,
	};
}

/**
 * The options of a start with no model request, as the child process of this agent starts.
 * @param {{ name?: string, model?: string, tools?: string[] }} agent
 * @returns {string[]}
 */
export function probeArgs(agent) {
	return [...(agent.model ? ["--model", agent.model] : []), ...(agent.tools?.length ? ["--tools", agent.tools.join(",")] : [])];
}

/**
 * The arguments of the child process, as pi's subagent example (pi 1.8.0) gives them.
 * An agent with no model line runs on the model of the main session. (The example gives such an agent the thinking level
 * of the main session too. The testbench does not: the level does not change what it checks.)
 * @param {{ name?: string, model?: string, tools?: string[] }} agent
 * @param {{ task: string, promptFile?: string, mainModel?: string }} options promptFile: a file with the system prompt of the agent
 * @returns {string[]}
 */
export function childArgs(agent, { task, promptFile, mainModel }) {
	const model = agent.model ?? mainModel;
	return [
		"--mode", "json", "-p", "--no-session",
		...(model ? ["--model", model] : []),
		...(agent.tools?.length ? ["--tools", agent.tools.join(",")] : []),
		...(promptFile ? ["--append-system-prompt", promptFile] : []),
		`Task: ${task}`,
	];
}

const TEMPLATE_ARGUMENT = /\$\{(\d+|ARGUMENTS|@):-([^}]*)\}|\$\{@:(\d+)(?::(\d+))?\}|\$(ARGUMENTS|@|\d+)/g;

/**
 * The prompt that pi makes from a prompt template for the command "/<name> <goal>": the front matter is removed, and the
 * words of the goal fill the arguments by the rules of pi 1.8.0 ($@, $ARGUMENTS, $1, ${@:-default}, ${1:-default}, ${@:N}, ${@:N:L}).
 * A template with no argument gets the goal at its end: pi does not send the goal for such a template, and the testbench must.
 * @param {string} template the text of a prompt template, for example examples/prompts/fanout.md
 * @param {string} goal a text with no quote characters
 * @returns {string}
 */
export function fanoutPrompt(template, goal) {
	const parts = splitFrontMatter(template);
	const body = parts?.body ?? String(template).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const args = goal.trim().split(/\s+/).filter(Boolean);
	const all = args.join(" ");
	let filled = false;
	const prompt = body.replace(TEMPLATE_ARGUMENT, (_match, defaultTarget, defaultValue, sliceStart, sliceLength, simple) => {
		filled = true;
		if (defaultTarget) return (defaultTarget === "@" || defaultTarget === "ARGUMENTS" ? all : args[Number(defaultTarget) - 1]) || defaultValue;
		if (sliceStart) {
			const start = Math.max(Number(sliceStart) - 1, 0);
			return (sliceLength ? args.slice(start, start + Number(sliceLength)) : args.slice(start)).join(" ");
		}
		return simple === "ARGUMENTS" || simple === "@" ? all : (args[Number(simple) - 1] ?? "");
	});
	return filled ? prompt : `${body.trimEnd()}\n\n${goal}\n`;
}

// --- The model-harness log ---

/**
 * The "apply" lines of the model-harness log (one for each profile that a process applied) and the problems of the "startup" lines.
 * @param {string} text
 * @returns {{ applies: { pid: number, role: string, model: string, underlying: string, profile: string, tools: string[], timeMs: number }[], problems: string[] }}
 */
export function readLog(text) {
	const applies = [];
	const problems = [];
	for (const line of String(text).split(/\r?\n/)) {
		let record;
		try {
			record = JSON.parse(line);
		} catch {
			continue;
		}
		if (!record || typeof record !== "object") continue;
		if (record.event === "startup" && Array.isArray(record.problems)) problems.push(...record.problems.map(String));
		if (record.event !== "apply") continue;
		applies.push({
			pid: record.pid,
			role: String(record.role ?? ""),
			model: String(record.model ?? ""),
			underlying: String(record.underlying ?? ""),
			profile: String(record.profile ?? ""),
			tools: Array.isArray(record.tools) ? record.tools.map(String) : [],
			timeMs: Date.parse(record.time),
		});
	}
	return { applies, problems };
}

/**
 * The "apply" line of one pi process: the last line with its process id.
 * When pi was started through a wrapper program, the id of the wrapper is not the id in the log. Then one line is not ambiguous.
 * @template {{ pid: number }} A
 * @param {A[]} applies the lines that were written while the process ran
 * @param {number | undefined} pid the id of the process that the testbench started
 * @returns {A | undefined}
 */
export function applyOf(applies, pid) {
	return applies.findLast((a) => a.pid === pid) ?? (applies.length === 1 ? applies[0] : undefined);
}

// --- The records of "pi --mode json" ---

/** The mode of a subagent call and the agent names in it, by the rule of pi's example: one mode and no more. */
function callShape(args) {
	if (!args || typeof args !== "object") return { mode: "invalid", agents: [] };
	const list = (value) => (Array.isArray(value) && value.length > 0 ? value : undefined);
	const tasks = list(args.tasks);
	const chain = list(args.chain);
	const single = Boolean(args.agent && args.task);
	if ([tasks, chain, single || undefined].filter(Boolean).length !== 1) return { mode: "invalid", agents: [] };
	if (tasks) return { mode: "parallel", agents: tasks.map((t) => String(t?.agent ?? "")) };
	if (chain) return { mode: "chain", agents: chain.map((t) => String(t?.agent ?? "")) };
	return { mode: "single", agents: [String(args.agent)] };
}

/**
 * Why one subagent of a subagent call is not good. "" when it is good.
 * pi's example gives each result a status. A result that did not start (an agent name that the example does not know) has the
 * status "failed", no exit status, and a message.
 */
function childProblem(result) {
	if (typeof result.exitCode === "number" && result.exitCode !== 0) return `exit ${result.exitCode}${errorLine(result.stderr) ? `: ${brief(errorLine(result.stderr))}` : ""}`;
	if (result.stopReason === "error") return `the model request failed: ${brief(result.errorMessage ?? "no error message")}`;
	if (result.stopReason === "aborted" || result.status === "aborted") return "the run was stopped";
	if (result.status === "failed") return brief(result.errorMessage ?? "") || "the subagent did not start";
	return "";
}

const textOf = (content) => (typeof content === "string" ? content : Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => part.text ?? "").join("") : "");

/**
 * Collects what the testbench needs from the JSON lines of one pi run. add(line) takes one line; a line that is not JSON is skipped.
 * calls: the calls of the tool "subagent", in order. mode: single, parallel, chain or invalid. agents: the agent names in the call.
 *   results: one entry for each child process; problem is "" for a good child.
 * finalText and finalProblem: the last assistant message's text and failure, cleared by a successful retry.
 * turns: "turn_end" lines. errorTurns: turns whose model request failed.
 * toolCalls: tool calls of every tool that ended.
 */
export function collectRun() {
	/** @type {{ id: string, mode: string, agents: string[], done: boolean, isError: boolean, durationMs: number, text: string, results: { agent: string, exitCode: number | null, stopReason: string, model: string, turns: number, problem: string }[] }[]} */
	const calls = [];
	let finalText = "";
	let finalProblem = "";
	let turns = 0;
	let errorTurns = 0;
	let firstError = "";
	let toolCalls = 0;
	return {
		add(line) {
			let event;
			try {
				event = JSON.parse(line);
			} catch {
				return;
			}
			if (!event || typeof event !== "object") return;
			// pi's JSON mode can exit 0 after a failed final reply, even when that reply contains the requested token.
			if ((event.type === "message_end" || event.type === "turn_end") && event.message?.role === "assistant") {
				const { content, stopReason, errorMessage } = event.message;
				finalText = textOf(content);
				finalProblem = "";
				if (stopReason === "error") finalProblem = `a request of the main model failed: ${brief(errorMessage ?? "no error message", 200)}`;
				else if (stopReason === "aborted") finalProblem = "the main model was stopped";
			}
			if (event.type === "tool_execution_start" && event.toolName === "subagent") {
				calls.push({ id: String(event.toolCallId ?? ""), ...callShape(event.args), done: false, isError: false, durationMs: 0, text: "", results: [] });
			} else if (event.type === "tool_execution_end") {
				toolCalls++;
				const call = event.toolName === "subagent" ? calls.find((c) => c.id === String(event.toolCallId ?? "") && !c.done) : undefined;
				if (!call) return;
				call.done = true;
				call.isError = event.isError === true;
				call.durationMs = typeof event.durationMs === "number" ? event.durationMs : 0;
				call.text = textOf(event.result?.content);
				const results = Array.isArray(event.result?.details?.results) ? event.result.details.results : [];
				call.results = results.map((r) => ({
					agent: String(r?.agent ?? ""),
					exitCode: typeof r?.exitCode === "number" ? r.exitCode : null,
					stopReason: String(r?.stopReason ?? ""),
					model: String(r?.model ?? ""),
					turns: typeof r?.usage?.turns === "number" ? r.usage.turns : 0,
					problem: childProblem(r ?? {}),
				}));
			} else if (event.type === "turn_end") {
				turns++;
				if (event.message?.stopReason === "error") {
					errorTurns++;
					if (errorTurns === 1) firstError = brief(event.message.errorMessage ?? "no error message", 200);
				}
			}
		},
		result: () => ({ calls, finalText, finalProblem, turns, errorTurns, firstError, toolCalls }),
	};
}

// --- Verdicts ---

/**
 * The copy of pi's subagent example in the agent directory, against the example of the installed pi package.
 * @param {Record<string, string | undefined>} installed the text of index.ts and agents.ts in <agent dir>/extensions/subagent
 * @param {Record<string, string | undefined> | undefined} example the same files of the installed pi package
 * @param {string | undefined} version the version of the installed pi package
 * @returns {string}
 */
export function describeExtensionFiles(installed, example, version) {
	const names = ["index.ts", "agents.ts"];
	if (names.every((name) => installed[name] === undefined)) return "the files are not in extensions/subagent of the agent directory: the tool comes from another place";
	if (!example || names.some((name) => example[name] === undefined)) return "the files were not compared: the example of the installed pi was not found";
	const same = (a, b) => a !== undefined && b !== undefined && a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");
	const differ = names.filter((name) => !same(installed[name], example[name]));
	if (differ.length === 0) return `the files are the same as the example of pi ${version}`;
	return `${differ.join(" and ")} ${differ.length === 1 ? "is" : "are"} not the same as the example of pi ${version} (copy the example again after a pi update, if the change is not yours)`;
}

const LIST_MODELS = 'Write a model id of "pi --list-models" in the model line.';

/**
 * The verdict of one agent definition, from a start of pi with no model request.
 * @param {{ agent: { name: string, model?: string, tools?: string[] }, probe?: { exit: number | null, stderr: string, apply?: { model: string, underlying: string, profile: string, tools: string[] }, timedOut?: boolean }, main: { model: string, underlying: string, profile: string } }} facts
 *   probe: undefined for an agent with no model line (it has no start of its own).
 * @returns {{ status: "ok" | "warn" | "FAIL", detail: string, otherModel: boolean, resolved?: { model: string, underlying: string, profile: string } }}
 *   otherModel: the agent runs on a model that is not the model of the main session. resolved: the model that pi uses for the agent.
 */
export function judgeAgentProbe({ agent, probe, main }) {
	if (!agent.model || !probe) {
		return { status: "warn", detail: `no model line: it runs on the model of the main session (${main.model})`, otherModel: false, resolved: { model: main.model, underlying: main.underlying, profile: main.profile } };
	}
	const fail = (detail) => ({ status: /** @type {"FAIL"} */ ("FAIL"), detail, otherModel: false });
	if (probe.timedOut) return fail("pi did not start in the time limit");
	if (probe.exit !== 0) return fail(`pi cannot start with the model "${agent.model}": ${brief(errorLine(probe.stderr)) || `exit ${probe.exit}`} ${LIST_MODELS}`);
	// The warning of pi 1.8.0 for an id that the provider does not list: Warning: Model "x" not found for provider "y". Using custom model id.
	if (/not found for provider/i.test(probe.stderr)) return fail(`pi does not know the model "${agent.model}": it sends this text to the endpoint as a model id. ${LIST_MODELS}`);
	const apply = probe.apply;
	if (!apply) return fail("the model-harness extension wrote no log line for this process. Make sure that the package is installed in this pi agent directory.");
	const notes = [];
	if (apply.model !== agent.model && !apply.model.endsWith(`/${agent.model}`)) notes.push(`pi read "${agent.model}" as ${apply.model}`);
	const otherModel = modelKey(apply.underlying) !== modelKey(main.underlying);
	if (!otherModel) notes.push("the same model as the main session");
	const noProfile = apply.profile === "_default";
	if (noProfile) notes.push("no profile matches this model");
	const detail = `${apply.model} (${apply.underlying}), profile ${apply.profile}, tools ${apply.tools.length > 0 ? apply.tools.join(",") : "none"}`;
	return {
		status: noProfile ? "warn" : "ok",
		detail: [detail, ...notes].join("; "),
		otherModel,
		resolved: { model: apply.model, underlying: apply.underlying, profile: apply.profile },
	};
}

/**
 * Delegation moves work to another model only when one agent or more runs on a model that is not the model of the main session.
 * @param {{ name: string, status: string, otherModel: boolean }[]} agents the verdicts of judgeAgentProbe
 * @param {{ underlying: string }} main
 * @returns {{ status: "ok" | "FAIL", detail: string }}
 */
export function judgeOtherModels(agents, main) {
	const usable = agents.filter((agent) => agent.status !== "FAIL");
	if (usable.length === 0) return { status: "FAIL", detail: "no agent can start" };
	const others = usable.filter((agent) => agent.otherModel);
	if (others.length === 0) return { status: "FAIL", detail: `every agent runs on the model of the main session (${main.underlying}). The work stays on one model. Give an agent a model line with another model.` };
	return {
		status: "ok",
		detail: `${others.length} of ${many(usable.length, "agent")} that can start ${others.length === 1 ? "runs" : "run"} on a model that is not the model of the main session: ${others.map((agent) => agent.name).join(", ")}`,
	};
}

/** A problem of the pi process itself. "" when the process ran to its end. */
function processProblem(run, timeoutMs) {
	if (run.timedOut) return `no answer in ${Math.round(timeoutMs / 1000)} s (the time limit)`;
	if (run.exit !== 0) return `pi ended with status ${run.exit}${errorLine(run.stderr) ? `: ${brief(errorLine(run.stderr))}` : ""}`;
	return "";
}

/**
 * The verdict of one agent process that got the task "Answer with the one word <word>".
 * @param {{ run: { exit: number | null, timedOut: boolean, wallMs: number, stderr: string, result: ReturnType<ReturnType<typeof collectRun>["result"]> }, apply?: { role: string }, word: string, timeoutMs: number }} facts
 *   apply: the "apply" line that the process wrote to the model-harness log.
 * @returns {{ status: "ok" | "FAIL", detail: string }}
 */
export function judgeRun({ run, apply, word, timeoutMs }) {
	const fail = (detail) => ({ status: /** @type {"FAIL"} */ ("FAIL"), detail });
	const stopped = processProblem(run, timeoutMs);
	if (stopped) return fail(stopped);
	if (run.result.errorTurns > 0) return fail(`the model request failed: ${run.result.firstError}`);
	if (apply?.role !== "subagent") return fail("the harness log has no line of this process with the role subagent");
	if (run.result.finalText.trim() === "") return fail("the answer is empty");
	if (!hasWord(run.result.finalText, word)) return fail(`the answer does not have the word ${word}: "${brief(run.result.finalText, 80)}"`);
	return { status: "ok", detail: `${word} in ${seconds(run.wallMs)} s, ${many(run.result.turns, "turn")}` };
}

const sentOf = (calls) => calls.map((call) => `${call.mode} ${call.agents.join(",")}`.trim()).join("; ");
const subagentModels = (applies) => [...new Set(applies.filter((a) => a.role === "subagent").map((a) => a.model))];
/** Why a subagent call that ended is not good. "" when it is good. */
function callProblem(call) {
	if (!call.done) return "the subagent call did not end";
	const bad = call.results.filter((r) => r.problem);
	if (bad.length > 0) return call.results.length === 1 ? `the subagent failed: ${bad[0].problem}` : `${bad.length} of ${many(call.results.length, "subagent")} failed: ${bad[0].problem}`;
	if (call.isError || call.results.length === 0) return `the subagent tool gave an error: ${brief(call.text) || "no text"}`;
	return "";
}

/**
 * The verdict of the stage "single": the main model calls one agent, the agent returns a token, the main model gives the token.
 * @param {{ run: { exit: number | null, timedOut: boolean, wallMs: number, stderr: string, result: ReturnType<ReturnType<typeof collectRun>["result"]> }, agent: { name: string }, token: string, applies: { role: string, model: string }[], expectedModel: string, timeoutMs: number }} facts
 *   applies: the "apply" lines of this stage. expectedModel: the model that pi uses for the agent.
 * @returns {{ status: "ok" | "FAIL", detail: string }}
 */
export function judgeSingle({ run, agent, token, applies, expectedModel, timeoutMs }) {
	const fail = (detail) => ({ status: /** @type {"FAIL"} */ ("FAIL"), detail });
	const stopped = processProblem(run, timeoutMs);
	if (stopped) return fail(stopped);
	if (run.result.finalProblem) return fail(run.result.finalProblem);
	const { calls, finalText, errorTurns, firstError } = run.result;
	const requestFailed = `a request of the main model failed: ${firstError}`;
	if (calls.length === 0) return fail(errorTurns > 0 ? requestFailed : `the main model did not call the subagent tool. Its answer: "${brief(finalText)}"`);
	const matching = calls.filter((call) => call.mode === "single" && call.agents[0] === agent.name);
	if (matching.length === 0) return fail(`the main model called subagent, but not in single mode for the agent "${agent.name}" (it sent: ${sentOf(calls)})`);
	const good = matching.find((call) => callProblem(call) === "" && hasWord(call.text, token));
	if (!good) {
		const last = /** @type {(typeof matching)[number]} */ (matching.at(-1));
		return fail(callProblem(last) || `the agent did not return the token: "${brief(last.text)}"`);
	}
	if (!applies.some((a) => a.role === "subagent" && a.model === expectedModel)) {
		return fail(`the harness log has no subagent process with the model ${expectedModel} (it has: ${subagentModels(applies).join(", ") || "none"})`);
	}
	if (!hasWord(finalText, token)) return fail(errorTurns > 0 ? requestFailed : `the main model did not give the token of the agent in its answer: "${brief(finalText)}"`);
	return { status: "ok", detail: `the main model called subagent (agent ${agent.name}); ${expectedModel} returned the token; ${seconds(run.wallMs)} s${calls.length > 1 ? ` (${calls.length} subagent calls)` : ""}` };
}

/**
 * The verdict of the stage "parallel": the main model gives 2 or more tasks to worker agents in one call, the workers run on their
 * model, and the tests of the demo project pass.
 * @param {{ run: { exit: number | null, timedOut: boolean, wallMs: number, stderr: string, result: ReturnType<ReturnType<typeof collectRun>["result"]> }, applies: { pid: number, role: string, model: string, timeMs: number }[], expectedModel: string, tests: { name: string, passed: boolean }[], timeoutMs: number, worker?: string }} facts
 * @returns {{ status: "ok" | "FAIL", detail: string }}
 */
export function judgeParallel({ run, applies, expectedModel, tests, timeoutMs, worker = "worker" }) {
	const fail = (detail) => ({ status: /** @type {"FAIL"} */ ("FAIL"), detail });
	const stopped = processProblem(run, timeoutMs);
	if (stopped) return fail(stopped);
	if (run.result.finalProblem) return fail(run.result.finalProblem);
	const { calls, errorTurns, firstError } = run.result;
	const passed = tests.filter((t) => t.passed).length;
	const testsText = `tests ${passed}/${tests.length}`;
	if (calls.length === 0) return fail(errorTurns > 0 ? `a request of the main model failed: ${firstError}` : `the main model did not call the subagent tool: it did the work alone (${testsText})`);
	const workerTasks = (call) => call.agents.filter((name) => name === worker).length;
	const parallelCalls = calls.filter((call) => call.mode === "parallel" && workerTasks(call) >= 2);
	if (parallelCalls.length === 0) {
		return fail(`the main model called subagent ${many(calls.length, "time")}, but not in parallel mode with 2 or more tasks for the agent "${worker}" (it sent: ${sentOf(calls)})`);
	}
	const good = parallelCalls.filter((call) => callProblem(call) === "");
	if (good.length === 0) return fail(callProblem(/** @type {(typeof parallelCalls)[number]} */ (parallelCalls.at(-1))));
	// A process can write more than one "apply" line. The first line of each process counts.
	const workers = applies.filter((a, i) => a.role === "subagent" && a.model === expectedModel && applies.findIndex((b) => b.pid === a.pid) === i);
	if (workers.length < 2) return fail(`the harness log has ${many(workers.length, "subagent process", "subagent processes")} with the model ${expectedModel}; 2 or more are necessary`);
	if (passed < tests.length) return fail(`${testsText} (failed: ${tests.filter((t) => !t.passed).map((t) => t.name).join(", ")})`);
	const times = workers.map((a) => a.timeMs).filter(Number.isFinite);
	const spread = good.length === 1 && times.length > 1 ? ` started in ${seconds(Math.max(...times) - Math.min(...times))} s` : "";
	const taskCount = good.reduce((sum, call) => sum + workerTasks(call), 0);
	const callMs = good.reduce((sum, call) => sum + call.durationMs, 0);
	return {
		status: "ok",
		detail: `${many(good.length, "parallel call")} with ${many(taskCount, "task")} for ${worker}; ${many(workers.length, "worker process", "worker processes")} on ${expectedModel}${spread}; ${testsText}; ${seconds(run.wallMs)} s (subagent ${good.length === 1 ? "call" : "calls"} ${seconds(callMs)} s)`,
	};
}
