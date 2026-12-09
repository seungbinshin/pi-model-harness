const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDuration, formatDuration } = require("../src/duration.js");

test("parseDuration reads hours and minutes", () => {
  assert.equal(parseDuration("1h30m"), 5400);
});

test("parseDuration rejects a wrong order", () => {
  assert.throws(() => parseDuration("30m1h"), RangeError);
});

test("formatDuration leaves out the parts that are 0", () => {
  assert.equal(formatDuration(86401), "1d1s");
});
