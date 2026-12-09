const assert = require("node:assert/strict");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const stock = (log) => {
  const result = S.cli(["stock", S.file(log)]);
  assert.equal(result.status, 0, `exit status ${result.status}: ${result.err[0] || ""}`);
  return result.out;
};

test("a return keeps the average cost", () => {
  S.expectTable(stock("2026-03-01 receive a 10 @2\n2026-03-02 ship a 4\n2026-03-03 return a 2\n"), { a: [8, 2, 16] }, 16);
});

test("a receive after a return starts from the kept cost", () => {
  // 8 on hand at 2.00, then 8 more at 4.00: the average is 3.00.
  S.expectTable(stock("2026-03-01 receive a 10 @2\n2026-03-02 ship a 4\n2026-03-03 return a 2\n2026-03-04 receive a 8 @4\n"), { a: [16, 3, 48] }, 48);
});

test("a return to a stock of zero keeps the cost", () => {
  S.expectTable(stock("2026-03-01 receive a 5 @1.5\n2026-03-02 ship a 5\n2026-03-03 return a 3\n"), { a: [3, 1.5, 4.5] }, 4.5);
});

test("several returns of one sku", () => {
  const log = "2026-03-01 receive a 100 @0.75\n2026-03-02 ship a 60\n2026-03-03 return a 10\n2026-03-04 return a 5\n2026-03-05 return a 1\n";
  S.expectTable(stock(log), { a: [56, 0.75, 42] }, 42);
});

test("a return of one sku does not change another sku, and the total is correct", () => {
  const log = "2026-03-01 receive bolt 40 @0.5\n2026-03-01 receive nut 30 @0.2\n2026-03-02 ship bolt 10\n2026-03-02 ship nut 30\n2026-03-03 return bolt 6\n2026-03-04 return nut 20\n";
  S.expectTable(stock(log), { bolt: [36, 0.5, 18], nut: [20, 0.2, 4] }, 22);
});

test("the tests of the project pass, and other reports are the same as before", () => {
  S.regress();
  assert.deepEqual(S.cli(["history", S.sample("sample.log"), "bolt-m4"]), S.original(["history", S.sample("sample.log"), "bolt-m4"]));
  assert.deepEqual(S.cli(["reorder", S.sample("sample.log"), S.sample("thresholds.csv")]).out, ["bolt-m4 73 427", "washer-m4 0 200"]);
});

run();
