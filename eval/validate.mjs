#!/usr/bin/env node
// Validation of an evaluation task set on this computer. No model runs. Each task gets two runs in new empty temporary directories:
//   run 1: setup.sh, check.sh               the check must fail: the task is not solved yet
//   run 2: setup.sh, the solution, check.sh  the check must pass, with a full score when the check writes one
// It shows which tasks can run here: a task that needs a program that is not installed is named and is not a failure.
//
// Usage: node eval/validate.mjs [options]
//   --tasks-dir <dir>       task set. Default: eval/bench/tasks of this repository
//   --solutions-dir <dir>   the solutions, one directory for each task id. Default: the directory "solutions" beside the task set
//   --tasks <a,b*>          task ids. An id that ends with * is a prefix. Default: every task, sorted by name
//   --shell <path>          bash for the scripts
// A solution directory has one of: solve.sh (bash runs it in the work directory; TASK_DIR and SOLUTION_DIR are set),
// fix.patch (applied with "git apply"), or else files that are copied over the work directory.
// A script that needs a program that is not installed ends with status 97 and writes "MISSING: <program>" to stderr.
// Output: one line for each task: "ok" with the scores of run 1 and run 2 and the time, "no tool" with the MISSING line, or "FAIL" with the reason.
// Exit status: 0 when no task failed, 1 when a task failed, 2 for a usage problem.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { findBash, runScript } from "./lib/shell.mjs";
import { parseScore, selectTasks } from "./lib/tasks.mjs";
import { verdictOf } from "./lib/validate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_TIMEOUT_MS = 120000;

function fail(message) {
	console.error(`eval/validate.mjs: ${message}`);
	process.exit(2);
}

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
	console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
	process.exit(0);
}
/** @type {Record<string, string>} */
const opt = {};
for (let i = 0; i < argv.length; i++) {
	const a = argv[i];
	if (["--tasks-dir", "--solutions-dir", "--tasks", "--shell"].includes(a)) {
		if (i + 1 >= argv.length) fail(`${a} needs a value. See --help.`);
		opt[a] = argv[++i];
	} else fail(`unknown option ${a}. See --help.`);
}
const isDirectory = (path) => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

const tasksDir = resolvePath(opt["--tasks-dir"] ?? join(root, "eval", "bench", "tasks"));
if (!isDirectory(tasksDir)) fail(`the task set ${tasksDir} is not there.`);
const solutionsDir = resolvePath(opt["--solutions-dir"] ?? join(tasksDir, "..", "solutions"));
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
for (const id of taskIds) {
	if (!isDirectory(join(tasksDir, id))) fail(`the task ${id} is not there: ${join(tasksDir, id)}.`);
	for (const file of ["setup.sh", "check.sh"]) if (!existsSync(join(tasksDir, id, file))) fail(`the task ${id} has no ${file}: ${join(tasksDir, id)}.`);
}
let bash;
try {
	bash = findBash({ explicit: opt["--shell"] });
} catch (error) {
	fail(error.message);
}
const bashCheck = spawnSync(bash, ["-c", "exit 0"], { stdio: "ignore", windowsHide: true, timeout: 30000 });
if (bashCheck.status !== 0) fail(`bash not found: "${bash}" does not run (${bashCheck.error?.message ?? `exit ${bashCheck.status}`}). Give the path of bash with --shell.`);

const temps = [];
const cleanUp = () => {
	for (const dir of temps.splice(0)) {
		try {
			rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
		} catch (error) {
			console.error(`warning: the temporary directory ${dir} was not removed (${error.message}).`);
		}
	}
};
for (const [name, status] of [["SIGINT", 130], ["SIGTERM", 143]]) {
	process.on(name, () => {
		cleanUp();
		process.exit(status);
	});
}

/** Puts the solution of a task into the work directory. "none": the task has no solution directory. */
function applySolution(solutionDir, work, env) {
	if (!isDirectory(solutionDir)) return "none";
	if (existsSync(join(solutionDir, "solve.sh"))) {
		const run = runScript(bash, join(solutionDir, "solve.sh"), { cwd: work, env: { ...env, SOLUTION_DIR: solutionDir }, timeoutMs: SCRIPT_TIMEOUT_MS });
		return { status: run.status, stderrTail: run.timedOut ? "solve.sh timed out" : run.stderrTail };
	}
	if (existsSync(join(solutionDir, "fix.patch"))) {
		const run = spawnSync("git", ["apply", "--whitespace=nowarn", join(solutionDir, "fix.patch")], { cwd: work, encoding: "utf8", windowsHide: true, timeout: SCRIPT_TIMEOUT_MS });
		return { status: run.status, stderrTail: run.error ? `git did not run (${run.error.message})` : (run.stderr ?? "").slice(-500) };
	}
	cpSync(solutionDir, work, { recursive: true, force: true });
	return { status: 0, stderrTail: "" };
}

/** One run of a task: setup.sh, then the solution when withSolution is set, then check.sh. A step that fails stops the run. */
function runTask(id, withSolution) {
	const taskDir = join(tasksDir, id);
	const work = mkdtempSync(join(tmpdir(), "pi-eval-validate-"));
	const scratch = mkdtempSync(join(tmpdir(), "pi-eval-validate-score-"));
	temps.push(work, scratch);
	const scoreFile = join(scratch, "score.txt");
	const env = { ...process.env, TASK_DIR: taskDir, SCORE_FILE: scoreFile };
	/** @type {import("./lib/validate.mjs").Run} */
	const run = { setup: runScript(bash, join(taskDir, "setup.sh"), { cwd: work, env, timeoutMs: SCRIPT_TIMEOUT_MS }), score: null };
	if (run.setup.status === 0) {
		if (withSolution) run.solution = applySolution(join(solutionsDir, id), work, env);
		if (!withSolution || (run.solution !== "none" && run.solution?.status === 0)) {
			run.check = runScript(bash, join(taskDir, "check.sh"), { cwd: work, env, timeoutMs: SCRIPT_TIMEOUT_MS });
			run.score = existsSync(scoreFile) ? parseScore(readFileSync(scoreFile, "utf8")) : null;
		}
	}
	cleanUp();
	return run;
}

const width = Math.max(...taskIds.map((id) => id.length));
const scoreText = (score) => (score ? `${score.passed}/${score.total}` : "-");
const counts = { ok: 0, "no tool": 0, FAIL: 0 };
const runnable = [];
for (const id of taskIds) {
	const started = Date.now();
	const run1 = runTask(id, false);
	const run2 = runTask(id, true);
	let { verdict, reason } = verdictOf(run1, run2);
	if (reason === "no solution") reason = `no solution: ${join(solutionsDir, id)} is not there`;
	counts[verdict]++;
	if (verdict === "ok") {
		runnable.push(id);
		reason = `${scoreText(run1.score)} -> ${scoreText(run2.score)}  ${((Date.now() - started) / 1000).toFixed(1)} s`;
	}
	console.log(`${verdict.padEnd(7)}  ${id.padEnd(width)}  ${reason}`);
}
console.log(`\n${counts.ok} ok, ${counts["no tool"]} no tool, ${counts.FAIL} failed`);
if (runnable.length > 0) console.log(`Runnable tasks (for --tasks): ${runnable.join(",")}`);
process.exit(counts.FAIL > 0 ? 1 : 0);
