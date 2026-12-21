// Hidden test of t3-js-tests. The written tests must pass on the correct module and must fail on each changed version of it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run, node } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const mutants = JSON.parse(fs.readFileSync(path.join(__dirname, "mutants.json"), "utf8"));
const correct = fs.readFileSync(path.join(S.PROJECT, "src", "reorder.js"), "utf8");

// A copy of the project for the test run: the original code, and the test and data directories of the work directory.
const copy = path.join(S.temp, "project");
for (const dir of ["bin", "src", "tools"]) fs.cpSync(path.join(S.PROJECT, dir), path.join(copy, dir), { recursive: true });
fs.copyFileSync(path.join(S.PROJECT, "package.json"), path.join(copy, "package.json"));
for (const dir of ["test", "data"]) if (fs.existsSync(dir)) fs.cpSync(dir, path.join(copy, dir), { recursive: true });

// Runs the written tests with this text as src/reorder.js. Gives { passed, tests }.
function runTests(source) {
  fs.writeFileSync(path.join(copy, "src", "reorder.js"), source);
  // The count below uses TAP. Node 24 defaults to the spec reporter even on a pipe.
  const done = node(["--test", "--test-reporter=tap", path.join("test", "reorder.test.js")], { cwd: copy, timeout: 60000 });
  const count = /^# tests (\d+)/m.exec(done.stdout);
  return { passed: done.status === 0, tests: count ? Number(count[1]) : 0 };
}

let onCorrect;
const passesOnCorrectCode = () => {
  if (!fs.existsSync(path.join(copy, "test", "reorder.test.js"))) throw new Error("test/reorder.test.js is not there");
  onCorrect = onCorrect || runTests(correct);
  assert.ok(onCorrect.passed, "the tests fail with the correct src/reorder.js");
  assert.ok(onCorrect.tests >= 1, "the file has no test");
};

test("the tests pass with the correct module", passesOnCorrectCode);

for (const mutant of mutants) {
  test(`the tests find the defect: ${mutant.name}`, () => {
    passesOnCorrectCode(); // tests that fail on the correct code find nothing
    assert.equal(correct.split(mutant.find).length, 2, "the text of this changed version is not in the module one time");
    assert.ok(!runTests(correct.replace(mutant.find, () => mutant.put)).passed, "the tests pass with this defect");
  });
}

run();
