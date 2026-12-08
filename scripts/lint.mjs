// Static checks without dependencies: every .mjs and .ts file must parse, every .json file must be valid JSON.
// Usage: node scripts/lint.mjs
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = ["extensions", "profiles", "examples", "scripts", "eval", "tests"];
// Files that the tests and the evaluation runner make at run time.
const SKIP = ["eval/results", "tests/work", "tests/sessions", "tests/fixtures/agent/extensions", "tests/fixtures/agent/skills", "tests/fixtures/agent/sessions"];

function* walk(dir) {
	for (const name of readdirSync(dir).sort()) {
		const path = join(dir, name);
		const rel = relative(root, path).split("\\").join("/");
		if (name === "node_modules" || SKIP.includes(rel)) continue;
		if (statSync(path).isDirectory()) yield* walk(path);
		else yield path;
	}
}

const files = [join(root, "package.json"), ...DIRS.filter((d) => existsSync(join(root, d))).flatMap((d) => [...walk(join(root, d))])];
const problems = [];
let checked = 0;
for (const file of files) {
	const ext = extname(file);
	if (ext === ".json") {
		checked++;
		try {
			JSON.parse(readFileSync(file, "utf8"));
		} catch (error) {
			problems.push(`${relative(root, file)}: ${error.message}`);
		}
	} else if (ext === ".mjs" || ext === ".ts") {
		checked++;
		const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
		if (result.status !== 0) problems.push(`${relative(root, file)}: ${(result.stderr || result.stdout).trim().split("\n").slice(0, 6).join("\n  ")}`);
	}
}

for (const problem of problems) console.error(`FAIL  ${problem}`);
console.log(`${checked} files checked, ${problems.length} with problems`);
process.exit(problems.length ? 1 : 0);
