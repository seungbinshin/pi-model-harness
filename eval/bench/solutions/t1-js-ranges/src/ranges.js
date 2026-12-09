"use strict";

/** Sorted by the first number; ranges that overlap or touch become one range. */
function normalize(ranges) {
  const sorted = ranges.map(([from, to]) => [from, to]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else out.push(range);
  }
  return out;
}

function parseRanges(text) {
  if (typeof text !== "string") throw new RangeError("the ranges must be a string");
  const ranges = text.split(",").map((part) => {
    const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!match) throw new RangeError(`not a number or a range: "${part.trim()}"`);
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (from < 1 || to < from) throw new RangeError(`not a range of numbers from 1: "${part.trim()}"`);
    return [from, to];
  });
  return normalize(ranges);
}

function formatRanges(ranges) {
  if (!Array.isArray(ranges)) throw new RangeError("the ranges must be a list");
  for (const range of ranges) {
    const ok = Array.isArray(range) && range.length === 2 && range.every((n) => Number.isInteger(n) && n >= 1) && range[0] <= range[1];
    if (!ok) throw new RangeError(`not a range: ${JSON.stringify(range)}`);
  }
  return normalize(ranges)
    .map(([from, to]) => (from === to ? String(from) : `${from}-${to}`))
    .join(",");
}

module.exports = { parseRanges, formatRanges };
