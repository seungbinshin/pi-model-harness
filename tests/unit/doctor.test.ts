// Unit tests of the version checks of scripts/doctor.mjs. The import must not run the checks. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeVersionOk, pythonVersionOk } from "../../scripts/doctor.mjs";

test("nodeVersionOk is true for Node.js 22.19.0 and later", () => {
	for (const version of ["22.19.0", "22.20.1", "24.1.0"]) assert.equal(nodeVersionOk(version), true, version);
	for (const version of ["22.18.9", "20.11.0"]) assert.equal(nodeVersionOk(version), false, version);
});

test('pythonVersionOk is true when the text has "Python 3.12" or later', () => {
	for (const text of ["Python 3.12.4", "Python 3.13.0"]) assert.equal(pythonVersionOk(text), true, text);
	for (const text of ["Python 3.11.9", "Python 2.7.18", ""]) assert.equal(pythonVersionOk(text), false, JSON.stringify(text));
});
