const test = require("node:test");
const assert = require("node:assert/strict");
const { parseRanges, formatRanges } = require("../src/ranges.js");

test("parseRanges reads numbers and ranges", () => {
  assert.deepEqual(parseRanges("1-3, 5, 7-9"), [[1, 3], [5, 5], [7, 9]]);
});

test("parseRanges merges ranges that overlap", () => {
  assert.deepEqual(parseRanges("1-3, 2-6"), [[1, 6]]);
});

test("formatRanges writes a range of one number as the number", () => {
  assert.equal(formatRanges([[1, 3], [5, 5], [7, 9]]), "1-3,5,7-9");
});
