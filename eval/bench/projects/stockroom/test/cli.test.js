const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { main } = require("../bin/stockroom.js");

const data = (name) => path.join(__dirname, "..", "data", name);

// Runs a command. Gives the exit status and the printed lines.
function run(args) {
  const out = [];
  const err = [];
  const status = main(args, (text) => out.push(...String(text).split("\n")), (text) => err.push(...String(text).split("\n")));
  return { status, out, err };
}

function tempLog(text) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stockroom-")), "events.log");
  fs.writeFileSync(file, text);
  return file;
}

test("stock prints the table of the sample log", () => {
  const { status, out } = run(["stock", data("sample.log")]);
  assert.equal(status, 0);
  assert.deepEqual(out[1].trim().split(/\s+/), ["bolt-m4", "73", "0.1200", "8.76"]);
  assert.deepEqual(out[out.length - 1].trim().split(/\s+/), ["TOTAL", "18.76"]);
});

test("stock --as-of leaves out the later events", () => {
  const { out } = run(["stock", data("sample.log"), "--as-of", "2026-02-28"]);
  assert.deepEqual(out[out.length - 1].trim().split(/\s+/), ["TOTAL", "0.00"]);
});

test("reorder prints the skus below their min", () => {
  const { status, out } = run(["reorder", data("sample.log"), data("thresholds.csv")]);
  assert.equal(status, 0);
  assert.deepEqual(out, ["bolt-m4 73 427", "washer-m4 0 200"]);
});

test("check prints the number of events", () => {
  assert.deepEqual(run(["check", data("sample.log")]), { status: 0, out: ["ok: 5 events"], err: [] });
});

test("a wrong line gives its line number on standard error and status 1", () => {
  const { status, out, err } = run(["check", tempLog("2026-03-01 receive a 1 @1\n2026-03-01 ship a x\n")]);
  assert.equal(status, 1);
  assert.deepEqual(out, []);
  assert.equal(err.length, 1);
  assert.match(err[0], /^line 2: /);
});

test("an event that the stock does not permit gives status 1", () => {
  const { status, err } = run(["stock", tempLog("2026-03-01 receive a 1 @1\n2026-03-02 ship a 2\n")]);
  assert.equal(status, 1);
  assert.match(err[0], /^line 2: insufficient stock/);
});

test("a wrong command line gives status 2", () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(["explode"]).status, 2);
  assert.equal(run(["stock"]).status, 2);
  assert.equal(run(["stock", data("sample.log"), "--no-such-option"]).status, 2);
  assert.equal(run(["stock", data("sample.log"), "--as-of", "2026-13-01"]).status, 2);
  assert.equal(run(["stock", data("not-there.log")]).status, 2);
});
