const test = require("node:test");
const assert = require("node:assert/strict");
const { stockTable } = require("../src/report.js");

const stock = new Map([
  ["nut-m4", { quantity: 200, cost: 0.05 }],
  ["bolt-m4", { quantity: 73, cost: 0.12 }],
]);

test("stockTable has a header, one row for each sku sorted by sku, and a total", () => {
  const lines = stockTable(stock).split("\n");
  assert.deepEqual(lines[0].trim().split(/\s{2,}/), ["SKU", "QTY", "AVG COST", "VALUE"]);
  assert.deepEqual(lines[1].trim().split(/\s+/), ["bolt-m4", "73", "0.1200", "8.76"]);
  assert.deepEqual(lines[2].trim().split(/\s+/), ["nut-m4", "200", "0.0500", "10.00"]);
  assert.deepEqual(lines[3].trim().split(/\s+/), ["TOTAL", "18.76"]);
});

test("stockTable of an empty stock has the header and a total of 0.00", () => {
  const lines = stockTable(new Map()).split("\n");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[1].trim().split(/\s+/), ["TOTAL", "0.00"]);
});
