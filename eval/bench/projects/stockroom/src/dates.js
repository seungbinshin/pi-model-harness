"use strict";

const FORM = /^\d{4}-\d{2}-\d{2}$/;

// True for a real calendar date in the form YYYY-MM-DD.
function isDate(text) {
  if (typeof text !== "string" || !FORM.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Dates in the form YYYY-MM-DD have the order of their texts.
// True when the date is on or before the limit.
function onOrBefore(date, limit) {
  return date <= limit;
}

module.exports = { isDate, onOrBefore };
