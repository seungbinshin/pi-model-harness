"use strict";

// Task 2 of TASKS.md.
function clamp(value, min, max) {
  if (min > max) throw new RangeError("min is more than max");
  return Math.min(Math.max(value, min), max);
}

module.exports = { clamp };
