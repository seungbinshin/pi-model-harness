// Unit tests of eval/bench/lib/htmlcheck.js, the check of the design tasks. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import htmlcheck from "../../eval/bench/lib/htmlcheck.js";

const { check, pageText } = htmlcheck;
const tool = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "eval", "bench", "lib", "htmlcheck.js");

const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Title text</title>
<style>.a { color: red; } /* style text */ @media (prefers-color-scheme: dark) { .a { color: blue; } }</style></head>
<body>
<!-- comment text -->
<h1>Harbor<b>line</b> <i>Cloud</i></h1>
<div id="summary"><span class="n">5</span><span>operational</span> <b>1</b> outage <span>1</span><span>5 queued</span></div>
<ul id="list"><li>API Gateway &amp; Proxy<li>Uptime 99.98%<li>Price &#36;1,200</ul>
<form><label for="email">Email</label><input id="email" type="email" required>
<label>Plan <select id="plan"><option>Free</option></select></label>
<input id="orphan"></form>
<svg id="chart" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/><rect width="2" height="2"/><text>Bars</text></svg>
<a href="#summary">To the summary</a> <img src="data:image/png;base64,AAAA" alt="">
<template><p>template text</p></template>
<script>const hidden = "script text"; if (1 > 0) document.title = "<p>markup in script</p>";</script>
</body></html>`;

const passes = (rule: object, html: string | null = page) => check(html, [rule])[0].pass;

test("pageText: the text of the elements of the body, and no text of the head, a comment, a style, a script or a template", () => {
	const text = pageText(page);
	for (const part of ["Cloud", "API Gateway & Proxy", "Uptime 99.98%", "Price $1,200", "Bars", "To the summary"]) assert.ok(text.includes(part), `${part} is not in: ${text}`);
	for (const part of ["Title text", "style text", "comment text", "template text", "script text", "markup in script"]) assert.ok(!text.includes(part), `${part} is in: ${text}`);
});

test("text: letter case, spaces and the borders of elements make no difference", () => {
	assert.equal(passes({ text: "harborline cloud" }), true);
	assert.equal(passes({ text: "HarborlineCloud" }), true);
	assert.equal(passes({ text: "5 operational" }), true);
	assert.equal(passes({ text: ["1 outage", "API Gateway", "99.98%"] }), true);
	assert.equal(passes({ text: ["1 outage", "not in the page"] }), false);
	assert.equal(passes({ text: "script text" }), false);
});

test("text: a number is found only as a full number", () => {
	assert.equal(passes({ text: "5 queued" }), true, "1 and 5 are two elements: the number is 5");
	assert.equal(passes({ text: "9.98%" }), false);
	assert.equal(passes({ text: "98%" }), false);
	assert.equal(passes({ text: "99.9" }), false);
	assert.equal(passes({ text: "200" }), false);
	assert.equal(passes({ text: "$1,200" }), true);
	assert.equal(passes({ text: "1 outage" }, "<body>11 outages</body>"), false);
	assert.equal(passes({ text: "1 outage" }, "<body>Now: 1 outage.</body>"), true);
	// Two numbers with a space between them in the rule are two numbers in the page also.
	assert.equal(passes({ text: "2026-03-14 09:30 UTC" }, "<body>Updated <time>2026-03-14 09:30 UTC</time></body>"), true);
	assert.equal(passes({ text: "1 5 queued" }), true);
	assert.equal(passes({ text: "14 09" }, "<body>1409</body>"), false);
	assert.equal(passes({ text: "1409" }, "<body>14 09</body>"), false);
});

test("id: the element is there, with the tag, the attributes and the text of the rule", () => {
	assert.equal(passes({ id: "summary" }), true);
	assert.equal(passes({ id: "nope" }), false);
	assert.equal(passes({ id: "email", tag: "input", attr: { type: "EMAIL", required: true } }), true);
	assert.equal(passes({ id: "email", tag: "select" }), false);
	assert.equal(passes({ id: "email", attr: { type: "text" } }), false);
	assert.equal(passes({ id: "email", attr: { disabled: true } }), false);
	assert.equal(passes({ id: "summary", text: ["5 operational", "1 outage"] }), true);
	assert.equal(passes({ id: "list", text: "Uptime 99.98%" }), true);
	assert.equal(passes({ id: "list", text: "Harborline" }), false, "the text is in the page but not in the element");
});

test("tag: one element with the tag agrees with the rule", () => {
	assert.equal(passes({ tag: "h1" }), true);
	assert.equal(passes({ tag: "H1", text: "cloud" }), true);
	assert.equal(passes({ tag: "table" }), false);
	assert.equal(passes({ tag: "li", text: "Harborline" }), false);
	assert.equal(passes({ tag: "li", text: "Price" }), true, "an li with no end tag ends at the next li");
	assert.equal(passes({ tag: "li", text: ["API Gateway", "Price"] }), false, "the two texts are in two li elements");
	assert.equal(passes({ tag: "input", attr: { type: "email" } }), true);
	assert.equal(passes({ tag: "input", attr: { type: "date" } }), false);
});

test("count: the smallest number of elements in the element or in the page", () => {
	assert.equal(passes({ id: "chart", tag: "svg", count: { rect: 2 } }), true);
	assert.equal(passes({ id: "chart", count: { rect: 3 } }), false);
	assert.equal(passes({ count: { li: 3, label: 2 } }), true);
	assert.equal(passes({ count: { li: 4 } }), false);
	assert.equal(passes({ id: "list", count: { rect: 1 } }), false);
});

test("order: the texts are in the element or in the page in the sequence of the rule", () => {
	assert.equal(passes({ id: "list", order: ["API Gateway", "Uptime", "$1,200"] }), true);
	assert.equal(passes({ id: "list", order: ["Uptime", "API Gateway"] }), false);
	assert.equal(passes({ id: "list", order: ["API Gateway", "not in the list"] }), false);
	assert.equal(passes({ order: ["Harborline", "5 operational", "Bars"] }), true);
	assert.equal(passes({ order: ["1 outage", "1 outage"] }), false, "the text is in the page one time only");
	assert.equal(passes({ order: ["b", "a b"] }, "<body>a b a b</body>"), true, "a later place of a text is used when the first place is too early");
	assert.equal(passes({ id: "summary", order: ["5 operational", "15 queued"] }), false, "a number is found only as a full number");
});

test("labelFor: a label names the field with for, or the field is in the label", () => {
	assert.equal(passes({ labelFor: "email" }), true);
	assert.equal(passes({ labelFor: "plan" }), true);
	assert.equal(passes({ labelFor: "orphan" }), false);
	assert.equal(passes({ labelFor: "missing" }), false);
});

test("viewport, maxBytes and source", () => {
	assert.equal(passes({ viewport: true }), true);
	assert.equal(passes({ viewport: true }, "<head><meta name=viewport content='initial-scale=1'></head>"), false);
	assert.equal(passes({ viewport: true }, "<body>viewport width=device-width</body>"), false);
	assert.equal(passes({ maxBytes: 100000 }), true);
	assert.equal(passes({ maxBytes: 100 }), false);
	assert.equal(passes({ maxBytes: 12 }, "한한한한"), true, "the limit is in bytes");
	assert.equal(passes({ maxBytes: 11 }, "한한한한"), false);
	assert.equal(passes({ source: "prefers-color-scheme" }), true);
	assert.equal(passes({ source: ["@MEDIA", "color-scheme: dark"] }), true);
	assert.equal(passes({ source: "max-width" }), false);
});

test("no external: an address of a network in src, href or url() and an @import are refused", () => {
	assert.equal(passes({ no: "external" }), true, "the xmlns of an svg, a data address and a link in the page are permitted");
	const withPart = (part: string) => passes({ no: "external" }, `<html><head>${part}</head><body><p>See https://example.com for more.</p></body></html>`);
	assert.equal(withPart(""), true, "an address in the text of the page is not a resource");
	assert.equal(withPart('<link rel="stylesheet" href="https://cdn.example/x.css">'), false);
	assert.equal(withPart("<script src=//cdn.example/x.js></script>"), false);
	assert.equal(withPart("<img src='HTTP://example.com/y.png'>"), false);
	assert.equal(withPart('<a href=" https://example.com">x</a>'), false);
	assert.equal(withPart(`<p style="background: url( 'https://example.com/y.png' )">x</p>`), false);
	assert.equal(withPart("<style>.a { background: url(//example.com/y.png); }</style>"), false);
	assert.equal(withPart('<style>@import "local.css";</style>'), false);
	assert.equal(withPart('<a href="mailto:a@example.com">x</a><a href="#top">y</a><p style="fill: url(#grad)">z</p><img src="data:image/gif;base64,AA">'), true);
});

test("a page that is not there fails every rule, and a rule with an unknown word is an error", () => {
	const results = check(null, [{ maxBytes: 100000 }, { no: "external" }, { text: "a" }]);
	assert.deepEqual(results.map((r: { pass: boolean }) => r.pass), [false, false, false]);
	assert.throws(() => check(page, [{ txt: "a" }]), /unknown word "txt"/);
	assert.throws(() => check(page, [{}]), /empty rule/);
	assert.throws(() => check(page, [{ no: "scripts" }]), /"no" can be "external" only/);
	assert.throws(() => check(page, [{ attr: { type: "email" } }]), /"attr" needs "id" or "tag"/);
});

test("the command writes the score and ends with status 0 only when every rule passes", () => {
	const dir = mkdtempSync(join(tmpdir(), "htmlcheck-"));
	try {
		const rules = join(dir, "rules.json");
		const score = join(dir, "score.txt");
		writeFileSync(rules, JSON.stringify([{ viewport: true }, { text: "Harborline Cloud" }, { id: "nope" }]));
		const run = () => spawnSync(process.execPath, [tool, rules], { cwd: dir, encoding: "utf8", env: { ...process.env, SCORE_FILE: score } });
		const missing = run();
		assert.equal(missing.status, 1);
		assert.equal(readFileSync(score, "utf8").trim(), "0/3");
		assert.match(missing.stdout, /index\.html is not there/);
		writeFileSync(join(dir, "index.html"), page);
		const partial = run();
		assert.equal(partial.status, 1);
		assert.equal(readFileSync(score, "utf8").trim(), "2/3");
		assert.match(partial.stdout, /^not ok 3 /m);
		writeFileSync(rules, JSON.stringify([{ viewport: true }, { text: "Harborline Cloud" }]));
		const full = run();
		assert.equal(full.status, 0);
		assert.equal(readFileSync(score, "utf8").trim(), "2/2");
		writeFileSync(rules, JSON.stringify([{ txt: "a" }]));
		const bad = run();
		assert.equal(bad.status, 2);
		assert.match(bad.stderr, /unknown word "txt"/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
