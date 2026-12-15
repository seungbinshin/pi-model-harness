"use strict";

// Task 3 of TASKS.md.
function chunk(list, size) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("size must be an integer of 1 or more");
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

module.exports = { chunk };
