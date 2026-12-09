const test = require("node:test");
const assert = require("node:assert/strict");
const { parseEvents } = require("../src/parse.js");
const { applyEvents } = require("../src/ledger.js");

const stockOf = (text, options) => applyEvents(parseEvents(text).events, options);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("a receive changes the moving average cost", () => {
  const stock = stockOf("2026-03-01 receive a 10 @2\n2026-03-02 receive a 30 @4\n");
  assert.equal(stock.get("a").quantity, 40);
  near(stock.get("a").cost, 3.5);
});

test("a ship keeps the average cost", () => {
  const stock = stockOf("2026-03-01 receive a 10 @2\n2026-03-02 ship a 4\n");
  assert.equal(stock.get("a").quantity, 6);
  near(stock.get("a").cost, 2);
});

test("a return keeps the average cost", () => {
  const stock = stockOf("2026-03-01 receive a 10 @2\n2026-03-02 ship a 4\n2026-03-03 return a 2\n");
  assert.equal(stock.get("a").quantity, 8);
  near(stock.get("a").cost, 2);
});

test("an adjust changes the quantity only", () => {
  const stock = stockOf("2026-03-01 receive a 10 @2\n2026-03-02 adjust a -3\n2026-03-02 adjust a +1\n");
  assert.equal(stock.get("a").quantity, 8);
  near(stock.get("a").cost, 2);
});

test("shipping more than the quantity on hand is an error with the line number", () => {
  assert.throws(() => stockOf("2026-03-01 receive a 10 @2\n2026-03-02 ship a 11\n"), (error) => error.line === 2 && /insufficient stock/.test(error.message));
});

test("an event of a sku that was never received is an error", () => {
  assert.throws(() => stockOf("2026-03-01 return a 1\n"), (error) => error.line === 1);
});

test("asOf leaves out the later events", () => {
  const stock = stockOf("2026-03-01 receive a 10 @2\n2026-03-05 ship a 4\n", { asOf: "2026-03-03" });
  assert.equal(stock.get("a").quantity, 10);
});
