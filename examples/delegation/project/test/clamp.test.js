"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { clamp } = require("../src/clamp.js");

test("clamp: the value stays in the range", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
  assert.equal(clamp(1.5, 1, 2), 1.5);
});

test("clamp: the limits are part of the range", () => {
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
  assert.equal(clamp(7, 3, 3), 3);
});

test("clamp: a range with min more than max is an error", () => {
  assert.throws(() => clamp(1, 5, 2), RangeError);
});
