#!/usr/bin/env node
// Report of evaluation runs. It reads every record (*.jsonl, not *.events.jsonl, and no file of a kept <task>-<n>.artifacts directory)
// under the results directory, and prints one table for each model + variant (medians; a missing figure is "-") and, for each variant that is not the baseline,
// the decision: adopt, do not adopt, or no decision, with the reason.
// Comparable runs with no request errors or repair failures: adopt if success is not lower and the token or turn median is lower.
//
// Usage: node eval/report.mjs <results dir> [--baseline <variant>] [--format md|json] [--out <file>]
//   --baseline <variant>   the variant to compare with. Default: default
//   --format md|json       Markdown tables, or { "summaries": [...], "decisions": [...] }. Default: md
//   --out <file>           write the report to this file. Default: standard output
// Exit status: 0, or 2 for a usage problem or a directory with no record.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { decisions, summarize, toMarkdown } from "./lib/stats.mjs";

function fail(message) {
	console.error(`eval/report.mjs: ${message}`);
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
	if (["--baseline", "--format", "--out"].includes(a)) {
		if (i + 1 >= argv.length) fail(`${a} needs a value. See --help.`);
		opt[a] = argv[++i];
	} else if (a.startsWith("-")) fail(`unknown option ${a}. See --help.`);
	else positional.push(a);
}
if (positional.length !== 1) fail("give one results directory. See --help.");
const format = opt["--format"] ?? "md";
if (format !== "md" && format !== "json") fail('--format must be "md" or "json".');
const baseline = opt["--baseline"] ?? "default";
const dir = resolvePath(positional[0]);

function* recordFiles(path) {
	for (const name of readdirSync(path).sort()) {
		const file = join(path, name);
		if (statSync(file).isDirectory()) {
			// The files of a kept artifacts directory are model output, not records.
			if (!name.endsWith(".artifacts")) yield* recordFiles(file);
		} else if (name.endsWith(".jsonl") && !name.endsWith(".events.jsonl")) yield file;
	}
}

let files;
try {
	files = [...recordFiles(dir)];
} catch (error) {
	fail(`the results directory ${dir} cannot be read (${error.code ?? error.message}).`);
}
const records = [];
for (const file of files) {
	for (const line of readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean)) {
		let record;
		try {
			record = JSON.parse(line);
		} catch {
			console.error(`warning: ${file}: a line is not JSON. It is not used.`);
			continue;
		}
		if (record?.schema !== 1 || typeof record.task !== "string" || typeof record.model !== "string" || typeof record.variant !== "string") {
			console.error(`warning: ${file}: a line is not a record of schema 1. It is not used.`);
			continue;
		}
		records.push(record);
	}
}
if (records.length === 0) fail(`no record in ${dir}. Run eval/run.mjs first.`);

const summaries = summarize(records);
const text = format === "json" ? `${JSON.stringify({ summaries, decisions: decisions(summaries, baseline) }, null, 2)}\n` : toMarkdown(summaries, { baseline });
if (opt["--out"]) writeFileSync(resolvePath(opt["--out"]), text);
else process.stdout.write(text);
