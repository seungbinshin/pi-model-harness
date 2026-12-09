"use strict";

const UNITS = [
  ["d", 86400],
  ["h", 3600],
  ["m", 60],
  ["s", 1],
];

function parseDuration(text) {
  if (typeof text !== "string") throw new RangeError("the duration must be a string");
  const match = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
  if (!match || text === "") throw new RangeError(`not a duration: "${text}"`);
  return UNITS.reduce((sum, [, size], index) => sum + (match[index + 1] ? Number(match[index + 1]) * size : 0), 0);
}

function formatDuration(seconds) {
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0) throw new RangeError("the seconds must be a whole number of 0 or more");
  if (seconds === 0) return "0s";
  let rest = seconds;
  let text = "";
  for (const [letter, size] of UNITS) {
    const count = Math.floor(rest / size);
    if (count > 0) text += `${count}${letter}`;
    rest -= count * size;
  }
  return text;
}

module.exports = { parseDuration, formatDuration };
