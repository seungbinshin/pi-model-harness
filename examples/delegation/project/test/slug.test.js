"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { slug } = require("../src/slug.js");

test("slug: lower case, one - for each group of other characters, no - at the ends", () => {
  assert.equal(slug("Hello, World!"), "hello-world");
  assert.equal(slug("  A  B "), "a-b");
  assert.equal(slug("already-a-slug"), "already-a-slug");
  assert.equal(slug("Version 2.0 (beta)"), "version-2-0-beta");
});

test("slug: a text with no letter and no digit gives an empty text", () => {
  assert.equal(slug(""), "");
  assert.equal(slug("---"), "");
  assert.equal(slug(" ! "), "");
});
