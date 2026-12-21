// Unit tests of profile.ts. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkAliases, checkConfig, checkProfile, decodeText, FILE_NOT_USED, loadProfiles, matchProfile, normalizeModelName } from "../../extensions/model-harness/profile.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const valid = { id: "a", match: ["a"] };

const dirs: string[] = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
});

/** A new temporary directory with these files. A value that is not text is written as JSON. */
function filesIn(files: Record<string, unknown>): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-model-harness-unit-"));
	dirs.push(dir);
	for (const [name, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, name)), { recursive: true });
		writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content));
	}
	return dir;
}

test("decodeText reads UTF-8 text, with or without a byte order mark", () => {
	const text = '{"provider":"internal","note":"\uD55C\uAE00"}';
	assert.equal(decodeText(Buffer.from(text, "utf8")), text);
	assert.equal(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, "utf8")])), text);
});

test("decodeText reads UTF-16 text with a byte order mark, as Windows PowerShell writes it", () => {
	const text = '{"provider":"internal","note":"\uD55C\uAE00"}';
	const littleEndian = Buffer.from(text, "utf16le");
	assert.equal(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), littleEndian])), text);
	const bigEndian = Buffer.from(littleEndian).swap16();
	assert.equal(decodeText(Buffer.concat([Buffer.from([0xfe, 0xff]), bigEndian])), text);
});

test("normalizeModelName removes the organization, lowers the case and joins words with a hyphen", () => {
	assert.equal(normalizeModelName("moonshotai/Kimi K3.1-Pro"), "kimi-k3.1-pro");
	assert.equal(normalizeModelName("Qwen/Qwen3.6-35B-A3B"), "qwen3.6-35b-a3b");
	assert.equal(normalizeModelName("/srv/models/DeepSeek_V4.1_Flash"), "deepseek-v4.1-flash");
});

test("matchProfile selects the longest prefix", () => {
	const profiles = [{ id: "family", match: ["qwen3"] }, { id: "exact", match: ["qwen3.6-35b-a3b"] }];
	assert.equal(matchProfile(profiles, "Qwen/Qwen3.6-35B-A3B")?.id, "exact");
	assert.equal(matchProfile(profiles, "Qwen3-Embedding-8B")?.id, "family");
});

test("matchProfile accepts a prefix that is written with capital letters or spaces", () => {
	assert.equal(matchProfile([{ id: "kimi", match: ["Kimi K3.1"] }], "moonshotai/Kimi-K3.1-Pro")?.id, "kimi");
});

test("matchProfile gives no profile for an unknown name or no name", () => {
	assert.equal(matchProfile([{ id: "kimi", match: ["kimi"] }], "Mystery/Unknown-9"), undefined);
	assert.equal(matchProfile([{ id: "kimi", match: ["kimi"] }], undefined), undefined);
});

test("checkProfile accepts a profile that uses every field correctly", () => {
	const found = checkProfile({
		...valid,
		kind: "chat",
		notes: ["text"],
		model: { contextWindow: 1000 },
		thinkingLevel: "high",
		tools: { enable: ["parallel_execute"], disable: [] },
		prompt: "p",
		subagentPrompt: "s",
		request: { tool_choice: "auto" },
		budget: { softTurns: 3, hardTurns: 6 },
		repair: { toolCallAsText: 1, emptyResponse: 0 },
		env: { HEXAHARNESS_PROFILE: "guided" },
	});
	assert.deepEqual(found, { errors: [], warnings: [] });
});

test("checkProfile reports a file that is not one object, or has no id or match", () => {
	assert.equal(checkProfile([]).errors.length, 1);
	assert.match(checkProfile({ match: ["a"] }).errors.join(), /"id"/);
	assert.match(checkProfile({ id: "a" }).errors.join(), /"match"/);
	assert.match(checkProfile({ id: "a", match: "a" }).errors.join(), /"match"/);
});

test("checkProfile reports a value of the wrong type as an error", () => {
	assert.match(checkProfile({ ...valid, thinkingLevel: "ultra" }).errors.join(), /"thinkingLevel"/);
	assert.match(checkProfile({ ...valid, kind: "image" }).errors.join(), /"kind"/);
	assert.match(checkProfile({ ...valid, tools: { enable: "bash" } }).errors.join(), /"tools.enable"/);
	assert.match(checkProfile({ ...valid, prompt: ["a"] }).errors.join(), /"prompt"/);
	assert.match(checkProfile({ ...valid, request: "x" }).errors.join(), /"request"/);
	assert.match(checkProfile({ ...valid, budget: { softTurns: 0 } }).errors.join(), /"budget.softTurns"/);
	assert.match(checkProfile({ ...valid, repair: { toolCallAsText: -1 } }).errors.join(), /"repair.toolCallAsText"/);
	assert.match(checkProfile({ ...valid, env: { A: 1 } }).errors.join(), /"env"/);
});

test("checkProfile reports an unknown field as a warning, because a wrong spelling has no effect", () => {
	const found = checkProfile({ ...valid, thinkinglevel: "low", budget: { softturns: 3 } });
	assert.deepEqual(found.errors, []);
	assert.match(found.warnings.join(), /"thinkinglevel"/);
	assert.match(found.warnings.join(), /"budget.softturns"/);
});

test("checkProfile warns when the hard turn limit is not larger than the soft turn limit", () => {
	assert.match(checkProfile({ ...valid, budget: { softTurns: 5, hardTurns: 5 } }).warnings.join(), /hardTurns/);
});

test("checkConfig accepts the example configuration", () => {
	const example = JSON.parse(readFileSync(join(root, "examples", "config.example.json"), "utf8"));
	assert.deepEqual(checkConfig(example), { errors: [], warnings: [] });
});

test("checkConfig reports a missing provider or base URL, and a base URL without http", () => {
	assert.match(checkConfig({ baseUrl: "http://a/v1" }).errors.join(), /"provider"/);
	assert.match(checkConfig({ provider: "internal" }).errors.join(), /"baseUrl"/);
	assert.match(checkConfig({ provider: "internal", baseUrl: "llm.internal/v1" }).errors.join(), /"baseUrl"/);
});

test("checkConfig reports wrong types as errors and unknown fields as warnings", () => {
	const base = { provider: "internal", baseUrl: "http://a/v1" };
	assert.match(checkConfig({ ...base, models: { a: 5 } }).errors.join(), /"models.a"/);
	assert.match(checkConfig({ ...base, headers: { a: 1 } }).errors.join(), /"headers"/);
	assert.match(checkConfig({ ...base, discoveryTimeoutMs: "3000" }).errors.join(), /"discoveryTimeoutMs"/);
	assert.match(checkConfig({ ...base, baseURL: "x" }).warnings.join(), /"baseURL"/);
});

test("checkConfig accepts request fields to drop for the endpoint and for one served id", () => {
	const base = { provider: "internal", baseUrl: "http://a/v1" };
	assert.deepEqual(checkConfig({ ...base, dropRequestFields: ["store"], models: { a: { dropRequestFields: ["top_k"] } } }), { errors: [], warnings: [] });
	assert.match(checkConfig({ ...base, dropRequestFields: "store" }).errors.join(), /"dropRequestFields"/);
	assert.match(checkConfig({ ...base, models: { a: { dropRequestFields: "top_k" } } }).errors.join(), /"models.a.dropRequestFields"/);
});

test("checkAliases accepts a map of text values only", () => {
	assert.deepEqual(checkAliases({ "big-latest": "Kimi-K3.1-Pro" }), { errors: [], warnings: [] });
	assert.equal(checkAliases(["a"]).errors.length, 1);
	assert.match(checkAliases({ a: 1 }).errors.join(), /"a"/);
});

test("every bundled profile and example file has no error and no warning", () => {
	const dir = join(root, "profiles");
	const ids = new Set<string>();
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
		const profile = JSON.parse(readFileSync(join(dir, file), "utf8"));
		assert.deepEqual(checkProfile(profile), { errors: [], warnings: [] }, file);
		assert.equal(`${profile.id}.json`, file, "the file name is the profile id");
		assert.ok(!ids.has(profile.id));
		ids.add(profile.id);
	}
	assert.ok(ids.has("_default"));
	const aliases = JSON.parse(readFileSync(join(root, "examples", "aliases.example.json"), "utf8"));
	assert.deepEqual(checkAliases(aliases), { errors: [], warnings: [] });
});

test("loadProfiles: a later directory replaces a profile with the same id", () => {
	const dirA = filesIn({ "x.json": { id: "x", match: ["x"], prompt: "Text A" } });
	const dirB = filesIn({ "x.json": { id: "x", match: ["x"], prompt: "Text B" } });
	const problems: string[] = [];
	assert.equal(loadProfiles([dirA, dirB], problems).find((p) => p.id === "x")?.prompt, "Text B");
	assert.deepEqual(problems, []);
	// A directory that is not there is skipped.
	assert.deepEqual(loadProfiles([join(dirA, "none"), dirA], problems).map((p) => p.prompt), ["Text A"]);
	assert.deepEqual(problems, []);
});

test("loadProfiles: a file that is not valid JSON is skipped, and the other files load", () => {
	const dir = filesIn({ "broken.json": '{ "id": ', "good.json": { id: "good", match: ["good"] } });
	const problems: string[] = [];
	assert.deepEqual(loadProfiles([dir], problems).map((p) => p.id), ["good"]);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /broken\.json/);
	assert.match(problems[0], /not valid JSON/);
});

test("loadProfiles: a prompt that names an .md file becomes the text of that file", () => {
	const dir = filesIn({
		"p.json": { id: "p", match: ["p"], prompt: "prompts/p.md", subagentPrompt: "prompts/SUB.MD" },
		"prompts/p.md": "\uFEFFLine one.\r\nLine two.\r\n", // a byte order mark and CRLF line ends, as Windows tools can write them
		"prompts/SUB.MD": "Sub text.\n",
		"r.json": { id: "r", match: ["r"], prompt: "prompts/with space.md" }, // a path can have spaces
		"prompts/with space.md": "Spaced.\n",
	});
	writeFileSync(join(dir, "q.json"), JSON.stringify({ id: "q", match: ["q"], prompt: join(dir, "prompts", "p.md") }));
	const problems: string[] = [];
	const loaded = loadProfiles([dir], problems);
	const p = loaded.find((profile) => profile.id === "p");
	assert.equal(p?.prompt, "Line one.\nLine two.");
	assert.equal(p?.subagentPrompt, "Sub text.");
	assert.equal(loaded.find((profile) => profile.id === "q")?.prompt, "Line one.\nLine two.");
	assert.equal(loaded.find((profile) => profile.id === "r")?.prompt, "Spaced.");
	assert.deepEqual(problems, []);
});

test("loadProfiles: a prompt file that is not there or is empty makes the profile file not used", () => {
	const dir = filesIn({
		"missing.json": { id: "missing", match: ["missing"], prompt: "prompts/none.md" },
		"empty.json": { id: "empty", match: ["empty"], prompt: "prompts/empty.md" },
		"prompts/empty.md": "  \r\n",
		// One line of text that ends in .md names a file. No file has this name.
		"sentence.json": { id: "sentence", match: ["sentence"], prompt: "Read the file README.md" },
	});
	const problems: string[] = [];
	assert.deepEqual(loadProfiles([dir], problems).map((p) => p.id), []);
	assert.equal(problems.length, 3, problems.join("\n"));
	for (const [file, value] of [["missing.json", "prompts/none.md"], ["empty.json", "prompts/empty.md"], ["sentence.json", "Read the file README.md"]]) {
		const problem = problems.find((p) => p.startsWith(join(dir, file))) ?? "";
		assert.match(problem, /"prompt"/, file);
		assert.ok(problem.includes(value), problem);
		assert.ok(problem.includes('Prompt text must not end in ".md"'), problem);
	}
	// The profile of an earlier directory stays when the later file with the same id is not used (a bundled profile stays).
	const earlier = filesIn({ "missing.json": { id: "missing", match: ["missing"], prompt: "Earlier prompt text." } });
	const again: string[] = [];
	assert.equal(loadProfiles([earlier, dir], again).find((p) => p.id === "missing")?.prompt, "Earlier prompt text.");
	assert.ok(again.some((p) => p.startsWith(join(dir, "missing.json")) && p.includes("prompts/none.md")), again.join("\n"));
});

test("loadProfiles: prompt text with a line break stays text when it ends in .md", () => {
	const dir = filesIn({ "b.json": { id: "b", match: ["b"], prompt: "Read the file\nREADME.md" } });
	const problems: string[] = [];
	assert.equal(loadProfiles([dir], problems).find((p) => p.id === "b")?.prompt, "Read the file\nREADME.md");
	assert.deepEqual(problems, []);
});

test("loadProfiles: a profile file that cannot be read gives a problem, and the other files load", () => {
	const dir = filesIn({ "good.json": { id: "good", match: ["good"] } });
	mkdirSync(join(dir, "dir.json")); // a directory whose name ends in .json
	const problems: string[] = [];
	assert.deepEqual(loadProfiles([dir], problems).map((p) => p.id), ["good"]);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /dir\.json/);
	assert.match(problems[0], /cannot be read/);
});

test("the bundled profiles load with no problem and their prompts are text", () => {
	const problems: string[] = [];
	const bundled = loadProfiles([join(root, "profiles")], problems);
	assert.deepEqual(problems, []);
	for (const profile of bundled) {
		assert.ok(typeof profile.prompt === "undefined" || (!/\.md$/i.test(profile.prompt) && profile.prompt.length > 20), profile.id);
	}
	assert.equal(matchProfile(bundled, "DeepSeek-V4.1-Flash-1017-batch")?.id, "deepseek-v4.1-flash-1017");
	assert.equal(matchProfile(bundled, "DeepSeek-V4.1-Flash")?.id, "deepseek-v4.1-flash-1017");
	assert.equal(matchProfile(bundled, "deepseek v4.1 flash 1217")?.id, "deepseek-v4.1-flash-1217");
	const flash = matchProfile(bundled, "/srv/models/DeepSeek_V4.1_Flash_1217-batch");
	assert.equal(flash?.id, "deepseek-v4.1-flash-1217");
	assert.ok(flash?.prompt?.includes("parallel_execute"));
	assert.equal(flash?.request?.parallel_tool_calls, false);
	assert.ok(flash?.tools?.enable?.includes("parallel_execute"));
	assert.deepEqual(flash?.repair, { toolCallAsText: 1, emptyResponse: 1 });
	assert.deepEqual(flash?.budget, { softTurns: 15, hardTurns: 40 });
	assert.equal(matchProfile(bundled, "Unknown-1"), undefined);
	assert.match(bundled.find((p) => p.id === "qwen4-35b-a3b")!.prompt!, /^Do one step at a time\. Read a file before you edit it\./);
});

test("loadProfiles: a problem of a file that is not used ends with FILE_NOT_USED, and a warning does not", () => {
	const dir = filesIn({ "warn.json": { id: "warn", match: ["warn"], colour: "red" }, "bad.json": { id: "bad" }, "broken.json": "{ " });
	const problems: string[] = [];
	const profiles = loadProfiles([dir], problems);
	assert.equal(FILE_NOT_USED, "The file is not used.");
	assert.deepEqual(profiles.map((p) => p.id), ["warn"]);
	const notUsed = problems.filter((p) => p.endsWith(FILE_NOT_USED));
	assert.ok(notUsed.some((p) => p.includes("bad.json")) && notUsed.some((p) => p.includes("broken.json")), problems.join("\n"));
	assert.ok(problems.some((p) => p.includes("warn.json") && p.includes('"colour"') && !p.endsWith(FILE_NOT_USED)), problems.join("\n"));
});
