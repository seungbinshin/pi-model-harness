#!/usr/bin/env node
// Delegation testbench for pi-model-harness: one line for each check of the multi-model setup.
// This package does not select a model by itself. Another model works only when the main model gives a task to an agent
// with the tool "subagent" (pi's bundled example). The testbench checks that path with the models of your endpoint.
// Each line has the result (ok, warn, FAIL or skip), the name and one detail. The exit status is 1 when a line has FAIL.
// The output does not show the API key, header values or the endpoint address.
//
// Usage: node scripts/delegation.mjs [options]        (or: npm run delegation -- [options])
//   --agent-dir <dir>   pi agent directory (default: PI_CODING_AGENT_DIR, else ~/.pi/agent)
//   --main <model>      the model of the main session, as for "pi --model" (default: the default model of pi)
//   --static            only the checks that send no model request
//   --stages <list>     the stages that send model requests: agents,single,parallel (default: all)
//   --agent <name>      the agent of the stage "single" (default: the first agent on another model)
//   --timeout-ms <n>    the time limit of one pi run in a stage (default: 600000)
//   --work-dir <dir>    the directory for the files of the run: it must be empty or not there (default: a new temporary directory)
//
// Checks with no model request (always):
//   main session    pi starts; the model, the underlying model and the profile of the main session
//   subagent tool   the main session has the tool "subagent"
//   agents          the definitions in <agent dir>/agents, read with the YAML reader of the pi package as pi's example reads them
//   agent <name>    pi can start with the model line of the agent; its model, profile and tools
//   other models    one agent or more runs on a model that is not the model of the main session
//   fanout prompt   the prompt template of the stage "parallel": <agent dir>/prompts/fanout.md, or the example of this package
// Stages with model requests:
//   agents          "run <name>": each agent answers one request as a subagent process
//   single          the main model calls one agent; the agent runs on its own model and returns a token
//   parallel        the main model gets the fanout prompt for a copy of examples/delegation/project, gives the three tasks
//                   to "worker" agents in one parallel call, and the tests of the project pass
// The files of the run stay in the work directory: the JSON records of each pi run, the log, and the project copy.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { nodeVersionOk } from "./doctor.mjs";
import { agentOf, applyOf, childArgs, collectRun, describeExtensionFiles, errorLine, fanoutPrompt, judgeAgentProbe, judgeOtherModels, judgeParallel, judgeRun, judgeSingle, parseAgent, probeArgs, readLog } from "./lib/delegation.mjs";
import { findPiPackage, piInvocation } from "./lib/pi-command.mjs";
import { probePi, running, runPi } from "./lib/pi-run.mjs";
import { stopTree } from "./lib/process-tree.mjs";
import { expandHome, hideSecrets, readSettings, secretsOf } from "./lib/settings.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const STAGES = ["agents", "single", "parallel"];
const PROBE_TIMEOUT_MS = 60000;
const READY = "READY";
const GOAL = "Do the three tasks in TASKS.md.";
const WORKER = "worker";

const usage = () => readFileSync(fileURLToPath(import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n");
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const readOptional = (path) => {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return undefined;
	}
};

/** The options of the command line. Throws an Error for an unknown option, a missing value or a value that is not permitted. */
export function parseOptions(args) {
	const options = { agentDir: undefined, main: undefined, static: false, stages: [...STAGES], agent: undefined, timeoutMs: 600000, workDir: undefined, help: false };
	const values = { "--agent-dir": "agentDir", "--main": "main", "--agent": "agent", "--work-dir": "workDir" };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--static") options.static = true;
		else if (arg === "--help" || arg === "-h") options.help = true;
		else if (arg in values || arg === "--stages" || arg === "--timeout-ms") {
			const value = args[++i];
			if (!value) throw new Error(`${arg} needs a value.`);
			if (arg === "--stages") {
				const stages = value.split(",").map((s) => s.trim()).filter(Boolean);
				const unknown = stages.filter((s) => !STAGES.includes(s));
				if (unknown.length > 0 || stages.length === 0) throw new Error(`--stages: ${unknown.length > 0 ? `unknown stage ${unknown.join(", ")}` : "no stage"}. The stages are ${STAGES.join(", ")}.`);
				options.stages = STAGES.filter((s) => stages.includes(s));
			} else if (arg === "--timeout-ms") {
				if (!/^\d+$/.test(value) || Number(value) < 1) throw new Error("--timeout-ms needs a number of milliseconds, 1 or more.");
				options.timeoutMs = Number(value);
			} else options[values[arg]] = value;
		} else throw new Error(`Unknown option: ${arg}`);
	}
	if (options.static && args.includes("--stages")) throw new Error("--static and --stages cannot be used together.");
	return options;
}

/**
 * The front matter of files, read by the reader of the installed pi package in a process of its own (lib/pi-frontmatter.mjs).
 * undefined when that reader cannot be used.
 * @param {string | undefined} piMain the main file of the pi package
 * @param {string[]} paths
 * @returns {Map<string, { frontmatter?: Record<string, unknown>, body?: string, error?: string }> | undefined} by path
 */
function readWithPi(piMain, paths) {
	if (!piMain || paths.length === 0) return undefined;
	const run = spawnSync(process.execPath, [join(root, "scripts", "lib", "pi-frontmatter.mjs"), piMain, ...paths], { encoding: "utf8", timeout: 60000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PI_OFFLINE: "1" } });
	if (run.status !== 0) return undefined;
	try {
		return new Map(JSON.parse(run.stdout).map((entry) => [entry.file, entry]));
	} catch {
		return undefined;
	}
}

/**
 * The agent definitions of a directory, as pi's subagent example reads them: each .md file of the directory.
 * @param {string} dir
 * @param {string | undefined} piMain the main file of the pi package: its reader reads the front matter
 * @returns {{ agents: { file: string, name: string, description: string, model?: string, tools?: string[], prompt: string }[], notes: string[], broken: string[] }}
 *   notes: files that pi does not use, and names that two files have.
 *   broken: files whose front matter the reader of pi refuses. pi's subagent tool fails for every agent while there is one.
 */
function readAgents(dir, piMain) {
	const agents = [];
	const notes = [];
	const broken = [];
	let files = [];
	try {
		files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
	} catch {
		// No directory: no definition.
	}
	const byPi = readWithPi(piMain, files.map((file) => join(dir, file)));
	if (!byPi && files.length > 0) notes.push("the files were read with the reader of the testbench: the YAML reader of the pi package was not found");
	for (const file of files) {
		const fromPi = byPi?.get(join(dir, file));
		if (fromPi?.error !== undefined) {
			broken.push(`${file}: ${fromPi.error.replace(/\s+/g, " ").trim().slice(0, 200)}`);
			continue;
		}
		const text = fromPi ? undefined : readOptional(join(dir, file));
		const parsed = fromPi ? agentOf(fromPi.frontmatter, fromPi.body ?? "") : text === undefined ? { problem: "the file cannot be read" } : parseAgent(text);
		if ("problem" in parsed) {
			notes.push(`not used by pi: ${file} (${parsed.problem})`);
			continue;
		}
		const earlier = agents.findIndex((a) => a.name === parsed.name);
		if (earlier >= 0) {
			notes.push(`two files have the name ${parsed.name} (${agents[earlier].file}, ${file}): pi uses one of them`);
			agents.splice(earlier, 1);
		}
		agents.push({ file, ...parsed });
	}
	return { agents, notes, broken };
}

/** Runs the checks and prints one line for each. Gives the exit status. */
async function main(args) {
	let options;
	try {
		options = parseOptions(args);
	} catch (error) {
		console.error(`${error.message}\n\n${usage()}`);
		return 2;
	}
	if (options.help) {
		console.log(usage());
		return 0;
	}
	if (!nodeVersionOk(process.versions.node)) {
		console.log(`FAIL  Node.js         ${process.versions.node}. pi 1.8.0 and this package need Node.js 22.19.0 or later.`);
		return 1;
	}
	const { decodeText } = await import("../extensions/model-harness/profile.ts");
	const { envRef } = await import("../extensions/model-harness/resolve.ts");

	const agentDir = resolvePath(expandHome(options.agentDir ?? (process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"))));
	let work;
	if (options.workDir) {
		work = resolvePath(expandHome(options.workDir));
		if (existsSync(work) && (!statSync(work).isDirectory() || readdirSync(work).length > 0)) {
			console.error(`--work-dir: ${work} is not an empty directory.\n\n${usage()}`);
			return 2;
		}
		mkdirSync(work, { recursive: true });
	} else work = mkdtempSync(join(tmpdir(), "pi-delegation-"));
	const emptyDir = join(work, "empty"); // the work directory of the runs that need no project
	mkdirSync(emptyDir);
	const logFile = join(work, "harness.log");

	// The text that the output must not show. A run of pi can print the endpoint address in an error.
	const config = readSettings(join(agentDir, "model-harness", "config.json"), decodeText);
	const secrets = typeof config.value === "object" && config.value !== null ? secretsOf(config.value, envRef) : [];
	const hide = (text) => hideSecrets(text, secrets);
	const results = [];
	const line = (status, name, detail, more = []) => {
		results.push({ status, name });
		console.log(hide(`${status.padEnd(6)}${name.padEnd(15)} ${detail}`));
		for (const item of more) console.log(hide(`${" ".repeat(22)}${item}`));
	};
	const end = (note = "") => {
		const failed = results.filter((r) => r.status === "FAIL").map((r) => r.name);
		const warned = results.filter((r) => r.status === "warn").length;
		console.log(failed.length > 0 ? `\n${count(failed.length, "check")} failed: ${failed.join(", ")}.` : `\nAll checks passed${warned > 0 ? ` (${count(warned, "warning")})` : ""}.`);
		if (note) console.log(note);
		if (failed.length > 0) console.log("What each line means, and what to do: docs/delegation.md");
		console.log(hide(`Files of this run: ${work}`));
		return failed.length > 0 ? 1 : 0;
	};

	let pi;
	const piPackage = findPiPackage();
	try {
		pi = piInvocation({ piBin: process.env.PI_BIN, piPackage });
	} catch (error) {
		line("FAIL", "main session", error.message);
		return end("The other checks did not run.");
	}
	// Every pi process of the testbench writes its harness log to one file in the work directory, not to the log of the user.
	const envFor = (role) => {
		const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", MODEL_HARNESS_LOG: logFile };
		if (role === "subagent") env.MODEL_HARNESS_DEPTH = "1";
		else delete env.MODEL_HARNESS_DEPTH;
		return env;
	};
	let logRead = 0; // characters of the log that an earlier step read
	/** The log lines that were written after the last call. */
	const newLog = () => {
		const text = readOptional(logFile) ?? "";
		const fresh = text.slice(logRead);
		logRead = text.length;
		return readLog(fresh);
	};
	const mainArgs = options.main ? ["--model", options.main] : [];

	// --- Checks with no model request ---
	const mainProbe = await probePi({ pi, args: mainArgs, cwd: emptyDir, env: envFor("main"), timeoutMs: PROBE_TIMEOUT_MS });
	const mainLog = newLog();
	const mainApply = applyOf(mainLog.applies, mainProbe.pid);
	const mainProblem = mainProbe.startError ? `pi did not start (${pi.how}): ${mainProbe.startError}`
		: mainProbe.timedOut ? `pi did not start in ${PROBE_TIMEOUT_MS / 1000} s`
		: mainProbe.exit !== 0 ? `pi ended with status ${mainProbe.exit}: ${errorLine(mainProbe.stderr) || "no message"}`
		: options.main && /not found for provider/i.test(mainProbe.stderr) ? `pi does not know the model "${options.main}". Give a model id of "pi --list-models" to --main.`
		: !mainProbe.hasModel ? "pi has no model for the main session. Give --main <provider/id>, or select a model in pi one time."
		: !mainApply ? "the model-harness extension wrote no log line. Install the package in this pi agent directory (README: the in-house procedure)."
		: "";
	if (mainProblem || !mainApply) {
		line("FAIL", "main session", mainProblem);
		return end("The other checks did not run.");
	}
	const mainModel = { model: mainApply.model, underlying: mainApply.underlying, profile: mainApply.profile };
	const noMainProfile = mainApply.profile === "_default";
	line(noMainProfile || mainLog.problems.length > 0 ? "warn" : "ok", "main session", `${mainApply.model} (${mainApply.underlying}), profile ${mainApply.profile}${noMainProfile ? "; no profile matches this model" : ""}`, mainLog.problems.map((p) => `problem at the start of pi: ${p}`));

	const extensionDir = join(agentDir, "extensions", "subagent");
	const FILES = ["index.ts", "agents.ts"];
	const installed = Object.fromEntries(FILES.map((name) => [name, readOptional(join(extensionDir, name))]));
	const example = piPackage ? Object.fromEntries(FILES.map((name) => [name, readOptional(join(piPackage.dir, "examples", "extensions", "subagent", name))])) : undefined;
	const filesText = describeExtensionFiles(installed, example, piPackage?.version);
	const hasTool = mainApply.tools.includes("subagent");
	if (hasTool) line("ok", "subagent tool", `active in the main session; ${filesText}`);
	else if (FILES.some((name) => installed[name] !== undefined)) line("FAIL", "subagent tool", `the main session has no tool with the name subagent; ${filesText}. pi did not load the tool: start pi and read its error message.`);
	else line("FAIL", "subagent tool", `the main session has no tool with the name subagent. Copy index.ts and agents.ts of pi's subagent example to ${extensionDir} (docs/subagents.md).`);

	const agentsDir = join(agentDir, "agents");
	let piMain;
	try {
		const main = piPackage ? JSON.parse(readFileSync(join(piPackage.dir, "package.json"), "utf8")).main : undefined;
		if (typeof main === "string") piMain = join(piPackage.dir, main);
	} catch {
		// The files are read with the reader of the testbench.
	}
	const { agents, notes, broken } = readAgents(agentsDir, piMain);
	// pi's example reads every definition at each call of the tool. One file that its YAML reader refuses stops the call.
	const toolReadsAgents = broken.length === 0;
	if (!toolReadsAgents) line("FAIL", "agents", `pi cannot read the front matter of ${broken.map((b) => b.split(":")[0]).join(", ")} in ${agentsDir}. The subagent tool fails for every agent until the YAML is correct.`, [...broken, ...notes]);
	else if (agents.length === 0) line("FAIL", "agents", `no agent definition in ${agentsDir}. Copy examples/agents/*.md to it, and write your model ids in the model lines.`, notes);
	else line("ok", "agents", `${count(agents.length, "definition")} in ${agentsDir}: ${agents.map((a) => a.name).join(", ")}`, notes);

	/** @type {Map<string, ReturnType<typeof judgeAgentProbe>>} */
	const verdicts = new Map();
	for (const agent of agents) {
		let probe;
		if (agent.model) {
			const run = await probePi({ pi, args: probeArgs(agent), cwd: emptyDir, env: envFor("subagent"), timeoutMs: PROBE_TIMEOUT_MS });
			probe = { exit: run.exit, stderr: run.startError || run.stderr, timedOut: run.timedOut, apply: applyOf(newLog().applies, run.pid) };
		}
		const verdict = judgeAgentProbe({ agent, probe, main: mainModel });
		verdicts.set(agent.name, verdict);
		line(verdict.status, `agent ${agent.name}`, verdict.detail);
	}
	if (agents.length > 0) {
		const others = judgeOtherModels(agents.map((a) => ({ name: a.name, ...(/** @type {ReturnType<typeof judgeAgentProbe>} */ (verdicts.get(a.name))) })), mainModel);
		line(others.status, "other models", others.detail);
	}
	// The template of the stage "parallel": the copy in the agent directory (the command /fanout of pi), or the example of this package.
	const ownTemplate = join(agentDir, "prompts", "fanout.md");
	const template = existsSync(ownTemplate) ? ownTemplate : join(root, "examples", "prompts", "fanout.md");
	if (template === ownTemplate) line("ok", "fanout prompt", ownTemplate);
	else line("warn", "fanout prompt", `not in ${dirname(ownTemplate)}: pi has no command /fanout. The stage parallel uses examples/prompts/fanout.md of this package.`);
	if (options.static) return end("No model request was sent.");

	// --- Stages with model requests ---
	/** The verdict of an agent that can start. undefined for an agent that cannot. */
	const usable = (name) => {
		const verdict = verdicts.get(name);
		return verdict && verdict.status !== "FAIL" && verdict.resolved ? { ...verdict, resolved: verdict.resolved } : undefined;
	};
	const safe = (name) => name.replace(/[^\w.-]/g, "_");
	/** One pi run in print mode with JSON records. The records go to a file in the work directory. */
	const run = async ({ args, cwd, role, prompt, events }) => {
		const collector = collectRun();
		const done = await runPi({ pi, args, cwd, env: envFor(role), timeoutMs: options.timeoutMs, onLine: collector.add, eventsFile: join(work, events), prompt });
		return { ...done, stderr: done.startError || done.stderr, result: collector.result() };
	};

	const failedRuns = new Set(); // agents whose run in the stage "agents" failed: the later stages do not use them
	if (options.stages.includes("agents")) {
		// Each agent gets one request, in a process that starts as pi's subagent example starts it.
		for (const agent of agents) {
			if (!usable(agent.name)) {
				line("skip", `run ${agent.name}`, "the agent cannot start");
				continue;
			}
			const promptFile = agent.prompt.trim() ? join(work, `prompt-${safe(agent.name)}.md`) : undefined;
			if (promptFile) writeFileSync(promptFile, agent.prompt);
			const args = childArgs(agent, { task: `Answer with the one word ${READY}. Do not use a tool.`, promptFile, mainModel: mainModel.model });
			const done = await run({ args, cwd: emptyDir, role: "subagent", events: `run-${safe(agent.name)}.jsonl` });
			const verdict = judgeRun({ run: done, apply: applyOf(newLog().applies, done.pid), word: READY, timeoutMs: options.timeoutMs });
			if (verdict.status === "FAIL") failedRuns.add(agent.name);
			line(verdict.status, `run ${agent.name}`, verdict.detail);
		}
	}

	if (options.stages.includes("single")) {
		const candidates = agents.filter((a) => usable(a.name) && !failedRuns.has(a.name));
		const chosen = options.agent ? candidates.find((a) => a.name === options.agent) : (candidates.find((a) => usable(a.name)?.otherModel) ?? candidates[0]);
		const expected = chosen ? usable(chosen.name) : undefined;
		if (!hasTool) line("skip", "single", "the main session has no subagent tool");
		else if (!toolReadsAgents) line("skip", "single", "the subagent tool cannot read the agent definitions");
		else if (options.agent && !agents.some((a) => a.name === options.agent)) line("FAIL", "single", `--agent: no agent with the name ${options.agent}`);
		else if (!chosen || !expected) line("skip", "single", options.agent ? `the agent ${options.agent} ${failedRuns.has(options.agent) ? "failed its run" : "cannot start"}` : "no agent can start and answer");
		else {
			// The main model has the subagent tool only. The token comes back only when the call, the agent process and the answer are good.
			const token = `MH-${randomBytes(3).toString("hex")}`;
			const prompt = `Call the subagent tool one time: agent "${chosen.name}", task: "Answer with the one word ${token}. Do not use a tool." Then answer with the word that the agent returned.`;
			newLog();
			const done = await run({ args: ["-p", "--mode", "json", "--no-session", ...mainArgs, "--tools", "subagent"], cwd: emptyDir, role: "main", prompt, events: "single.jsonl" });
			const verdict = judgeSingle({ run: done, agent: chosen, token, applies: newLog().applies, expectedModel: expected.resolved.model, timeoutMs: options.timeoutMs });
			line(verdict.status, "single", verdict.detail);
		}
	}

	if (options.stages.includes("parallel")) {
		const expected = usable(WORKER);
		if (!hasTool) line("skip", "parallel", "the main session has no subagent tool");
		else if (!toolReadsAgents) line("skip", "parallel", "the subagent tool cannot read the agent definitions");
		else if (!agents.some((a) => a.name === WORKER)) line("FAIL", "parallel", `no agent with the name ${WORKER}. Copy examples/agents/worker.md to ${agentsDir}, and write your model id in its model line.`);
		else if (!expected || failedRuns.has(WORKER)) line("skip", "parallel", `the agent ${WORKER} ${expected ? "failed its run" : "cannot start"}`);
		else {
			// The main model has every tool and the prompt of the example template. The work is done in a copy of the demo project.
			const source = join(root, "examples", "delegation", "project");
			const project = join(work, "project");
			cpSync(source, project, { recursive: true });
			const prompt = fanoutPrompt(readFileSync(template, "utf8"), GOAL);
			newLog();
			const done = await run({ args: ["-p", "--mode", "json", "--no-session", ...mainArgs], cwd: project, role: "main", prompt, events: "parallel.jsonl" });
			// A changed test must not pass a task: the test files of the repository are put back before they run.
			cpSync(join(source, "test"), join(project, "test"), { recursive: true, force: true });
			const tests = readdirSync(join(source, "test")).filter((f) => f.endsWith(".test.js")).sort().map((file) => ({
				name: file.replace(/\.test\.js$/, ""),
				passed: spawnSync(process.execPath, [join("test", file)], { cwd: project, stdio: "ignore", timeout: 60000, windowsHide: true }).status === 0,
			}));
			const verdict = judgeParallel({ run: done, applies: newLog().applies, expectedModel: expected.resolved.model, tests, timeoutMs: options.timeoutMs, worker: WORKER });
			line(verdict.status, "parallel", verdict.detail);
		}
	}
	return end();
}

/** true when Node.js started this file. A test that imports the file does not run the checks. */
function startedAsProgram() {
	try {
		return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
}
if (startedAsProgram()) {
	let stopping = false;
	for (const [name, status] of [["SIGINT", 130], ["SIGTERM", 143]]) {
		process.on(name, () => {
			if (stopping) return;
			stopping = true;
			console.error(`scripts/delegation.mjs: ${name}. The pi run in progress is stopped.`);
			const children = [...running];
			let left = children.length;
			if (left === 0) process.exit(status);
			for (const child of children) stopTree(child, () => --left === 0 && process.exit(status));
		});
	}
	process.exitCode = await main(process.argv.slice(2));
}
