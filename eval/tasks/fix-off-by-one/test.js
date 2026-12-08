// The test of the task fix-off-by-one. check.sh compares this file with the copy in the work directory.
const assert = require("node:assert/strict");
const sum = require("./sum.js");

assert.equal(sum([]), 0);
assert.equal(sum([5]), 5);
assert.equal(sum([1, 2, 3]), 6);
assert.equal(sum([10, -4, 7, 1]), 14);
console.log("all tests passed");
