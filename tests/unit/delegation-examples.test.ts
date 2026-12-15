// Unit tests of the delegation examples: the agent definitions, the prompt template, and the demo project with its reference solution.
// Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fanoutPrompt, parseAgent } from "../../scripts/lib/delegation.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const examples = join(root, "examples");
const demo = join(examples, "delegation");
const TASKS = ["slug", "clamp", "chunk"];

const agent = (name: string) => parseAgent(readFileSync(join(examples, "agents", `${name}.md`), "utf8"));

test("example agents: each definition has a name, a description and a model line with an example id", () => {
	const files = readdirSync(join(examples, "agents")).filter((f) => f.endsWith(".md")).sort();
	assert.deepEqual(files, ["scout.md", "vision.md", "worker.md"]);
	for (const file of files) {
		const parsed = agent(file.replace(/\.md$/, ""));
		assert.ok(!("problem" in parsed), `${file}: ${"problem" in parsed ? parsed.problem : ""}`);
		if ("problem" in parsed) continue;
		assert.equal(parsed.name, file.replace(/\.md$/, ""));
		assert.match(parsed.model ?? "", /^internal\/(small|vision|llm)-latest$/);
		assert.ok(parsed.prompt.trim().length > 0);
	}
});

test("example agents: the worker has the default tools, and the other agents cannot change files", () => {
	const worker = agent("worker");
	const scout = agent("scout");
	const vision = agent("vision");
	assert.ok(!("problem" in worker) && !("problem" in scout) && !("problem" in vision));
	if ("problem" in worker || "problem" in scout || "problem" in vision) return;
	assert.equal(worker.tools, undefined);
	assert.equal(worker.model, "internal/llm-latest");
	for (const readOnly of [scout, vision]) for (const tool of ["bash", "edit", "write"]) assert.ok(!readOnly.tools?.includes(tool));
});

test("fanout template: the prompt has the goal, names the agent worker and the parallel mode, and has no front matter", () => {
	const template = readFileSync(join(examples, "prompts", "fanout.md"), "utf8");
	assert.match(template, /^---\ndescription: .+\n/);
	const prompt = fanoutPrompt(template, "Do the three tasks in TASKS.md.");
	assert.ok(!prompt.startsWith("---"));
	assert.ok(!prompt.includes("$@"));
	assert.match(prompt, /^Goal: Do the three tasks in TASKS\.md\.$/m);
	assert.match(prompt, /call the subagent tool one time in parallel mode/);
	assert.match(prompt, /"worker"/);
	assert.match(prompt, /"tasks"/);
});

const runTest = (dir: string, name: string) => spawnSync(process.execPath, [join("test", `${name}.test.js`)], { cwd: dir, encoding: "utf8", timeout: 60000 });

test("demo project: each test file fails at the start, and passes with the reference solution", () => {
	const work = mkdtempSync(join(tmpdir(), "delegation-demo-"));
	cpSync(join(demo, "project"), work, { recursive: true });
	for (const name of TASKS) {
		const before = runTest(work, name);
		assert.notEqual(before.status, 0, `${name}: the test passes before the task is done`);
		assert.match(`${before.stdout}${before.stderr}`, /not implemented/);
	}
	cpSync(join(demo, "solution"), work, { recursive: true });
	for (const name of TASKS) {
		const after = runTest(work, name);
		assert.equal(after.status, 0, `${name}: ${after.stdout}${after.stderr}`);
	}
});

test("demo project: one solved task does not make the tests of the other tasks pass", () => {
	for (const solved of TASKS) {
		const work = mkdtempSync(join(tmpdir(), "delegation-demo-"));
		cpSync(join(demo, "project"), work, { recursive: true });
		cpSync(join(demo, "solution", "src", `${solved}.js`), join(work, "src", `${solved}.js`));
		for (const name of TASKS) assert.equal(runTest(work, name).status === 0, name === solved, `${solved} solved, test ${name}`);
	}
});

test("demo project: TASKS.md names the file and the check of each task, and the solution has the same files as src", () => {
	const tasks = readFileSync(join(demo, "project", "TASKS.md"), "utf8");
	for (const name of TASKS) {
		assert.ok(tasks.includes(`src/${name}.js`), `src/${name}.js`);
		assert.ok(tasks.includes(`node test/${name}.test.js`), `node test/${name}.test.js`);
	}
	const list = (dir: string) => readdirSync(dir).sort();
	assert.deepEqual(list(join(demo, "solution", "src")), list(join(demo, "project", "src")));
	assert.deepEqual(list(join(demo, "project", "test")), TASKS.map((name) => `${name}.test.js`).sort());
	assert.equal(JSON.parse(readFileSync(join(demo, "project", "package.json"), "utf8")).type, "commonjs");
});
