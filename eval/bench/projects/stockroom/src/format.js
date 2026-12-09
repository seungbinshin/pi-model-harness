"use strict";

const padRight = (text, width) => String(text).padEnd(width);
const padLeft = (text, width) => String(text).padStart(width);

// A number as text with a fixed count of decimals.
const fixed = (value, decimals) => value.toFixed(decimals);

// A change of a quantity with its sign: +5, -2.
const signed = (value) => (value < 0 ? String(value) : `+${value}`);

module.exports = { padRight, padLeft, fixed, signed };
