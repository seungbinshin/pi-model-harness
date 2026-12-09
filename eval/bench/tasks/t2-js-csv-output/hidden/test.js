const assert = require("node:assert/strict");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run, near } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const sample = S.sample("sample.log");
const HEADER = "sku,qty,avg_cost,value";

// The CSV lines of a stock command that must end with status 0.
const csv = (args) => {
  const result = S.cli(["stock", ...args]);
  assert.equal(result.status, 0, `exit status ${result.status}: ${result.err[0] || ""}`);
  return result.out;
};

// Compares CSV lines with the expected rows [sku, quantity, cost, value]. The numbers must have 4 and 2 decimals.
function expectCsv(lines, rows) {
  assert.equal(lines[0], HEADER, "the header line");
  assert.equal(lines.length, rows.length + 1, `${lines.length - 1} rows, not ${rows.length}`);
  rows.forEach(([sku, quantity, cost, value], index) => {
    const cells = lines[index + 1].split(",");
    assert.equal(cells.length, 4, `the line "${lines[index + 1]}"`);
    assert.equal(cells[0], sku);
    assert.equal(cells[1], String(quantity), `the quantity of ${sku}`);
    assert.ok(/^\d+\.\d{4}$/.test(cells[2]) && near(Number(cells[2]), cost, 0.00011), `the average cost of ${sku} is ${cells[2]}`);
    assert.ok(/^\d+\.\d{2}$/.test(cells[3]) && near(Number(cells[3]), value, 0.011), `the value of ${sku} is ${cells[3]}`);
  });
}

test("stock --csv prints the header line and one line for each sku", () => {
  expectCsv(csv([sample, "--csv"]), [["bolt-m4", 73, 0.12, 8.76], ["nut-m4", 200, 0.05, 10]]);
});

test("the CSV output has no TOTAL line and no spaces", () => {
  const lines = csv([sample, "--csv"]);
  assert.ok(lines.length >= 2, "no lines");
  assert.ok(!lines.some((line) => /TOTAL/i.test(line)), "a TOTAL line");
  assert.ok(!lines.some((line) => /\s/.test(line)), "a line with a space");
});

test("the CSV rows are sorted by sku, and a sku with the quantity 0 has a row", () => {
  const log = S.file("2026-03-01 receive zinc 4 @1.25\n2026-03-01 receive alu 3 @2.3333\n2026-03-02 ship zinc 4\n2026-03-03 receive alu 3 @1\n");
  expectCsv(csv([log, "--csv"]), [["alu", 6, 1.66665, 10], ["zinc", 0, 1.25, 0]]);
});

test("--csv with --as-of, in both orders", () => {
  const rows = [["bolt-m4", 70, 0.12, 8.4], ["nut-m4", 200, 0.05, 10]];
  expectCsv(csv([sample, "--csv", "--as-of", "2026-03-02"]), rows);
  expectCsv(csv([sample, "--as-of", "2026-03-02", "--csv"]), rows);
});

test("the CSV output of an empty stock is the header line only", () => {
  assert.deepEqual(csv([sample, "--csv", "--as-of", "2026-01-01"]), [HEADER]);
});

test("stockCsv of src/report.js gives the same lines", () => {
  const { stockCsv } = require(path.resolve("src/report.js"));
  assert.equal(typeof stockCsv, "function", "src/report.js does not export stockCsv");
  const stock = new Map([
    ["nut-m4", { quantity: 200, cost: 0.05 }],
    ["bolt-m4", { quantity: 73, cost: 0.12 }],
  ]);
  expectCsv(String(stockCsv(stock)).split(/\r?\n/).filter((line) => line !== ""), [["bolt-m4", 73, 0.12, 8.76], ["nut-m4", 200, 0.05, 10]]);
});

test("the tests of the project pass, and the table without --csv is the same as before", () => {
  S.regress(["csv.test.js"]);
  assert.deepEqual(S.cli(["stock", sample]), S.original(["stock", sample]));
  assert.deepEqual(S.cli(["stock", sample, "--as-of", "2026-03-02"]), S.original(["stock", sample, "--as-of", "2026-03-02"]));
});

run();
