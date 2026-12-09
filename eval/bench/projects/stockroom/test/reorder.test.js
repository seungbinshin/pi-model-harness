const test = require("node:test");
const assert = require("node:assert/strict");
const { readThresholds, reorder } = require("../src/reorder.js");

const stock = new Map([
  ["a", { quantity: 5, cost: 1 }],
  ["b", { quantity: 10, cost: 1 }],
  ["c", { quantity: 0, cost: 1 }],
]);

test("readThresholds reads the lines after the header and ignores blank lines and spaces", () => {
  assert.deepEqual(readThresholds("sku,min,target\n\n a , 10 , 50 \nb,0,0\n"), [
    { sku: "a", min: 10, target: 50 },
    { sku: "b", min: 0, target: 0 },
  ]);
});

test("readThresholds needs the header line", () => {
  assert.throws(() => readThresholds("a,10,50\n"), /sku,min,target/);
  assert.throws(() => readThresholds(""), /sku,min,target/);
});

test("readThresholds rejects a wrong line", () => {
  for (const line of ["a,10", "a,10,50,1", "a,x,50", "a,10,-1", "a,50,10", ",1,2"]) {
    assert.throws(() => readThresholds(`sku,min,target\n${line}\n`), /wrong thresholds line/, line);
  }
});

test("reorder lists a sku below its min, and not a sku at its min", () => {
  const rows = reorder(stock, [{ sku: "a", min: 6, target: 20 }, { sku: "b", min: 10, target: 30 }]);
  assert.deepEqual(rows, [{ sku: "a", onHand: 5, order: 15 }]);
});

test("reorder counts a sku that the stock does not have as 0", () => {
  assert.deepEqual(reorder(stock, [{ sku: "new", min: 1, target: 8 }]), [{ sku: "new", onHand: 0, order: 8 }]);
  assert.deepEqual(reorder(stock, [{ sku: "new", min: 0, target: 8 }]), []);
});

test("reorder sorts by sku", () => {
  const rows = reorder(stock, [{ sku: "c", min: 5, target: 5 }, { sku: "a", min: 9, target: 10 }]);
  assert.deepEqual(rows.map((row) => row.sku), ["a", "c"]);
  assert.deepEqual(rows.map((row) => row.order), [5, 5]);
});
