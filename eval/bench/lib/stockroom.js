// Helpers of the hidden tests of the stockroom tasks. A hidden test runs in the work directory, which has the project of the task.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { node, near } = require("./t.js");

// The original project. The work directory has a copy that the task changed.
const PROJECT = path.join(__dirname, "..", "projects", "stockroom");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "stockroom-hidden-"));
process.on("exit", () => fs.rmSync(temp, { recursive: true, force: true }));
let files = 0;

exports.PROJECT = PROJECT;
exports.temp = temp;

// Writes a text to a new temporary file. Gives its path.
exports.file = (text, name = "events.log") => {
  const target = path.join(temp, `${++files}-${name}`);
  fs.writeFileSync(target, text);
  return target;
};

// A data file of the original project.
exports.sample = (name) => path.join(PROJECT, "data", name);

const lines = (text) => text.split(/\r?\n/).filter((line) => line.trim() !== "");

// Runs the program of the work directory. Gives { status, out, err }: out and err are the lines that are not blank.
exports.cli = (args, options) => {
  const done = node([path.resolve("bin/stockroom.js"), ...args], options);
  return { status: done.status, out: lines(done.stdout), err: lines(done.stderr) };
};

// Runs the original program on the same arguments.
exports.original = (args, options) => {
  const done = node([path.join(PROJECT, "bin", "stockroom.js"), ...args], options);
  return { status: done.status, out: lines(done.stdout), err: lines(done.stderr) };
};

// Compares the lines of a stock table with the expected rows { sku: [quantity, average cost, value] } and the total.
// Column widths are not compared. A number can differ by a small rounding difference.
exports.expectTable = (out, rows, total) => {
  assert.ok(out.length >= 2, `the table has ${out.length} lines`);
  assert.deepEqual(out[0].trim().split(/\s{2,}/), ["SKU", "QTY", "AVG COST", "VALUE"], "the header line");
  const skus = Object.keys(rows).sort();
  assert.equal(out.length, skus.length + 2, `the table has ${out.length - 2} rows, not ${skus.length}`);
  skus.forEach((sku, index) => {
    const cells = out[index + 1].trim().split(/\s+/);
    const [quantity, cost, value] = rows[sku];
    assert.equal(cells.length, 4, `the row "${out[index + 1].trim()}"`);
    assert.equal(cells[0], sku, `row ${index + 1} is ${cells[0]}, not ${sku}`);
    assert.equal(Number(cells[1]), quantity, `the quantity of ${sku} is ${cells[1]}, not ${quantity}`);
    assert.ok(/^-?\d+\.\d{4}$/.test(cells[2]) && near(Number(cells[2]), cost, 0.00011), `the average cost of ${sku} is ${cells[2]}, not ${cost.toFixed(4)}`);
    assert.ok(/^-?\d+\.\d{2}$/.test(cells[3]) && near(Number(cells[3]), value, 0.011), `the value of ${sku} is ${cells[3]}, not ${value.toFixed(2)}`);
  });
  const last = out[out.length - 1].trim().split(/\s+/);
  assert.equal(last[0], "TOTAL", "the last line");
  assert.ok(last.length === 2 && near(Number(last[1]), total, 0.011 * Math.max(1, skus.length)), `the total is ${last[1]}, not ${total.toFixed(2)}`);
};

// Runs the original test files of the project on the code of the work directory. skip: test file names to leave out.
exports.regress = (skip = []) => {
  const dir = path.resolve("bench_regress");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  try {
    const names = fs.readdirSync(path.join(PROJECT, "test")).filter((name) => name.endsWith(".test.js") && !skip.includes(name));
    for (const name of names) fs.copyFileSync(path.join(PROJECT, "test", name), path.join(dir, name));
    const done = node(["--test", ...names.map((name) => path.join("bench_regress", name))], { timeout: 100000 });
    if (done.status !== 0) {
      const failed = (done.stdout.match(/^not ok \d+ - .*$/gm) || []).slice(0, 3).join("; ");
      throw new Error(`tests of the project fail: ${failed || lines(done.stderr)[0] || `exit ${done.status}`}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
