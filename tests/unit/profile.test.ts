// Unit tests of the pure functions. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkAliases, checkConfig, checkProfile, decodeText, matchProfile, normalizeModelName, processState } from "../../extensions/model-harness/profile.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const valid = { id: "a", match: ["a"] };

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

test("processState gives depth 0 to the first pi process and depth 1 to a pi process that it starts", () => {
	const env: Record<string, string | undefined> = {};
	assert.equal(processState(env, {}).depth, 0);
	assert.equal(env.MODEL_HARNESS_DEPTH, "1"); // what a child process inherits
	assert.equal(processState({ ...env }, {}).depth, 1);
});

test("processState keeps the depth when pi loads the extension again in the same process", () => {
	const env: Record<string, string | undefined> = {};
	const store = {};
	const first = processState(env, store);
	const again = processState(env, store); // /new, /resume, /fork and /reload load the extension again
	assert.equal(again.depth, 0);
	assert.equal(again, first);
	assert.equal(env.MODEL_HARNESS_DEPTH, "1");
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
