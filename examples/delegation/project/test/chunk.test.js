"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { chunk } = require("../src/chunk.js");

test("chunk: lists of the size, and the last list can have fewer items", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([1, 2, 3], 3), [[1, 2, 3]]);
  assert.deepEqual(chunk([1, 2], 5), [[1, 2]]);
  assert.deepEqual(chunk([], 2), []);
});

test("chunk: the list that it gets does not change", () => {
  const list = [1, 2, 3];
  chunk(list, 1);
  assert.deepEqual(list, [1, 2, 3]);
});

test("chunk: a size that is not an integer of 1 or more is an error", () => {
  for (const size of [0, -1, 1.5, Number.NaN]) assert.throws(() => chunk([1], size), RangeError);
});
