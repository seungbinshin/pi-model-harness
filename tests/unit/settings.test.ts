// Unit tests of scripts/lib/settings.mjs: the home directory in a path, a settings file, and the text that tool output must hide.
// Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expandHome, hideSecrets, readSettings, secretsOf } from "../../scripts/lib/settings.mjs";

const decode = (bytes: Uint8Array) => Buffer.from(bytes).toString("utf8");
const sameText = (value: string) => value;

test("expandHome: ~ and ~/x start at the home directory, other paths stay", () => {
	assert.equal(expandHome("~"), homedir());
	assert.equal(expandHome("~/a/b"), join(homedir(), "a/b"));
	assert.equal(expandHome("/tmp/x"), "/tmp/x");
	assert.equal(expandHome("~user/x"), "~user/x");
});

test("readSettings: missing file, valid JSON, and JSON with an error", () => {
	const dir = mkdtempSync(join(tmpdir(), "settings-test-"));
	assert.deepEqual(readSettings(join(dir, "none.json"), decode), { missing: true });
	writeFileSync(join(dir, "good.json"), '{"a": 1}');
	assert.deepEqual(readSettings(join(dir, "good.json"), decode), { value: { a: 1 } });
	writeFileSync(join(dir, "bad.json"), '{"apiKey": "secret-value" "x"}');
	const bad = readSettings(join(dir, "bad.json"), decode);
	assert.ok(typeof bad.problem === "string" && bad.problem.startsWith("not valid JSON"));
	// The message of JSON.parse can show a part of the file. A message with a quote character is not shown.
	assert.ok(!String(bad.problem).includes("secret-value"));
});

test("secretsOf: the API key, the header values and the parts of the endpoint address, longest first", () => {
	const secrets = secretsOf({ apiKey: "key-12345", headers: { "x-team": "team-secret", n: 5 }, baseUrl: "https://user:pw@llm.example.internal:8443/v1" }, sameText);
	for (const text of ["key-12345", "team-secret", "https://user:pw@llm.example.internal:8443", "user:pw@llm.example.internal:8443", "llm.example.internal"]) assert.ok(secrets.includes(text), text);
	assert.deepEqual([...secrets].sort((a, b) => b.length - a.length), secrets);
	// A short value is not a secret: hiding it would remove common text.
	assert.deepEqual(secretsOf({ apiKey: "abc" }, sameText), []);
});

test("secretsOf: an environment reference is read through envRef", () => {
	assert.deepEqual(secretsOf({ apiKey: "$TEAM_KEY" }, (value: string) => (value === "$TEAM_KEY" ? "value-from-env" : value)), ["value-from-env"]);
});

test("hideSecrets: every secret in the text becomes <hidden>", () => {
	const secrets = ["https://llm.example.internal", "llm.example.internal", "key-12345"];
	assert.equal(hideSecrets("fetch https://llm.example.internal/v1 failed with key-12345 at llm.example.internal", secrets), "fetch <hidden>/v1 failed with <hidden> at <hidden>");
	assert.equal(hideSecrets("no secret here", secrets), "no secret here");
	assert.equal(hideSecrets("text", []), "text");
});
