"use strict";

const HEADER = "sku,min,target";

// The thresholds of a CSV text. The first line that is not blank must be the header "sku,min,target".
// Gives a list of { sku, min, target }. A wrong file throws an Error.
function readThresholds(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0 || lines[0].trim() !== HEADER) throw new Error(`the thresholds file must start with the line "${HEADER}"`);
  return lines.slice(1).map((line) => {
    const parts = line.split(",").map((part) => part.trim());
    const [sku, min, target] = parts;
    if (parts.length !== 3 || sku === "" || !/^\d+$/.test(min) || !/^\d+$/.test(target) || Number(target) < Number(min)) {
      throw new Error(`wrong thresholds line "${line.trim()}"`);
    }
    return { sku, min: Number(min), target: Number(target) };
  });
}

// The skus to order: the quantity on hand is less than min. A sku that the stock does not have has the quantity 0.
// Gives a list of { sku, onHand, order } sorted by sku. order is target minus the quantity on hand.
function reorder(stock, thresholds) {
  return thresholds
    .map(({ sku, min, target }) => ({ sku, min, target, onHand: stock.has(sku) ? stock.get(sku).quantity : 0 }))
    .filter((row) => row.onHand < row.min)
    .map(({ sku, target, onHand }) => ({ sku, onHand, order: target - onHand }))
    .sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0));
}

module.exports = { readThresholds, reorder };
