// Test harness of the hidden tests (JavaScript). A hidden test runs in the work directory:
//   const { test, run } = require(require("node:path").join(__dirname, "..", "..", "..", "lib", "t.js"));
//   test("name", () => { ... });   run();
// Each case is one point. The score "passed/total" goes to the file $SCORE_FILE after each case, so a case that
// never ends keeps the points of the cases before it. Exit status 0 only when every case passed.
const fs = require("node:fs");

const cases = [];

function writeScore(passed) {
  if (process.env.SCORE_FILE) fs.writeFileSync(process.env.SCORE_FILE, `${passed}/${cases.length}\n`);
}

exports.test = (name, fn) => {
  cases.push({ name, fn });
};

exports.run = async () => {
  let passed = 0;
  writeScore(0);
  for (const c of cases) {
    try {
      await c.fn();
      passed++;
      console.log(`ok    ${c.name}`);
    } catch (error) {
      const text = String((error && error.message) || error).split("\n")[0];
      console.log(`FAIL  ${c.name}: ${text}`);
    }
    writeScore(passed);
  }
  console.log(`SCORE: ${passed}/${cases.length}`);
  process.exit(cases.length > 0 && passed === cases.length ? 0 : 1);
};

// Runs node with args in the work directory (the Node.js of this process). Gives { status, stdout, stderr }.
exports.node = (args, options = {}) => {
  const done = require("node:child_process").spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60000, ...options });
  return { status: done.status, stdout: done.stdout || "", stderr: done.stderr || "" };
};

// Numbers of a text line, for a comparison that does not depend on column widths.
exports.numbers = (line) => (line.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

// True when two numbers differ by tolerance or less.
exports.near = (a, b, tolerance) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= tolerance;
