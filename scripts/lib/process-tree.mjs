// Stops a pi process and its child processes. Used by eval/run.mjs and scripts/delegation.mjs for the time limit and for SIGINT.
import { execFileSync } from "node:child_process";

/**
 * Stops the process and the child processes of the process.
 * Linux and macOS: start the process with "detached: true", so that it has its own process group. pi starts the commands of its
 * bash tool in their own process groups and stops them when it gets SIGTERM. So the group gets SIGTERM first, then SIGKILL for
 * what is left after graceMs.
 * Windows: taskkill stops the process tree.
 * @param {import("node:child_process").ChildProcess} child
 * @param {() => void} [onKilled] called when the stop is done: at once on Windows and for a process that ended, after graceMs if not
 * @param {number} [graceMs] time for pi to stop its own commands after SIGTERM
 */
export function stopTree(child, onKilled = () => {}, graceMs = 3000) {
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
	}, graceMs);
}
