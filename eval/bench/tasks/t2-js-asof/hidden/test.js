const assert = require("node:assert/strict");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const sample = S.sample("sample.log");
const ok = (args) => {
  const result = S.cli(args);
  assert.equal(result.status, 0, `exit status ${result.status}: ${result.err[0] || ""}`);
  return result.out;
};

test("stock: the events of the --as-of date count", () => {
  S.expectTable(ok(["stock", sample, "--as-of", "2026-03-02"]), { "bolt-m4": [70, 0.12, 8.4], "nut-m4": [200, 0.05, 10] }, 18.4);
});

test("stock: --as-of with the first date of the log", () => {
  S.expectTable(ok(["stock", sample, "--as-of", "2026-03-01"]), { "bolt-m4": [100, 0.12, 12], "nut-m4": [200, 0.05, 10] }, 22);
});

test("stock: --as-of with the last date of the log gives the full report", () => {
  assert.deepEqual(ok(["stock", sample, "--as-of", "2026-03-04"]), S.original(["stock", sample]).out);
});

test("stock: a receive on the --as-of date changes the quantity and the cost", () => {
  const log = S.file("2026-05-01 receive a 10 @2\n2026-05-10 receive a 30 @4\n2026-05-10 ship a 5\n2026-05-11 ship a 5\n");
  S.expectTable(ok(["stock", log, "--as-of", "2026-05-10"]), { a: [35, 3.5, 122.5] }, 122.5);
});

test("history: the events of the --as-of date count", () => {
  assert.deepEqual(ok(["history", sample, "bolt-m4", "--as-of", "2026-03-03"]), ["2026-03-01 receive +100 100", "2026-03-02 ship -30 70", "2026-03-03 return +5 75", "final: 75"]);
});

test("the tests of the project pass, and dates that are not event dates give the same reports as before", () => {
  S.regress();
  const log = S.file("2026-05-01 receive a 10 @2\n2026-05-10 ship a 4\n2026-05-20 receive b 1 @9\n");
  for (const date of ["2026-04-30", "2026-05-05", "2026-05-15", "2026-06-01"]) {
    assert.deepEqual(S.cli(["stock", log, "--as-of", date]), S.original(["stock", log, "--as-of", date]), `--as-of ${date}`);
  }
});

run();
