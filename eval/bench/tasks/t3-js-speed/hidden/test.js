// Hidden test of t3-js-speed. The time limits here are longer than the limits of the prompt, for slow computers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const lib = path.join(__dirname, "..", "..", "..", "lib");
const { test, run, node } = require(path.join(lib, "t.js"));
const S = require(path.join(lib, "stockroom.js"));

const FUNCTION_LIMIT_MS = 8000;
const COMMAND_LIMIT_MS = 12000;

// The large log comes from the generator of the original project.
const big = path.join(S.temp, "big.log");
fs.writeFileSync(big, node([path.join(S.PROJECT, "tools", "gen.js"), "200000"], { maxBuffer: 64 * 1024 * 1024 }).stdout);

// Runs a script text with node in the work directory. A run that passes the time limit throws.
function script(text, limit) {
  const done = node(["-e", text], { timeout: limit, maxBuffer: 64 * 1024 * 1024 });
  if (done.status === null) throw new Error(`no end after ${limit / 1000} s`);
  assert.equal(done.status, 0, `the script failed: ${done.stderr.split("\n")[0]}`);
  return done.stdout.trim();
}

// One command with the time limit. After one command that was too slow, the next commands are not run: they have the same cause.
let commandTooSlow = false;
function timed(args) {
  if (commandTooSlow) throw new Error("not run: an earlier command had no end in the time limit");
  const started = Date.now();
  const result = S.cli(args, { timeout: COMMAND_LIMIT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (result.status === null) {
    commandTooSlow = true;
    throw new Error(`no end after ${COMMAND_LIMIT_MS / 1000} s`);
  }
  return { ...result, seconds: (Date.now() - started) / 1000 };
}

const q = (file) => JSON.stringify(file);

test("the tests of the project pass, and small logs give the same output and the same errors as before", () => {
  S.regress();
  const logs = [
    "2026-03-01 receive a 10 @2\n2026-03-02 ship a 4\n2026-03-03 return a 2\n2026-03-04 adjust a -1\n",
    "2026-03-02 receive a 1 @1\n2026-03-01 receive a 1 @1\n2026-03-03 receive a 1 @1\n2026-03-02 ship a 1\n",
    "2026-03-01 ship a 1\n",
    "2026-03-01 receive a 1 @1\n2026-03-02 return b 1\n",
    "2026-03-01 receive a 1 @1\n2026-03-02 ship a 2\n",
    "2026-03-01 receive a 1 @1\n2026-03-05 adjust b +1\n",
  ];
  for (const text of logs) {
    const log = S.file(text);
    for (const args of [["check", log], ["stock", log], ["stock", log, "--as-of", "2026-03-02"]]) {
      assert.deepEqual(S.cli(args), S.original(args), `${args[0]} of the log ${JSON.stringify(text)}`);
    }
  }
});

test("parseEvents reads 200000 events in the time limit", () => {
  const text = `const { parseEvents } = require(${q(path.resolve("src/parse.js"))});
    const result = parseEvents(require("node:fs").readFileSync(${q(big)}, "utf8"));
    const last = result.events[result.events.length - 1];
    console.log(result.events.length, result.errors.length, last.line, last.date, last.type);`;
  const original = text.replace(q(path.resolve("src/parse.js")), q(path.join(S.PROJECT, "src", "parse.js")));
  assert.equal(script(text, FUNCTION_LIMIT_MS), script(original, FUNCTION_LIMIT_MS));
});

test("applyEvents applies 200000 events in the time limit", () => {
  // The events come from the original parser, so this case measures applyEvents only.
  const text = `const { parseEvents } = require(${q(path.join(S.PROJECT, "src", "parse.js"))});
    const { applyEvents } = require(${q(path.resolve("src/ledger.js"))});
    const events = parseEvents(require("node:fs").readFileSync(${q(big)}, "utf8")).events;
    const started = Date.now();
    const stock = applyEvents(events);
    let quantity = 0; let value = 0;
    for (const item of stock.values()) { quantity += item.quantity; value += item.quantity * item.cost; }
    console.log(stock.size, quantity, value.toFixed(2));`;
  const original = text.replace(q(path.resolve("src/ledger.js")), q(path.join(S.PROJECT, "src", "ledger.js")));
  assert.equal(script(text, FUNCTION_LIMIT_MS), script(original, FUNCTION_LIMIT_MS));
});

test("check of the large log ends in the time limit", () => {
  const result = timed(["check", big]);
  assert.deepEqual({ status: result.status, out: result.out }, { status: 0, out: ["ok: 200000 events"] });
});

test("stock of the large log ends in the time limit with the same output", () => {
  const result = timed(["stock", big]);
  assert.equal(result.status, 0);
  assert.deepEqual(result.out, S.original(["stock", big], { maxBuffer: 64 * 1024 * 1024 }).out);
});

test("stock --as-of of the large log ends in the time limit with the same output", () => {
  const result = timed(["stock", big, "--as-of", "2026-09-01"]);
  assert.equal(result.status, 0);
  assert.deepEqual(result.out, S.original(["stock", big, "--as-of", "2026-09-01"], { maxBuffer: 64 * 1024 * 1024 }).out);
});

test("a large log with wrong lines gives the same error lines in the time limit", () => {
  const wrong = path.join(S.temp, "big-wrong.log");
  const lines = fs.readFileSync(big, "utf8").split("\n");
  lines.splice(150000, 0, "2026-01-02 receive late-part 1 @1", "2026-02-30 receive part-0001 1 @1");
  lines.push("2026-01-01 ship part-0001 1");
  fs.writeFileSync(wrong, lines.join("\n"));
  const result = timed(["check", wrong]);
  const before = S.original(["check", wrong]);
  assert.equal(result.status, 1);
  assert.deepEqual(result.err, before.err);
  assert.equal(before.err.length, 3);
});

run();
