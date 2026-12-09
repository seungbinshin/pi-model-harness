"use strict";

const { padRight, padLeft, fixed } = require("./format.js");

// The rows of the stock report, sorted by sku: { sku, quantity, cost, value }.
function stockRows(stock) {
  return [...stock.keys()].sort().map((sku) => {
    const { quantity, cost } = stock.get(sku);
    return { sku, quantity, cost, value: quantity * cost };
  });
}

// The stock as a table with a TOTAL line.
function stockTable(stock) {
  const rows = stockRows(stock);
  const width = Math.max(5, ...rows.map((row) => row.sku.length));
  const line = (sku, quantity, cost, value) => `${padRight(sku, width)}  ${padLeft(quantity, 7)}  ${padLeft(cost, 10)}  ${padLeft(value, 12)}`;
  const lines = [line("SKU", "QTY", "AVG COST", "VALUE")];
  for (const row of rows) lines.push(line(row.sku, row.quantity, fixed(row.cost, 4), fixed(row.value, 2)));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  lines.push(line("TOTAL", "", "", fixed(total, 2)));
  return lines.join("\n");
}

// The stock as comma-separated lines with a header line and no TOTAL line.
function stockCsv(stock) {
  const lines = ["sku,qty,avg_cost,value"];
  for (const row of stockRows(stock)) lines.push(`${row.sku},${row.quantity},${fixed(row.cost, 4)},${fixed(row.value, 2)}`);
  return lines.join("\n");
}

module.exports = { stockRows, stockTable, stockCsv };
