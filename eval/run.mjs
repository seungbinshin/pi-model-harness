#!/usr/bin/env node
// Evaluation runner of pi-model-harness. It sends a task set through stock pi with one profile variant and writes one record for each run.
// A task is a directory with prompt.md (the prompt), setup.sh (it prepares the empty work directory) and check.sh (exit status 0: success).
// check.sh can write a score "passed/total" to the file $SCORE_FILE. A task can list files of the work directory in artifacts.txt.
// Runs go one after the other. A record has figures only: no prompt text and no tool output.
//
// Usage: node eval/run.mjs --model <served id> [options]
//   --model <id>              served model id; pi gets <provider of config.json>/<id>. A value with "/" is used as it is
//   --variant <dir|default|current>  "default" is the baseline: every model uses _default. "current": the bundled profiles and the profiles
//                             of the agent directory, as pi uses them now. A directory: the profile files of this variant. Default value: default
//   --label <name>            variant name in the results. Default: "default", "current", or the last part of the directory path
//   --repeat <n>              runs for each task. Default 3
//   --tasks-dir <dir>         task set. Default: eval/tasks of this repository
//   --tasks <a,b*>            task ids (directory names), run in this order. An id that ends with * is a prefix. Default: every task, sorted by name
//   --agent-dir <dir>         pi agent directory that has model-harness/config.json. Default: PI_CODING_AGENT_DIR, or ~/.pi/agent
//   --out <dir>               results root. Default: eval/results of this repository
//   --timeout-ms <n>          time limit of one pi run. Default 900000
//   --shell <path>            bash for setup.sh and check.sh
//   --keep-events             also save the pi JSON lines as <task>-<n>.events.jsonl (this file has prompts and tool output)
//   --keep-artifacts          also copy the files that the artifacts.txt of a task lists to <task>-<n>.artifacts/ (these files are model output)
// Record: <out>/<YYYY-MM-DD>/<model>/<variant>/<task>-<n>.jsonl. Exit status: 0 when every run was recorded, 2 for a usage or setup problem.
// PI_PACKAGE_DIR: the folder of the pi package, when it is not found automatically. PI_BIN: another pi to run (as in tests/run.mjs).
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve as resolvePath } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { checkConfig, decodeText } from "../extensions/model-harness/profile.ts";
import { findPiPackage, piInvocation } from "../scripts/lib/pi-command.mjs";
import { countHarnessLog, countHexaEvents, createEventCounter } from "./lib/events.mjs";
import { findBash, runScript } from "./lib/shell.mjs";
import { copyArtifacts, parseArtifactList, parseScore, selectTasks } from "./lib/tasks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_TIMEOUT_MS = 120000;
const STOP_GRACE_MS = 3000; // time for pi to stop its own commands after SIGTERM

/** A usage or setup problem: one message, exit status 2. */
function fail(message) {
	console.error(`eval/run.mjs: ${message}`);
	process.exit(2);
}

// --- Options ---
const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
	console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
	process.exit(0);
}
const VALUE_OPTIONS = ["--model", "--variant", "--label", "--repeat", "--tasks-dir", "--tasks", "--agent-dir", "--out", "--timeout-ms", "--shell"];
/** @type {Record<string, string>} */
const opt = {};
let keepEvents = false;
let keepArtifacts = false;
for (let i = 0; i < argv.length; i++) {
	const a = argv[i];
	if (a === "--keep-events") keepEvents = true;
	else if (a === "--keep-artifacts") keepArtifacts = true;
	else if (VALUE_OPTIONS.includes(a)) {
		if (i + 1 >= argv.length) fail(`${a} needs a value. See --help.`);
		opt[a] = argv[++i];
	} else fail(`unknown option ${a}. See --help.`);
}
const count = (name, fallback, minimum) => {
	const text = opt[name] ?? String(fallback);
	if (!/^\d+$/.test(text) || Number(text) < minimum) fail(`${name} must be a whole number, ${minimum} or more.`);
	return Number(text);
};
const model = opt["--model"] ?? fail("no --model. Give the served model id, for example --model big-latest. See --help.");
const repeat = count("--repeat", 3, 1);
const timeoutMs = count("--timeout-ms", 900000, 1);
const isDirectory = (path) => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

// --- Tasks ---
const tasksDir = resolvePath(opt["--tasks-dir"] ?? join(root, "eval", "tasks"));
if (!isDirectory(tasksDir)) fail(`the task set ${tasksDir} is not there.`);
const allTasks = readdirSync(tasksDir).filter((t) => isDirectory(join(tasksDir, t))).sort();
let taskIds = allTasks;
if (opt["--tasks"]) {
	try {
		taskIds = selectTasks(allTasks, opt["--tasks"].split(",").map((t) => t.trim()).filter(Boolean));
	} catch (error) {
		fail(`${error.message} in ${tasksDir}.`);
	}
}
if (taskIds.length === 0) fail(`no task in ${tasksDir}.`);
/** @type {Map<string, string>} task id -> prompt text */
const prompts = new Map();
/** @type {Map<string, string[]>} task id -> the paths of its artifacts.txt */
const artifactLists = new Map();
for (const id of taskIds) {
	const dir = join(tasksDir, id);
	if (!isDirectory(dir)) fail(`the task ${id} is not there: ${dir}.`);
	for (const file of ["prompt.md", "setup.sh", "check.sh"]) if (!existsSync(join(dir, file))) fail(`the task ${id} has no ${file}: ${dir}.`);
	// Git on Windows can write CRLF line ends. The prompt text is the same with CRLF and with LF.
	const prompt = decodeText(readFileSync(join(dir, "prompt.md"))).replace(/\r\n/g, "\n").trim();
	if (!prompt) fail(`the prompt.md of the task ${id} is empty.`);
	if (prompt.startsWith("/")) fail(`the prompt.md of the task ${id} starts with "/". pi runs such a prompt as a command.`);
	prompts.set(id, prompt);
	if (existsSync(join(dir, "artifacts.txt"))) {
		try {
			artifactLists.set(id, parseArtifactList(decodeText(readFileSync(join(dir, "artifacts.txt")))));
		} catch (error) {
			fail(`the task ${id}: ${error.message}.`);
		}
	}
}

// --- Agent directory and config.json ---
const agentDir = resolvePath(opt["--agent-dir"] ?? process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"));
const configPath = join(agentDir, "model-harness", "config.json");
let config;
try {
	config = JSON.parse(decodeText(readFileSync(configPath)));
} catch (error) {
	fail(`no valid config.json: ${configPath} (${error.code === "ENOENT" ? "the file is not there" : error.message}).`);
}
const configErrors = checkConfig(config).errors;
if (configErrors.length > 0) fail(`no valid config.json: ${configPath}: ${configErrors.join("; ")}.`);
const modelArg = model.includes("/") ? model : `${config.provider}/${model}`;

// --- Variant ---
const variant = opt["--variant"] ?? "default";
/** @type {Record<string, string>} the variables of the variant; the other two are removed */
let variantEnv = {};
let label;
if (variant === "default") {
	variantEnv = { MODEL_HARNESS_BASELINE: "1" };
	label = "default";
} else if (variant === "current") label = "current";
else {
	const dir = resolvePath(variant);
	if (!isDirectory(dir)) fail(`the variant directory ${dir} is not there.`);
	variantEnv = { MODEL_HARNESS_PROFILES_DIR: dir };
	label = basename(dir);
}
label = opt["--label"] ?? label;

// --- bash and pi ---
let bash;
try {
	bash = findBash({ explicit: opt["--shell"] });
} catch (error) {
	fail(error.message);
}
const bashCheck = spawnSync(bash, ["-c", "exit 0"], { stdio: "ignore", windowsHide: true, timeout: 30000 });
if (bashCheck.status !== 0) fail(`bash not found: "${bash}" does not run (${bashCheck.error?.message ?? `exit ${bashCheck.status}`}). Give the path of bash with --shell.`);
let pi;
try {
	pi = piInvocation({ piBin: process.env.PI_BIN, piPackage: findPiPackage() });
} catch (error) {
	fail(error.message);
}
const version = spawnSync(pi.command, [...pi.prefix, "--version"], { encoding: "utf8", windowsHide: true, timeout: 60000 });
if (version.status !== 0) fail(`pi not found: pi did not start (${pi.how}): ${version.error?.message ?? (version.stderr || version.stdout).trim()}. Install pi, or set PI_PACKAGE_DIR to the folder of the pi package.`);

// --- Stop: the time limit, SIGINT and SIGTERM ---
/** The temporary directories and the pi process of the run in progress. */
const current = { dirs: /** @type {string[]} */ ([]), child: /** @type {import("node:child_process").ChildProcess | undefined} */ (undefined) };

/**
 * Stops pi and the child processes of pi.
 * Linux and macOS: pi has its own process group. pi starts the commands of its bash tool in their own process groups and stops them
 * when it gets SIGTERM. So the group gets SIGTERM first, then SIGKILL for what is left after a short time.
 * Windows: taskkill stops the process tree.
 */
function stopTree(child, onKilled = () => {}) {
	if (!child.pid || child.exitCode !== null || child.signalCode !== null) return onKilled();
	if (process.platform === "win32") {
		try {
			execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
		} catch {
			// The process ended already.
		}
		return onKilled();
	}
	const signal = (name) => {
		try {
			process.kill(-(/** @type {number} */ (child.pid)), name);
		} catch {
			// The group ended already.
		}
	};
	signal("SIGTERM");
	setTimeout(() => {
		signal("SIGKILL");
		onKilled();
	}, STOP_GRACE_MS);
}

function removeDirs(dirs) {
	for (const dir of dirs) {
		try {
			rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
		} catch (error) {
			console.error(`warning: the temporary directory ${dir} was not removed (${error.message}).`);
		}
	}
}

let stopping = false;
for (const [name, status] of [["SIGINT", 130], ["SIGTERM", 143]]) {
	process.on(name, () => {
		if (stopping) return;
		stopping = true;
		console.error(`eval/run.mjs: ${name}. The run in progress is stopped and gets no record.`);
		const end = () => {
			removeDirs(current.dirs);
			process.exit(status);
		};
		if (current.child) stopTree(current.child, end);
		else end();
	});
}
/**
 * Lets a signal that came during a script reach its handler. After a signal the run does not continue:
 * the handler ends the runner, and the stopped run gets no record.
 */
const settle = async () => {
	await new Promise((resolve) => setImmediate(resolve));
	if (stopping) await new Promise(() => {});
};

// --- One run ---
/**
 * Runs pi with the prompt on stdin. pi reads an argument that starts with "-" as an option, and a command line has a length limit.
 * The output is read line by line and is not kept: one line can hold a full conversation.
 */
function runPi({ cwd, env, prompt, eventsFile }) {
	return new Promise((resolve) => {
		const counter = createEventCounter();
		let stderrErrors = 0;
		let timedOut = false;
		const started = Date.now();
		const events = eventsFile ? openSync(eventsFile, "w") : undefined;
		const child = spawn(pi.command, [...pi.prefix, "-p", "--mode", "json", "--no-session", "--model", modelArg], {
			cwd,
			env,
			stdio: ["pipe", "pipe", "pipe"],
			detached: process.platform !== "win32", // its own process group: the runner can stop pi and its child processes
			windowsHide: true,
		});
		current.child = child;
		let open = 3; // the process, stdout, stderr
		const done = () => {
			if (--open > 0) return;
			clearTimeout(timer);
			current.child = undefined;
			if (events !== undefined) closeSync(events);
			resolve({ exit: child.exitCode, timedOut, wallMs: Date.now() - started, counts: counter.result(), stderrErrors });
		};
		createInterface({ input: /** @type {import("node:stream").Readable} */ (child.stdout), crlfDelay: Infinity })
			.on("line", (line) => {
				counter.add(line);
				if (events !== undefined) writeSync(events, `${line}\n`);
			})
			.on("close", done);
		// pi's stderr goes to the stderr of the runner. pi 1.8.0 writes extension errors there in JSON mode: "Extension error (<path>): ...".
		createInterface({ input: /** @type {import("node:stream").Readable} */ (child.stderr), crlfDelay: Infinity })
			.on("line", (line) => {
				if (line.startsWith("Extension error (")) stderrErrors++;
				process.stderr.write(`${line}\n`);
			})
			.on("close", done);
		const timer = setTimeout(() => {
			timedOut = true;
			stopTree(child);
		}, timeoutMs);
		child.on("error", (error) => process.stderr.write(`pi did not start: ${error.message}\n`));
		child.on("close", done);
		child.stdin?.on("error", () => {}); // pi can end before it reads the prompt
		child.stdin?.end(prompt);
	});
}

const safe = (name) => name.replace(/[/\\:]/g, "_");
const now = new Date();
const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const outDir = join(resolvePath(opt["--out"] ?? join(root, "eval", "results")), date, safe(model), safe(label));
const lastLine = (text) => text.trim().split(/\r?\n/).pop()?.slice(0, 160) ?? "";

async function runOne(task, n) {
	const taskDir = join(tasksDir, task);
	const work = mkdtempSync(join(tmpdir(), "pi-eval-work-"));
	const scratch = mkdtempSync(join(tmpdir(), "pi-eval-run-"));
	current.dirs = [work, scratch];
	const started = Date.now();
	const startedAt = new Date(started).toISOString();
	// check.sh can write its score "passed/total" to this file. It is outside the work directory: pi does not see it.
	const scoreFile = join(scratch, "score.txt");
	const scriptEnv = { ...process.env, TASK_DIR: taskDir, SCORE_FILE: scoreFile };
	let cause = "";
	let errorNote = "";

	const setup = runScript(bash, join(taskDir, "setup.sh"), { cwd: work, env: scriptEnv, timeoutMs: SCRIPT_TIMEOUT_MS });
	await settle();
	/** @type {Record<string, unknown>} */
	let figures = { wallMs: null, success: false, phase: "setup", checkExit: null, checkPassed: null, checkTotal: null, artifacts: null, piExit: null, timedOut: null, turns: null, toolCalls: null, errorTurns: null, inputTokens: null, outputTokens: null, repairs: null, budget: null, hexaharness: null, extensionErrors: null };
	if (setup.status !== 0) cause = `setup.sh ${setup.timedOut ? "timed out" : `exit ${setup.status}`}${setup.stderrTail ? `: ${lastLine(setup.stderrTail)}` : ""}`;
	else {
		const logFile = join(scratch, "harness.log");
		const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", MODEL_HARNESS_LOG: logFile, ...variantEnv };
		for (const name of ["MODEL_HARNESS_DEPTH", "MODEL_HARNESS_BASELINE", "MODEL_HARNESS_PROFILES_DIR"]) if (!(name in variantEnv)) delete env[name];
		const run = await runPi({ cwd: work, env, prompt: prompts.get(task), eventsFile: keepEvents ? join(scratch, "events.jsonl") : undefined });
		await settle();
		const log = countHarnessLog(existsSync(logFile) ? readFileSync(logFile, "utf8") : "");
		const { turns, toolCalls, errorTurns, firstError, inputTokens, outputTokens } = run.counts;
		// A failed model request does not stop pi (exit status 0). The console names it; the record has the count only.
		if (errorTurns > 0) errorNote = `${errorTurns} request error(s): ${firstError}`;
		figures = {
			...figures,
			wallMs: run.wallMs,
			phase: run.timedOut ? "pi-timeout" : "check",
			piExit: run.exit,
			timedOut: run.timedOut,
			turns,
			toolCalls,
			errorTurns,
			inputTokens,
			outputTokens,
			repairs: log.repairs,
			budget: log.budget,
			extensionErrors: run.counts.extensionErrors + run.stderrErrors,
		};
		if (run.timedOut) cause = `pi stopped at the time limit of ${timeoutMs} ms`;
		else {
			const check = runScript(bash, join(taskDir, "check.sh"), { cwd: work, env: scriptEnv, timeoutMs: SCRIPT_TIMEOUT_MS });
			await settle();
			figures.checkExit = check.status;
			// The score is read also after a check that failed or passed its time limit: the file has the cases that ended.
			const score = existsSync(scoreFile) ? parseScore(readFileSync(scoreFile, "utf8")) : null;
			if (score) Object.assign(figures, { checkPassed: score.passed, checkTotal: score.total });
			if (check.status === 0) Object.assign(figures, { phase: "done", success: true });
			else cause = `check.sh ${check.timedOut ? "timed out" : `exit ${check.status}`}${check.stderrTail ? `: ${lastLine(check.stderrTail)}` : ""}`;
			if (run.exit !== 0) cause = `${cause ? `${cause}; ` : ""}pi exit ${run.exit}`;
		}
		figures.hexaharness = countHexaEvents(join(work, ".hexaharness", "events"));
		// Kept for a person to look at: after every pi step, also one that passed its time limit.
		const list = artifactLists.get(task);
		if (keepArtifacts && list) figures.artifacts = copyArtifacts(work, join(outDir, `${safe(task)}-${n}.artifacts`), list);
	}
	const { extensionErrors, ...rest } = figures;
	const record = { schema: 1, task, n, model, variant: label, startedAt, ...rest, extensionErrors };
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, `${safe(task)}-${n}.jsonl`), `${JSON.stringify(record)}\n`);
	if (keepEvents && existsSync(join(scratch, "events.jsonl"))) copyFileSync(join(scratch, "events.jsonl"), join(outDir, `${safe(task)}-${n}.events.jsonl`));
	removeDirs(current.dirs);
	current.dirs = [];
	const seconds = ((Date.now() - started) / 1000).toFixed(1);
	const scoreNote = record.checkTotal === null ? "" : `  score ${record.checkPassed}/${record.checkTotal}`;
	console.log(`${record.success ? "PASS" : "FAIL"}  ${task}  ${n}  ${record.phase}  ${seconds} s${scoreNote}${cause ? `  (${cause})` : ""}${errorNote ? `  ${errorNote}` : ""}`);
}

/**
 * Removes the record files of a task that an earlier call of the same day, model and variant left: <task>-<n>.jsonl and <task>-<n>.events.jsonl,
 * and the kept artifacts <task>-<n>.artifacts/. The records of one task are then always the records of one runner call.
 * The full file name must match: task "a" keeps the records of task "a-1".
 */
function replaceEarlierRecords(task) {
	if (!existsSync(outDir)) return;
	const name = safe(task).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const own = new RegExp(`^${name}-\\d+(\\.events)?\\.jsonl$`);
	const kept = new RegExp(`^${name}-\\d+\\.artifacts$`);
	for (const f of readdirSync(outDir).filter((f) => kept.test(f))) rmSync(join(outDir, f), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	const files = readdirSync(outDir).filter((f) => own.test(f));
	for (const f of files) rmSync(join(outDir, f), { force: true });
	if (files.length > 0) console.log(`replaced ${files.length} earlier record file(s) of ${task}`);
}

console.log(`model ${modelArg}, variant ${label}, ${taskIds.length} task(s) x ${repeat}, pi ${version.stdout.trim()}, bash ${bash}\nrecords: ${outDir}`);
for (const task of taskIds) {
	replaceEarlierRecords(task);
	for (let n = 1; n <= repeat; n++) await runOne(task, n);
}
process.exit(0);
