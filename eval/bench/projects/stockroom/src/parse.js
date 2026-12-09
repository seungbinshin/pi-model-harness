"use strict";

const { EventError } = require("./errors.js");
const { isDate } = require("./dates.js");

const TYPES = ["receive", "ship", "return", "adjust"];
const SKU = /^[a-z0-9][a-z0-9-]*$/;

// One line of the log. Gives null for a blank line or a comment, else an event
// { line, date, type, sku, quantity, cost }. A wrong line throws an EventError.
function parseLine(text, line) {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.startsWith("#")) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 4 || parts.length > 5) throw new EventError(line, "wrong number of fields");
  const [date, type, sku, quantityText, costText] = parts;
  if (!isDate(date)) throw new EventError(line, `wrong date "${date}"`);
  if (!TYPES.includes(type)) throw new EventError(line, `unknown event type "${type}"`);
  if (!SKU.test(sku)) throw new EventError(line, `wrong sku "${sku}"`);
  const form = type === "adjust" ? /^[+-]\d+$/ : /^\d+$/;
  if (!form.test(quantityText)) throw new EventError(line, `wrong quantity "${quantityText}"`);
  const quantity = Number(quantityText);
  if (quantity === 0) throw new EventError(line, "the quantity must not be 0");
  let cost = null;
  if (type === "receive") {
    if (costText === undefined || !/^@\d+(\.\d{1,4})?$/.test(costText)) throw new EventError(line, "a receive needs a unit cost such as @2.50");
    cost = Number(costText.slice(1));
  } else if (costText !== undefined) {
    throw new EventError(line, `a ${type} has no unit cost`);
  }
  return { line, date, type, sku, quantity, cost };
}

// The events of a log text, and the errors of the lines that are wrong.
// The date of an event must not be before the date of an earlier event.
function parseEvents(text) {
  const events = [];
  const errors = [];
  let lastDate = "";
  text.split(/\r?\n/).forEach((raw, index) => {
    try {
      const event = parseLine(raw, index + 1);
      if (!event) return;
      if (event.date < lastDate) throw new EventError(index + 1, `out of order: ${event.date} is before ${lastDate}`);
      lastDate = event.date;
      events.push(event);
    } catch (error) {
      if (!(error instanceof EventError)) throw error;
      errors.push(error);
    }
  });
  return { events, errors };
}

module.exports = { parseLine, parseEvents };
