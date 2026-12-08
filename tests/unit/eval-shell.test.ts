// Unit tests of eval/lib/shell.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { findBash, runScript } from "../../eval/lib/shell.mjs";

const dirs: string[] = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
});

const win = (present: string[]) =>
	findBash({ platform: "win32", env: { ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)" }, exists: (p: string) => present.includes(p), whereGit: () => [] });

test("findBash on Windows: Git Bash of Program Files, then of Program Files (x86)", () => {
	assert.equal(win(["C:\\Program Files\\Git\\bin\\bash.exe"]), "C:\\Program Files\\Git\\bin\\bash.exe");
	assert.equal(win(["C:\\Program Files (x86)\\Git\\bin\\bash.exe"]), "C:\\Program Files (x86)\\Git\\bin\\bash.exe");
});

test("findBash on Windows without Git Bash stops with a message that names --shell: no fallback to the bash of the PATH", () => {
	assert.throws(() => findBash({ platform: "win32", env: {}, exists: () => false, whereGit: () => [] }), /--shell/);
});

test("findBash on Windows finds the Git Bash of the git on the PATH", () => {
	assert.equal(findBash({ platform: "win32", env: {}, exists: (p: string) => p === "D:\\Tools\\Git\\bin\\bash.exe", whereGit: () => ["D:\\Tools\\Git\\cmd\\git.exe"] }), "D:\\Tools\\Git\\bin\\bash.exe");
	assert.equal(findBash({ platform: "win32", env: {}, exists: (p: string) => p === "E:\\Git\\bin\\bash.exe", whereGit: () => ["E:\\Git\\bin\\git.exe"] }), "E:\\Git\\bin\\bash.exe");
});

test("findBash on other systems gives bash; an explicit path wins, and one that is not there names --shell", () => {
	assert.equal(findBash({ platform: "linux", env: {}, exists: () => false }), "bash");
	assert.equal(findBash({ explicit: "/opt/bash", platform: "linux", exists: () => true }), "/opt/bash");
	assert.throws(() => findBash({ explicit: "/opt/none", platform: "linux", exists: () => false }), /--shell/);
});

/** The bash of this computer, or undefined when it does not start. */
const localBash = (() => {
	try {
		const bash = findBash();
		return spawnSync(bash, ["-c", "exit 0"], { stdio: "ignore", windowsHide: true }).status === 0 ? bash : undefined;
	} catch {
		return undefined;
	}
})();
const noBash = localBash ? false : "no bash on this computer";

test("runScript gives the exit status of a script in a directory whose name has a space", { skip: noBash }, () => {
	const parent = mkdtempSync(join(tmpdir(), "pi-model-harness-unit-"));
	dirs.push(parent); // the removal at the end takes the directory with the space too
	const dir = join(parent, "a dir with space");
	mkdirSync(dir);
	writeFileSync(join(dir, "s.sh"), "echo to-stderr >&2\nexit 3\n");
	const result = runScript(localBash as string, join(dir, "s.sh"), { cwd: dir, env: { ...process.env }, timeoutMs: 30000 });
	assert.deepEqual([result.status, result.timedOut], [3, false]);
	assert.match(result.stderrTail, /to-stderr/);
});

test("runScript stops a script at the time limit", { skip: noBash }, () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-model-harness-unit-"));
	dirs.push(dir);
	writeFileSync(join(dir, "s.sh"), "sleep 5\n");
	const started = Date.now();
	const result = runScript(localBash as string, join(dir, "s.sh"), { cwd: dir, env: { ...process.env }, timeoutMs: 300 });
	assert.equal(result.timedOut, true);
	assert.equal(result.status, null);
	assert.ok(Date.now() - started < 4000);
});

test("runScript with a bash that cannot start gives status null and the cause", () => {
	const result = runScript(join(tmpdir(), "no-such-bash-here"), "x.sh", { cwd: tmpdir(), env: { ...process.env }, timeoutMs: 1000 });
	assert.equal(result.status, null);
	assert.equal(result.timedOut, false);
	assert.match(result.stderrTail, /ENOENT/);
});
