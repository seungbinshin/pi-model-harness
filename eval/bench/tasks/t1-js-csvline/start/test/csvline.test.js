const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCsvLine, formatCsvLine } = require("../src/csvline.js");

test("parseCsvLine splits at commas", () => {
  assert.deepEqual(parseCsvLine("a,b,c"), ["a", "b", "c"]);
});

test("parseCsvLine reads a quoted field with a comma", () => {
  assert.deepEqual(parseCsvLine('"a,b",c'), ["a,b", "c"]);
});

test("formatCsvLine quotes a field with a comma", () => {
  assert.equal(formatCsvLine(["a,b", "c"]), '"a,b",c');
});
