"use strict";

const { EventError } = require("./errors.js");
const { onOrBefore } = require("./dates.js");

// The stock after the events: a Map from sku to { quantity, cost }. cost is the moving average unit cost.
// options.asOf: only the events on or before this date count.
// An event that the stock does not permit throws an EventError.
function applyEvents(events, options = {}) {
  const stock = new Map();
  for (const event of events) {
    if (options.asOf && !onOrBefore(event.date, options.asOf)) continue;
    applyEvent(stock, event);
  }
  return stock;
}

function applyEvent(stock, event) {
  const item = stock.get(event.sku);
  if (event.type === "receive") {
    if (!item) {
      stock.set(event.sku, { quantity: event.quantity, cost: event.cost });
    } else {
      item.cost = (item.quantity * item.cost + event.quantity * event.cost) / (item.quantity + event.quantity);
      item.quantity += event.quantity;
    }
    return;
  }
  if (!item) throw new EventError(event.line, `${event.type} of ${event.sku}, which was never received`);
  if (event.type === "ship") {
    if (event.quantity > item.quantity) {
      throw new EventError(event.line, `insufficient stock of ${event.sku}: ${item.quantity} on hand, ${event.quantity} to ship`);
    }
    item.quantity -= event.quantity;
  } else if (event.type === "return") {
    item.quantity += event.quantity; // the goods come back at the average cost, so the cost does not change
  } else {
    if (item.quantity + event.quantity < 0) throw new EventError(event.line, `the adjustment of ${event.sku} gives a negative stock`);
    item.quantity += event.quantity;
  }
}

module.exports = { applyEvents, applyEvent };
