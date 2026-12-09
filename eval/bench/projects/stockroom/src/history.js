"use strict";

const { onOrBefore } = require("./dates.js");

// The history of one sku: a list of { date, type, change, balance } for its events, in the order of the log.
// change is the change of the quantity with its sign. options.asOf: only the events on or before this date.
function history(events, sku, options = {}) {
  const rows = [];
  let balance = 0;
  for (const event of events) {
    if (event.sku !== sku) continue;
    if (options.asOf && !onOrBefore(event.date, options.asOf)) continue;
    const change = event.type === "ship" ? -event.quantity : event.quantity;
    balance += change;
    rows.push({ date: event.date, type: event.type, change, balance });
  }
  return rows;
}

module.exports = { history };
