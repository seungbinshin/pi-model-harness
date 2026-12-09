const test = require("node:test");
const assert = require("node:assert/strict");
const { parseEvents } = require("../src/parse.js");

test("parseEvents reads the four event types", () => {
  const { events, errors } = parseEvents("2026-03-01 receive bolt-m4 100 @0.12\n2026-03-02 ship bolt-m4 30\n2026-03-03 return bolt-m4 5\n2026-03-04 adjust bolt-m4 -2\n");
  assert.equal(errors.length, 0);
  assert.deepEqual(events[0], { line: 1, date: "2026-03-01", type: "receive", sku: "bolt-m4", quantity: 100, cost: 0.12 });
  assert.deepEqual(events.map((event) => event.quantity), [100, 30, 5, -2]);
});

test("parseEvents ignores blank lines and comments, and keeps the line numbers", () => {
  const { events } = parseEvents("# stock\n\n2026-03-01 receive a 1 @1\n");
  assert.equal(events.length, 1);
  assert.equal(events[0].line, 3);
});

test("parseEvents collects the wrong lines", () => {
  const { events, errors } = parseEvents("2026-02-30 receive a 1 @1\n2026-03-01 sell a 1\n2026-03-01 receive a 1\n2026-03-01 receive a 2 @1.5\n");
  assert.equal(events.length, 1);
  assert.deepEqual(errors.map((error) => error.line), [1, 2, 3]);
});

test("parseEvents rejects a date that goes back", () => {
  const { errors } = parseEvents("2026-03-02 receive a 1 @1\n2026-03-01 receive a 1 @1\n");
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 2);
  assert.match(errors[0].message, /out of order/);
});
