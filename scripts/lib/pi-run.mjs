// Starts pi for the delegation testbench (scripts/delegation.mjs): a start with no model request, and a run in print mode.
// pi is started as node plus the pi script, without a shell (see pi-command.mjs).
import { spawn } from "node:child_process";
import { closeSync, openSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";
import { stopTree } from "./process-tree.mjs";

/** The pi processes that run now. The testbench stops them when it gets SIGINT or SIGTERM. */
export const running = new Set();

const STDERR_LIMIT = 20000;

/**
 * Starts pi and reads its stdout line by line, with a time limit. The lines are not kept: one line can hold a full conversation.
 * pi gets its own process group on Linux and macOS, so that stopTree can stop pi and the child processes of pi.
 * @param {{ command: string, prefix: string[] }} pi
 * @param {string[]} args
 * @param {{ cwd: string, env: Record<string, string | undefined>, stdin: "pipe" | "ignore", timeoutMs: number, onLine: (line: string, child: import("node:child_process").ChildProcess) => void, onStart?: (child: import("node:child_process").ChildProcess) => void }} options
 * @returns {Promise<{ pid: number | undefined, exit: number | null, timedOut: boolean, wallMs: number, stderr: string, startError: string }>}
 *   startError: the process did not start.
 */
function drive(pi, args, { cwd, env, stdin, timeoutMs, onLine, onStart }) {
	return new Promise((resolve) => {
		const started = Date.now();
		const child = spawn(pi.command, [...pi.prefix, ...args], { cwd, env, stdio: [stdin, "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
		running.add(child);
		let stderr = "";
		let timedOut = false;
		let startError = "";
		let finished = false;
		let open = 3; // the process, stdout, stderr
		const finish = () => {
			if (finished) return;
			finished = true;
			clearTimeout(timer);
			running.delete(child);
			resolve({ pid: child.pid, exit: child.exitCode, timedOut, wallMs: Date.now() - started, stderr: stderr.slice(0, STDERR_LIMIT), startError });
		};
		const done = () => {
			if (--open === 0) finish();
		};
		const timer = setTimeout(() => {
			timedOut = true;
			stopTree(child);
		}, timeoutMs);
		createInterface({ input: /** @type {import("node:stream").Readable} */ (child.stdout), crlfDelay: Infinity }).on("line", (line) => onLine(line, child)).on("close", done);
		child.stderr?.on("data", (data) => {
			if (stderr.length < STDERR_LIMIT) stderr += data;
		});
		child.stderr?.on("close", done);
		child.on("error", (error) => {
			startError = error.message;
			finish();
		});
		child.on("close", done);
		child.stdin?.on("error", () => {}); // pi can end before it reads its input
		onStart?.(child);
	});
}

/**
 * Starts pi in RPC mode and sends no prompt: pi loads its extensions, selects the model and starts the session.
 * The model-harness extension writes its "startup" and "apply" lines to the log. No model request is sent.
 * When pi answers the command get_state, stdin is closed and pi stops.
 * @param {{ pi: { command: string, prefix: string[] }, args: string[], cwd: string, env: Record<string, string | undefined>, timeoutMs?: number }} options
 *   args: the options of the session, for example ["--model", "internal/big-latest"]
 * @returns {Promise<{ pid: number | undefined, exit: number | null, timedOut: boolean, wallMs: number, stderr: string, startError: string, hasModel: boolean }>}
 *   hasModel: pi selected a model for the session.
 */
export async function probePi({ pi, args, cwd, env, timeoutMs = 60000 }) {
	let hasModel = false;
	const run = await drive(pi, ["--mode", "rpc", "--no-session", ...args], {
		cwd,
		env,
		stdin: "pipe",
		timeoutMs,
		onStart: (child) => child.stdin?.write(`${JSON.stringify({ id: "state", type: "get_state" })}\n`),
		onLine: (line, child) => {
			let record;
			try {
				record = JSON.parse(line);
			} catch {
				return;
			}
			if (record?.type !== "response" || record.command !== "get_state") return;
			hasModel = Boolean(record.data?.model);
			child.stdin?.end(); // an orderly stop
		},
	});
	return { ...run, hasModel };
}

/**
 * Runs pi in print mode. Each line of stdout goes to onLine, and to eventsFile when one is given.
 * @param {{ pi: { command: string, prefix: string[] }, args: string[], cwd: string, env: Record<string, string | undefined>, timeoutMs: number, onLine: (line: string) => void, eventsFile?: string, prompt?: string }} options
 *   prompt: sent on stdin. pi reads an argument that starts with "-" as an option, and a command line has a length limit.
 *   Without prompt, stdin is not connected: the prompt is in args, as in pi's subagent example.
 * @returns {Promise<{ pid: number | undefined, exit: number | null, timedOut: boolean, wallMs: number, stderr: string, startError: string }>}
 */
export async function runPi({ pi, args, cwd, env, timeoutMs, onLine, eventsFile, prompt }) {
	const events = eventsFile ? openSync(eventsFile, "w") : undefined;
	try {
		return await drive(pi, args, {
			cwd,
			env,
			stdin: prompt === undefined ? "ignore" : "pipe",
			timeoutMs,
			onStart: (child) => {
				if (prompt !== undefined) child.stdin?.end(prompt);
			},
			onLine: (line) => {
				onLine(line);
				if (events !== undefined) writeSync(events, `${line}\n`);
			},
		});
	} finally {
		if (events !== undefined) closeSync(events);
	}
}
