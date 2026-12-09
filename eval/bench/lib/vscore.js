// Score of a Verilog test bench. Usage: vvp sim.vvp | node vscore.js <number of cases>
// The test bench prints one line for each case: "CASE <name> PASS" or "CASE <name> FAIL".
// The score "passed/total" goes to the file $SCORE_FILE at the start and after each case line, so a simulation that
// does not end keeps the points of the cases before. Exit status 0 only when every planned case passed.
const fs = require("node:fs");
const readline = require("node:readline");

const planned = Number(process.argv[2]);
if (!Number.isInteger(planned) || planned < 1) {
  console.error("vscore.js: usage: node vscore.js <number of cases>");
  process.exit(1);
}

const seen = new Map(); // case name -> passed; a case that fails one time stays failed
const passedCount = () => [...seen.values()].filter(Boolean).length;
const writeScore = () => {
  if (process.env.SCORE_FILE) fs.writeFileSync(process.env.SCORE_FILE, `${Math.min(passedCount(), planned)}/${planned}\n`);
};

writeScore();
readline
  .createInterface({ input: process.stdin, crlfDelay: Infinity })
  .on("line", (line) => {
    const match = /^CASE (\S+) (PASS|FAIL)\s*$/.exec(line.trim());
    if (!match) return;
    const before = seen.get(match[1]);
    seen.set(match[1], match[2] === "PASS" && before !== false);
    console.log(`${seen.get(match[1]) ? "ok   " : "FAIL "} ${match[1]}`);
    writeScore();
  })
  .on("close", () => {
    console.log(`SCORE: ${Math.min(passedCount(), planned)}/${planned}`);
    process.exit(seen.size === planned && passedCount() === planned ? 0 : 1);
  });
