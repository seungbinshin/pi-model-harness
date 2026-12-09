const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { parseEvents } = require("../src/parse.js");
const { history } = require("../src/history.js");
const { main } = require("../bin/stockroom.js");

const sample = path.join(__dirname, "..", "data", "sample.log");
const LOG = "2026-03-01 receive a 10 @2\n2026-03-01 receive b 7 @1\n2026-03-03 ship a 4\n2026-03-05 return a 1\n2026-03-07 adjust a -2\n";

test("history gives the change and the balance of each event of the sku", () => {
  const rows = history(parseEvents(LOG).events, "a");
  assert.deepEqual(rows.map((row) => [row.type, row.change, row.balance]), [["receive", 10, 10], ["ship", -4, 6], ["return", 1, 7], ["adjust", -2, 5]]);
});

test("history with asOf leaves out the later events", () => {
  assert.equal(history(parseEvents(LOG).events, "a", { asOf: "2026-03-04" }).length, 2);
});

test("the history command prints the lines and the final quantity", () => {
  const out = [];
  const status = main(["history", sample, "bolt-m4"], (text) => out.push(text), () => {});
  assert.equal(status, 0);
  assert.deepEqual(out.join("\n").split("\n"), ["2026-03-01 receive +100 100", "2026-03-02 ship -30 70", "2026-03-03 return +5 75", "2026-03-04 adjust -2 73", "final: 73"]);
});

test("the history command of a sku without events ends with status 1", () => {
  const errors = [];
  assert.equal(main(["history", sample, "no-such-sku"], () => {}, (text) => errors.push(text)), 1);
  assert.deepEqual(errors, ["no events for no-such-sku"]);
});
