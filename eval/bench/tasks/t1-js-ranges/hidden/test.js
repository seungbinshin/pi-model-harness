const assert = require("node:assert/strict");
const path = require("node:path");
const { test, run } = require(path.join(__dirname, "..", "..", "..", "lib", "t.js"));

const load = () => require(path.resolve("src/ranges.js"));
const parse = (text) => load().parseRanges(text);
const format = (ranges) => load().formatRanges(ranges);
const rejects = (fn, values) => {
  for (const value of values) assert.throws(() => fn(value), RangeError, `no RangeError for ${JSON.stringify(value) ?? String(value)}`);
};

test("parse: numbers and ranges", () => {
  assert.deepEqual(parse("1-3, 5, 7-9"), [[1, 3], [5, 5], [7, 9]]);
  assert.deepEqual(parse("12"), [[12, 12]]);
  assert.deepEqual(parse("100-250"), [[100, 250]]);
});

test("parse: spaces around items and around the dash are ignored", () => {
  assert.deepEqual(parse("  1 - 3 ,5,  7-9 "), [[1, 3], [5, 5], [7, 9]]);
});

test("parse: the result is sorted", () => {
  assert.deepEqual(parse("5, 1-2"), [[1, 2], [5, 5]]);
  assert.deepEqual(parse("20-30, 10, 1-3"), [[1, 3], [10, 10], [20, 30]]);
});

test("parse: ranges that overlap are merged", () => {
  assert.deepEqual(parse("1-3, 2-6"), [[1, 6]]);
  assert.deepEqual(parse("1-10, 3-4"), [[1, 10]]);
  assert.deepEqual(parse("3, 3"), [[3, 3]]);
});

test("parse: ranges that touch are merged, ranges with a gap are not", () => {
  assert.deepEqual(parse("1-3, 4-6"), [[1, 6]]);
  assert.deepEqual(parse("4, 5, 6"), [[4, 6]]);
  assert.deepEqual(parse("1-3, 5-6"), [[1, 3], [5, 6]]);
  assert.deepEqual(parse("7-9, 1-2, 3-4, 12"), [[1, 4], [7, 9], [12, 12]]);
});

test("parse: an empty text, an empty item and a value that is not a string are RangeErrors", () => {
  rejects(parse, ["", "   ", "1,,2", "1,", ",1", null, undefined, 5, [1, 2]]);
});

test("parse: a reversed range and the number 0 are RangeErrors", () => {
  rejects(parse, ["3-1", "0", "0-2", "1-3, 9-8"]);
});

test("parse: an item that is not a number or a pair of numbers is a RangeError", () => {
  rejects(parse, ["a", "1-", "-1", "1-2-3", "1.5", "1 2", "1-a", "+1", "1e2"]);
});

test("format: ranges and single numbers", () => {
  assert.equal(format([[1, 3], [5, 5], [7, 9]]), "1-3,5,7-9");
  assert.equal(format([[42, 42]]), "42");
  assert.equal(format([]), "");
});

test("format: the list is sorted and merged first", () => {
  assert.equal(format([[4, 6], [1, 3]]), "1-6");
  assert.equal(format([[5, 5], [1, 2], [2, 2]]), "1-2,5");
  assert.equal(format([[10, 12], [1, 1], [11, 20]]), "1,10-20");
});

test("format: a wrong list is a RangeError", () => {
  rejects(format, [null, "1-3", [[3, 1]], [[0, 2]], [[1]], [[1, 2, 3]], [[1.5, 2]], [["1", "2"]], [5]]);
});

test("round trip", () => {
  for (const text of ["1-3,5,7-9", "2", "1-1000000", "1,3,5,7"]) assert.equal(format(parse(text)), text);
  assert.deepEqual(parse(format([[8, 9], [1, 2], [3, 3]])), [[1, 3], [8, 9]]);
});

run();
