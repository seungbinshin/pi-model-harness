// Unit tests of eval/lib/tasks.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { copyArtifacts, parseArtifactList, parseScore, selectTasks } from "../../eval/lib/tasks.mjs";

const dirs: string[] = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
});
const tempDir = () => {
	const dir = mkdtempSync(join(tmpdir(), "eval-tasks-"));
	dirs.push(dir);
	return dir;
};

const all = ["a", "b-1", "b-2", "c"];

test("selectTasks: a pattern that ends with * is a prefix, in the order of the patterns", () => {
	assert.deepEqual(selectTasks(all, ["b-*", "a"]), ["b-1", "b-2", "a"]);
	assert.deepEqual(selectTasks(all, ["*"]), all);
});

test("selectTasks: a repeated task is kept one time, and a name without * passes as it is", () => {
	assert.deepEqual(selectTasks(all, ["a", "a"]), ["a"]);
	assert.deepEqual(selectTasks(all, ["b-*", "b-2"]), ["b-1", "b-2"]);
	assert.deepEqual(selectTasks(all, ["zz"]), ["zz"]);
});

test("selectTasks: a prefix with no match and a * in another place are errors", () => {
	assert.throws(() => selectTasks(all, ["x*"]), /no task matches x\*/);
	assert.throws(() => selectTasks(all, ["a*b"]), /at the end only/);
	assert.throws(() => selectTasks(all, ["*a"]), /at the end only/);
});

test("parseScore: passed/total on the first line", () => {
	assert.deepEqual(parseScore("7/10\n"), { passed: 7, total: 10 });
	assert.deepEqual(parseScore(" 3 / 4 "), { passed: 3, total: 4 });
	assert.deepEqual(parseScore("0/5"), { passed: 0, total: 5 });
	assert.deepEqual(parseScore("7/10\nextra"), { passed: 7, total: 10 });
});

test("parseScore: a text that is not a score gives null", () => {
	for (const text of ["5/0", "6/5", "x", "", "1/2/3", "-1/2", "1.5/2"]) assert.equal(parseScore(text), null, JSON.stringify(text));
});

test("parseArtifactList: one relative path for each line; blank lines and comments are ignored", () => {
	assert.deepEqual(parseArtifactList("index.html\n# c\n\nout/a.png\r\n"), ["index.html", "out/a.png"]);
	assert.deepEqual(parseArtifactList(""), []);
});

test("parseArtifactList: a path that can leave the work directory is an error that names the line", () => {
	for (const line of ["../x", "/abs", "a\\b", "C:/x", "a/./b", "a//b", "a/../b", "a/"]) {
		assert.throws(() => parseArtifactList(`index.html\n${line}\n`), (error: Error) => error.message.includes(`"${line}"`) && /relative path inside the work directory/.test(error.message), line);
	}
});

test("parseArtifactList: more than 20 paths is an error", () => {
	assert.equal(parseArtifactList(Array.from({ length: 20 }, (_, i) => `f${i}.txt`).join("\n")).length, 20);
	assert.throws(() => parseArtifactList(Array.from({ length: 21 }, (_, i) => `f${i}.txt`).join("\n")), /20 paths at most/);
});

test("copyArtifacts: copies the regular files, with their directories", () => {
	const work = tempDir();
	const dest = join(tempDir(), "kept");
	mkdirSync(join(work, "out"));
	writeFileSync(join(work, "index.html"), "<p>42</p>");
	writeFileSync(join(work, "out", "a.txt"), "a");
	assert.equal(copyArtifacts(work, dest, ["index.html", "out/a.txt"]), 2);
	assert.equal(readFileSync(join(dest, "index.html"), "utf8"), "<p>42</p>");
	assert.equal(readFileSync(join(dest, "out", "a.txt"), "utf8"), "a");
});

test("copyArtifacts: a missing path, a directory, a symbolic link and a file over the size limit are not copied", () => {
	const work = tempDir();
	const dest = join(tempDir(), "kept");
	const secret = join(tempDir(), "secret.txt");
	writeFileSync(secret, "secret");
	mkdirSync(join(work, "dir"));
	writeFileSync(join(work, "big.txt"), "x".repeat(11));
	writeFileSync(join(work, "small.txt"), "x".repeat(10));
	let linked = true;
	try {
		symlinkSync(secret, join(work, "link.txt"));
		symlinkSync(dirname(secret), join(work, "linkdir"), "dir");
	} catch {
		linked = false; // Windows without the right to make links
	}
	// linkdir/secret.txt is a regular file, but its directory is a link that leaves the work directory.
	assert.equal(copyArtifacts(work, dest, ["none.txt", "dir", "link.txt", "linkdir/secret.txt", "big.txt", "small.txt"], { maxBytes: 10 }), 1);
	assert.equal(existsSync(join(dest, "small.txt")), true);
	assert.equal(existsSync(join(dest, "big.txt")), false);
	assert.equal(existsSync(join(dest, "dir")), false);
	if (linked) assert.equal(existsSync(join(dest, "link.txt")), false);
	if (linked) assert.equal(existsSync(join(dest, "linkdir")), false);
});

test("copyArtifacts: no file to copy makes no directory and gives 0", () => {
	const work = tempDir();
	const dest = join(tempDir(), "kept");
	assert.equal(copyArtifacts(work, dest, ["none.txt"]), 0);
	assert.equal(existsSync(dest), false);
});
