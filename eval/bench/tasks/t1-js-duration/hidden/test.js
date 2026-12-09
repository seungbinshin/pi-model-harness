const assert = require("node:assert/strict");
const path = require("node:path");
const { test, run } = require(path.join(__dirname, "..", "..", "..", "lib", "t.js"));

const load = () => require(path.resolve("src/duration.js"));
const parse = (text) => load().parseDuration(text);
const format = (seconds) => load().formatDuration(seconds);
const rejects = (fn, values) => {
  for (const value of values) assert.throws(() => fn(value), RangeError, `no RangeError for ${JSON.stringify(value) ?? String(value)}`);
};

test("parse: the examples", () => {
  assert.equal(parse("1h30m"), 5400);
  assert.equal(parse("2d"), 172800);
  assert.equal(parse("45s"), 45);
});

test("parse: all four units", () => {
  assert.equal(parse("1d2h3m4s"), 93784);
});

test("parse: units can be left out", () => {
  assert.equal(parse("1d1s"), 86401);
  assert.equal(parse("2h5s"), 7205);
  assert.equal(parse("3d4m"), 259440);
});

test("parse: a number can be larger than the next unit", () => {
  assert.equal(parse("90m"), 5400);
  assert.equal(parse("36h"), 129600);
  assert.equal(parse("100000s"), 100000);
});

test("parse: zero and leading zeros", () => {
  assert.equal(parse("0s"), 0);
  assert.equal(parse("01h"), 3600);
  assert.equal(parse("0d0h"), 0);
  assert.equal(parse("007s"), 7);
});

test("parse: an empty text and a value that is not a string are RangeErrors", () => {
  rejects(parse, ["", null, undefined, 5, ["1h"], {}]);
});

test("parse: a repeated unit and a wrong order are RangeErrors", () => {
  rejects(parse, ["1h2h", "30m1h", "1s1d", "1m1m1m", "1s2m"]);
});

test("parse: other characters are RangeErrors", () => {
  rejects(parse, ["1.5h", "1h ", " 1h", "-1h", "1H", "1h+2m", "h", "10", "1hm", "1h,30m", "1h 30m", "1w"]);
});

test("format: the examples", () => {
  assert.equal(format(5400), "1h30m");
  assert.equal(format(86401), "1d1s");
  assert.equal(format(59), "59s");
  assert.equal(format(3600), "1h");
  assert.equal(format(0), "0s");
});

test("format: large numbers use days", () => {
  assert.equal(format(93784), "1d2h3m4s");
  assert.equal(format(172800), "2d");
  assert.equal(format(90061), "1d1h1m1s");
  assert.equal(format(8640000), "100d");
});

test("format: a value that is not a whole number of 0 or more is a RangeError", () => {
  rejects(format, [-1, 1.5, "60", NaN, Infinity, null, undefined]);
});

test("round trip", () => {
  const values = [0, 1, 59, 60, 61, 3599, 3600, 3661, 86399, 86400, 86401, 123456789];
  for (let n = 0; n <= 5000; n += 37) values.push(n);
  for (const n of values) assert.equal(parse(format(n)), n, `round trip of ${n}`);
});

run();
