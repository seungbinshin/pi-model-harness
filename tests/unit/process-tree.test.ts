// Unit tests of scripts/lib/process-tree.mjs: a stopped process takes its child processes with it.
// Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { stopTree } from "../../scripts/lib/process-tree.mjs";

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
const waitUntil = async (test: () => boolean, ms: number) => {
	const limit = Date.now() + ms;
	while (!test() && Date.now() < limit) await new Promise((resolve) => setTimeout(resolve, 25));
	return test();
};

/** A process that starts one child process, prints the pid of that child, and then waits. */
function startParent(ignoreSigterm: boolean) {
	const grandchild = "setTimeout(() => {}, 60000);";
	const code = `${ignoreSigterm ? 'process.on("SIGTERM", () => {});' : ""}
const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" });
console.log(c.pid);
setTimeout(() => {}, 60000);`;
	const child = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "ignore"], detached: process.platform !== "win32", windowsHide: true });
	const grandchildPid = new Promise<number>((resolve) => createInterface({ input: child.stdout! }).once("line", (line) => resolve(Number(line))));
	return { child, grandchildPid };
}

test("stopTree stops the process and its child process, then calls onKilled", async () => {
	const { child, grandchildPid } = startParent(false);
	const pid = await grandchildPid;
	assert.ok(alive(child.pid!) && alive(pid));
	let called = 0;
	stopTree(child, () => called++, 300);
	assert.ok(await waitUntil(() => !alive(pid) && child.exitCode === null ? child.signalCode !== null : !alive(pid), 5000), "the processes stopped");
	assert.ok(await waitUntil(() => called === 1, 2000), "onKilled was called one time");
	assert.ok(!alive(pid));
});

test("stopTree stops a process that ignores the first signal", { skip: process.platform === "win32" }, async () => {
	const { child, grandchildPid } = startParent(true);
	const pid = await grandchildPid;
	let called = 0;
	const started = Date.now();
	stopTree(child, () => called++, 300);
	assert.ok(await waitUntil(() => called === 1, 3000));
	assert.ok(Date.now() - started >= 250, "onKilled comes after the time for an orderly stop");
	assert.ok(await waitUntil(() => child.signalCode !== null || child.exitCode !== null, 3000));
	assert.equal(child.signalCode, "SIGKILL");
});

test("stopTree of a process that ended calls onKilled at once", async () => {
	const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
	await new Promise((resolve) => child.once("close", resolve));
	let called = 0;
	stopTree(child, () => called++, 300);
	assert.equal(called, 1);
});
