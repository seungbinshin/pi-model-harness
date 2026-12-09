#!/usr/bin/env node
"use strict";

// Prints a correct event log for tests with large inputs. The same arguments give the same log.
// Usage: node tools/gen.js <number of events> [seed]
const count = Number(process.argv[2]);
let state = Number(process.argv[3] ?? 1) >>> 0;
if (!Number.isInteger(count) || count < 1) {
  console.error("usage: node tools/gen.js <number of events> [seed]");
  process.exit(2);
}

// A small random number generator (the same on every computer).
function random(limit) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state % limit;
}

const SKUS = 2000;
const onHand = new Array(SKUS).fill(0);
const received = new Array(SKUS).fill(false);
const lines = [];
const start = Date.UTC(2026, 0, 1);
for (let i = 0; i < count; i++) {
  const date = new Date(start + Math.floor(i / 400) * 86400000).toISOString().slice(0, 10);
  const index = random(SKUS);
  const sku = `part-${String(index).padStart(4, "0")}`;
  const kind = random(10);
  if (!received[index] || onHand[index] === 0 || kind < 4) {
    const quantity = 1 + random(50);
    onHand[index] += quantity;
    received[index] = true;
    lines.push(`${date} receive ${sku} ${quantity} @${(1 + random(900)) / 100}`);
  } else if (kind < 8) {
    const quantity = 1 + random(onHand[index]);
    onHand[index] -= quantity;
    lines.push(`${date} ship ${sku} ${quantity}`);
  } else if (kind < 9) {
    const quantity = 1 + random(5);
    onHand[index] += quantity;
    lines.push(`${date} return ${sku} ${quantity}`);
  } else {
    const change = random(2) === 0 ? 1 + random(3) : -(1 + random(Math.min(3, onHand[index])));
    onHand[index] += change;
    lines.push(`${date} adjust ${sku} ${change > 0 ? "+" : ""}${change}`);
  }
}
process.stdout.write(`${lines.join("\n")}\n`);
