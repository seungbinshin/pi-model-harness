#!/usr/bin/env node
// Blind pair comparison of the kept artifacts (eval/run.mjs --keep-artifacts) of two variants of one model, for a person.
// A figure cannot grade a design. This tool shows the results of the two variants for the same task and the same run number
// side by side. The side of a variant is random for each pair, and the page has no name and no path of a variant.
// The key file has the side of each pair: do not open it before the choices are saved.
//
// Usage:
//   node eval/compare.mjs <results dir> --model <id> --a <variant> --b <variant> [options]
//       writes compare.html (open it in a browser) and compare-key.json
//   node eval/compare.mjs --score <compare-choices.json> --key <compare-key.json> [--format md|json]
//       counts the choices that the page saved, for each task and each variant, and gives the p value of the sign test
//
//   --model <id>         the model of the runs, as the records have it
//   --a, --b <variant>   the two variants, as the records have them. Usual: --a default --b current
//   --tasks <a,b*>       tasks to show. An id that ends with * is a prefix. Default: every task that has kept artifacts in the two variants
//   --seed <n>           the seed of the random sequence and the random sides. Default: a random number. The key file has it.
//   --out <dir>          Default: <results dir>/compare-<model>-<a>-vs-<b>
//   --tasks-dir <dir>    task set: the page shows prompt.md of each task when it is there. Default: eval/bench/tasks of this repository
//   --format md|json     the form of the count. Default: md
// A pair is one task and one run number that the two variants have from runs with --keep-artifacts. A run in which the model
// wrote none of the listed files is in its pair with "No file.". When a variant has the same task and run number on more than
// one day, the last run is used.
// An .html file is shown in a frame that can run its script and cannot load a network address or another file. An image file is
// shown as an image. Another file is shown as text (the first 20,000 characters).
// The choices file: { "choices": { "p1": "left" | "right" | "same" } }. A pair without a choice is counted as "no choice".
// Exit status: 0, or 2 for a usage problem, no pair, or a choices file or key file that cannot be used.
import { createHash, randomInt } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { assignSides, mulberry32, pairRuns, renderPage, scoreChoices } from "./lib/compare.mjs";
import { selectTasks } from "./lib/tasks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEXT_LIMIT = 20000;
const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };

function fail(message) {
	console.error(`eval/compare.mjs: ${message}`);
	process.exit(2);
}

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
	console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
	process.exit(0);
}
/** @type {Record<string, string>} */
const opt = {};
const positional = [];
for (let i = 0; i < argv.length; i++) {
	const a = argv[i];
	if (["--model", "--a", "--b", "--tasks", "--seed", "--out", "--tasks-dir", "--score", "--key", "--format"].includes(a)) {
		if (i + 1 >= argv.length) fail(`${a} needs a value. See --help.`);
		opt[a] = argv[++i];
	} else if (a.startsWith("-")) fail(`unknown option ${a}. See --help.`);
	else positional.push(a);
}
const format = opt["--format"] ?? "md";
if (format !== "md" && format !== "json") fail('--format must be "md" or "json".');

function readJson(file, what) {
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		fail(`the ${what} ${file} cannot be read (${error.code ?? error.message}).`);
	}
	try {
		return JSON.parse(text);
	} catch {
		fail(`the ${what} ${file} is not JSON.`);
	}
}
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// The count of the choices.
if (opt["--score"] !== undefined || opt["--key"] !== undefined) {
	if (opt["--score"] === undefined || opt["--key"] === undefined) fail("--score and --key go together: give the choices file and the key file. See --help.");
	if (positional.length > 0) fail("with --score, do not give a results directory. See --help.");
	const key = readJson(resolvePath(opt["--key"]), "key file");
	if (!isObject(key) || key.schema !== 1 || !Array.isArray(key.pairs) || !key.pairs.every((p) => isObject(p) && typeof p.id === "string" && typeof p.task === "string" && (p.left === "a" || p.left === "b")))
		fail(`${opt["--key"]} is not a key file of eval/compare.mjs.`);
	const saved = readJson(resolvePath(opt["--score"]), "choices file");
	if (!isObject(saved) || !isObject(saved.choices)) fail(`${opt["--score"]} is not a choices file: it needs { "choices": { "p1": "left" | "right" | "same" } }.`);
	let result;
	try {
		result = scoreChoices(key, saved.choices);
	} catch (error) {
		fail(`${opt["--score"]}: ${error.message}. The choices file and the key file must be from the same page.`);
	}
	if (format === "json") console.log(JSON.stringify({ model: key.model, a: key.a, b: key.b, ...result }, null, 2));
	else {
		const row = (name, c) => `| ${name} | ${c.pairs} | ${c.a} | ${c.b} | ${c.same} | ${c.undecided} |`;
		const decided = result.total.a + result.total.b;
		console.log(
			[
				`Model ${key.model}. Blind pair comparison of ${key.a} and ${key.b}.`,
				"",
				`| Task | Pairs | ${key.a} better | ${key.b} better | Same | No choice |`,
				"| --- | ---: | ---: | ---: | ---: | ---: |",
				...result.rows.map((r) => row(r.task, r)),
				row("Total", result.total),
				"",
				`Sign test (two-sided) on the ${decided} pair(s) with a better side: p = ${result.p.toFixed(3)}`,
				"A p value below 0.05 is the usual limit to say that the difference is not chance. 5 pairs or fewer cannot go below it.",
			].join("\n"),
		);
	}
	process.exit(0);
}

// The page and the key.
if (positional.length !== 1) fail("give one results directory. See --help.");
for (const name of ["--model", "--a", "--b"]) if (opt[name] === undefined) fail(`${name} is necessary. See --help.`);
const model = opt["--model"];
const variantA = opt["--a"];
const variantB = opt["--b"];
if (variantA === variantB) fail("--a and --b must be two different variants.");
let seed;
if (opt["--seed"] === undefined) seed = randomInt(2 ** 31);
else {
	seed = Number(opt["--seed"]);
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail("--seed must be an integer from 0 to 4294967295.");
}
const results = resolvePath(positional[0]);
const safe = (name) => name.replace(/[/\\:]/g, "_");
const outDir = resolvePath(opt["--out"] ?? join(results, `compare-${safe(model)}-${safe(variantA)}-vs-${safe(variantB)}`));
const tasksDir = resolvePath(opt["--tasks-dir"] ?? join(root, "eval", "bench", "tasks"));

const isDirectory = (path) => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};
function* recordFiles(path) {
	for (const name of readdirSync(path).sort()) {
		const file = join(path, name);
		if (statSync(file).isDirectory()) {
			if (!name.endsWith(".artifacts")) yield* recordFiles(file);
		} else if (name.endsWith(".jsonl") && !name.endsWith(".events.jsonl")) yield file;
	}
}

// variant -> "task\0n" -> the last run with kept artifacts
const runs = { [variantA]: new Map(), [variantB]: new Map() };
let files;
try {
	files = [...recordFiles(results)];
} catch (error) {
	fail(`the results directory ${results} cannot be read (${error.code ?? error.message}).`);
}
for (const file of files) {
	let record;
	try {
		record = JSON.parse(readFileSync(file, "utf8").split(/\r?\n/)[0]);
	} catch {
		continue;
	}
	if (record?.schema !== 1 || record.model !== model || typeof record.task !== "string" || !Number.isInteger(record.n) || !Object.hasOwn(runs, record.variant)) continue;
	// "artifacts" is a number when the run was made with --keep-artifacts on a task with artifacts.txt. It is 0 when the model
	// wrote none of the listed files: then there is no directory, and the pair shows "No file." for this side.
	if (!Number.isInteger(record.artifacts)) continue;
	const dir = `${file.slice(0, -".jsonl".length)}.artifacts`;
	const id = `${record.task}\u0000${record.n}`;
	const earlier = runs[record.variant].get(id);
	const startedAt = String(record.startedAt ?? "");
	if (!earlier || startedAt >= earlier.startedAt) runs[record.variant].set(id, { task: record.task, n: record.n, dir, startedAt });
}
for (const variant of [variantA, variantB])
	if (runs[variant].size === 0) fail(`no run of model ${model}, variant ${variant} with kept artifacts in ${results}. Run eval/run.mjs with --keep-artifacts on tasks that have artifacts.txt.`);
let pairs = pairRuns([...runs[variantA].values()], [...runs[variantB].values()]);
if (opt["--tasks"]) {
	let selected;
	try {
		selected = new Set(selectTasks([...new Set(pairs.map((p) => p.task))].sort(), opt["--tasks"].split(",").map((t) => t.trim()).filter(Boolean)));
	} catch (error) {
		fail(`${error.message} in the pairs of ${variantA} and ${variantB}.`);
	}
	pairs = pairs.filter((p) => selected.has(p.task));
}
if (pairs.length === 0) fail(`${variantA} and ${variantB} have no task and run number in common with kept artifacts.`);

function* artifactFiles(dir, prefix = "") {
	for (const name of readdirSync(dir).sort()) {
		const path = join(dir, name);
		const info = lstatSync(path);
		if (info.isDirectory()) yield* artifactFiles(path, `${prefix}${name}/`);
		else if (info.isFile()) yield { name: `${prefix}${name}`, path, bytes: info.size };
	}
}
function shown(file) {
	const ext = extname(file.name).toLowerCase();
	const data = readFileSync(file.path);
	if (ext === ".html" || ext === ".htm") return { name: file.name, kind: "html", content: data.toString("utf8") };
	if (ext in IMAGE_TYPES) return { name: file.name, kind: "image", content: `data:${IMAGE_TYPES[ext]};base64,${data.toString("base64")}` };
	if (data.subarray(0, 8000).includes(0)) return { name: file.name, kind: "text", content: `(a binary file, ${file.bytes} bytes)` };
	const text = data.toString("utf8");
	return { name: file.name, kind: "text", content: text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}\n... (the first ${TEXT_LIMIT} of ${text.length} characters)` : text };
}
const filesOf = (dir) => (isDirectory(dir) ? [...artifactFiles(dir)].map(shown) : []);
const prompts = new Map();
const promptOf = (task) => {
	if (!prompts.has(task)) {
		const file = join(tasksDir, task, "prompt.md");
		prompts.set(task, existsSync(file) ? readFileSync(file, "utf8").trim() : "");
	}
	return prompts.get(task);
};

const sided = assignSides(pairs, mulberry32(seed));
const key = { schema: 1, model, a: variantA, b: variantB, seed, pairs: sided.map(({ id, task, n, left }) => ({ id, task, n, left })) };
const keyText = `${JSON.stringify(key, null, 2)}\n`;
const html = renderPage({
	title: `Blind comparison: ${model}`,
	pageId: createHash("sha256").update(keyText).digest("hex").slice(0, 16),
	pairs: sided.map((pair) => ({ id: pair.id, task: pair.task, prompt: promptOf(pair.task), left: filesOf(pair.left === "a" ? pair.a : pair.b), right: filesOf(pair.left === "a" ? pair.b : pair.a) })),
});
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "compare.html"), html);
writeFileSync(join(outDir, "compare-key.json"), keyText);
const tasksShown = new Set(pairs.map((p) => p.task)).size;
console.log(
	[
		`${pairs.length} pair(s) of ${tasksShown} task(s), seed ${seed}`,
		`page: ${join(outDir, "compare.html")}`,
		`key:  ${join(outDir, "compare-key.json")}  (do not open it before the choices are saved)`,
		`Open the page in a browser, select a side for each pair, save the choices, then:`,
		`  node eval/compare.mjs --score <compare-choices.json> --key ${join(outDir, "compare-key.json")}`,
	].join("\n"),
);
process.exit(0);
