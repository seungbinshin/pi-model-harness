const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { stockCsv } = require("../src/report.js");
const { main } = require("../bin/stockroom.js");

test("stockCsv has a header line and one line for each sku, without a total", () => {
  const stock = new Map([
    ["nut-m4", { quantity: 200, cost: 0.05 }],
    ["bolt-m4", { quantity: 73, cost: 0.12 }],
  ]);
  assert.equal(stockCsv(stock), "sku,qty,avg_cost,value\nbolt-m4,73,0.1200,8.76\nnut-m4,200,0.0500,10.00");
});

test("stock --csv prints the comma-separated report", () => {
  const out = [];
  const status = main(["stock", path.join(__dirname, "..", "data", "sample.log"), "--csv"], (text) => out.push(text), () => {});
  assert.equal(status, 0);
  assert.equal(out.join("\n").split("\n")[0], "sku,qty,avg_cost,value");
});
