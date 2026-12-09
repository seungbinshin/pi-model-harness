const assert = require("node:assert/strict");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const sample = S.sample("sample.log");
const LOG = [
  "2026-04-01 receive pump 12 @30",
  "2026-04-01 receive valve 5 @7.5",
  "2026-04-03 ship pump 7",
  "# a comment",
  "2026-04-05 adjust pump +2",
  "2026-04-05 ship valve 1",
  "2026-04-08 return pump 1",
  "2026-04-09 adjust pump -3",
  "2026-04-12 receive pump 10 @31",
].join("\n");

const history = (args) => S.cli(["history", ...args]);
const ok = (args) => {
  const result = history(args);
  assert.equal(result.status, 0, `exit status ${result.status}: ${result.err[0] || ""}`);
  assert.deepEqual(result.err, [], "text on standard error");
  return result.out;
};

test("the example of the README", () => {
  assert.deepEqual(ok([sample, "bolt-m4"]), ["2026-03-01 receive +100 100", "2026-03-02 ship -30 70", "2026-03-03 return +5 75", "2026-03-04 adjust -2 73", "final: 73"]);
});

test("the sign of each event type and the quantity after each event", () => {
  assert.deepEqual(ok([S.file(LOG), "pump"]), [
    "2026-04-01 receive +12 12",
    "2026-04-03 ship -7 5",
    "2026-04-05 adjust +2 7",
    "2026-04-08 return +1 8",
    "2026-04-09 adjust -3 5",
    "2026-04-12 receive +10 15",
    "final: 15",
  ]);
});

test("only the events of the sku", () => {
  assert.deepEqual(ok([S.file(LOG), "valve"]), ["2026-04-01 receive +5 5", "2026-04-05 ship -1 4", "final: 4"]);
});

test("--as-of: the events on or before the date", () => {
  assert.deepEqual(ok([S.file(LOG), "pump", "--as-of", "2026-04-05"]), ["2026-04-01 receive +12 12", "2026-04-03 ship -7 5", "2026-04-05 adjust +2 7", "final: 7"]);
  assert.deepEqual(ok([S.file(LOG), "pump", "--as-of", "2026-04-07"]), ["2026-04-01 receive +12 12", "2026-04-03 ship -7 5", "2026-04-05 adjust +2 7", "final: 7"]);
  assert.equal(ok([S.file(LOG), "pump", "--as-of", "2026-12-31"]).length, 7);
});

test("a sku without events: the message on standard error and status 1", () => {
  assert.deepEqual(history([sample, "washer-m4"]), { status: 1, out: [], err: ["no events for washer-m4"] });
});

test("--as-of before the first event of the sku: no event to print", () => {
  assert.deepEqual(history([S.file(LOG), "pump", "--as-of", "2026-03-31"]), { status: 1, out: [], err: ["no events for pump"] });
});

test("a wrong log gives status 1 and the lines with their numbers", () => {
  const wrongForm = history([S.file("2026-04-01 receive pump 12 @30\n2026-04-02 ship pump many\n2026-04-03 sell pump 1\n"), "pump"]);
  assert.equal(wrongForm.status, 1);
  assert.deepEqual(wrongForm.out, []);
  assert.deepEqual(wrongForm.err.map((line) => line.slice(0, 8)), ["line 2: ", "line 3: "]);
  const notPermitted = history([S.file("2026-04-01 receive pump 2 @30\n2026-04-02 ship pump 3\n"), "pump"]);
  assert.equal(notPermitted.status, 1);
  assert.deepEqual(notPermitted.out, []);
  assert.ok(notPermitted.err.length === 1 && /^line 2: /.test(notPermitted.err[0]), notPermitted.err.join(" | "));
});

test("a wrong command line gives status 2", () => {
  ok([sample, "bolt-m4"]); // the command is there
  for (const args of [[sample], [], [sample, "bolt-m4", "extra"], [sample, "bolt-m4", "--no-such-option"], [sample, "bolt-m4", "--as-of", "soon"], [path.join(S.temp, "not-there.log"), "bolt-m4"]]) {
    const result = history(args);
    assert.equal(result.status, 2, `exit status ${result.status} for: history ${args.join(" ")}`);
    assert.deepEqual(result.out, [], "text on standard output");
    assert.ok(result.err.length > 0, "no message on standard error");
  }
});

test("the usage text names the command", () => {
  const result = S.cli([]);
  assert.equal(result.status, 2);
  assert.ok(result.err.some((line) => /\bhistory\b/.test(line)), "the usage text has no line for history");
  assert.ok(result.err.some((line) => /\bstock\b/.test(line)) && result.err.some((line) => /\breorder\b/.test(line)), "the usage text lost a command");
});

test("the function history of src/history.js", () => {
  const { history: fn } = require(path.resolve("src/history.js"));
  const { parseEvents } = require(path.join(S.PROJECT, "src", "parse.js"));
  const events = parseEvents(LOG).events;
  const pick = (rows) => rows.map((row) => [row.date, row.type, row.change, row.balance]);
  assert.deepEqual(pick(fn(events, "valve")), [["2026-04-01", "receive", 5, 5], ["2026-04-05", "ship", -1, 4]]);
  assert.deepEqual(pick(fn(events, "pump", { asOf: "2026-04-03" })), [["2026-04-01", "receive", 12, 12], ["2026-04-03", "ship", -7, 5]]);
  assert.deepEqual(fn(events, "none"), []);
});

test("the tests of the project pass, and the other commands are the same as before", () => {
  S.regress(["history.test.js"]);
  for (const args of [["stock", sample], ["stock", sample, "--csv"], ["reorder", sample, S.sample("thresholds.csv")], ["check", sample], ["explode"]]) {
    const now = S.cli(args);
    const before = S.original(args);
    assert.equal(now.status, before.status, `the status of: ${args[0]}`);
    assert.deepEqual(now.out, before.out, `the output of: ${args[0]}`);
  }
});

run();
