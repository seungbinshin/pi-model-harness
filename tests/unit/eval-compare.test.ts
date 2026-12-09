// Unit tests of eval/lib/compare.mjs. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { assignSides, mulberry32, pairRuns, renderPage, scoreChoices, shuffle, signTest } from "../../eval/lib/compare.mjs";

const run = (task: string, n: number, variant: string) => ({ task, n, dir: `/results/${variant}/${task}-${n}.artifacts` });

test("mulberry32: the same seed gives the same sequence, another seed gives another sequence", () => {
	const a = mulberry32(1);
	const b = mulberry32(1);
	const c = mulberry32(2);
	const first = [a(), a(), a()];
	assert.deepEqual(first, [b(), b(), b()]);
	assert.notDeepEqual(first, [c(), c(), c()]);
	assert.ok(first.every((value) => value >= 0 && value < 1));
});

test("shuffle: a copy with the same items; the input is not changed", () => {
	const input = [1, 2, 3, 4, 5, 6, 7, 8];
	const out = shuffle(input, mulberry32(3));
	assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8]);
	assert.deepEqual([...out].sort((x, y) => x - y), input);
	assert.notDeepEqual(out, input);
	assert.deepEqual(shuffle(input, mulberry32(3)), out);
});

test("pairRuns: only the task and run numbers that both variants have, sorted by task and number", () => {
	const a = [run("t2", 1, "a"), run("t1", 2, "a"), run("t1", 1, "a"), run("only-a", 1, "a")];
	const b = [run("t1", 1, "b"), run("t1", 2, "b"), run("t2", 1, "b"), run("t2", 2, "b")];
	assert.deepEqual(pairRuns(a, b), [
		{ task: "t1", n: 1, a: "/results/a/t1-1.artifacts", b: "/results/b/t1-1.artifacts" },
		{ task: "t1", n: 2, a: "/results/a/t1-2.artifacts", b: "/results/b/t1-2.artifacts" },
		{ task: "t2", n: 1, a: "/results/a/t2-1.artifacts", b: "/results/b/t2-1.artifacts" },
	]);
});

test("assignSides: each pair gets one id and one side for variant a; a seed gives the same result again", () => {
	const pairs = pairRuns([1, 2, 3, 4, 5, 6, 7, 8].map((n) => run("t", n, "a")), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => run("t", n, "b")));
	const sided = assignSides(pairs, mulberry32(7));
	assert.deepEqual(sided.map((pair) => pair.id), ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"]);
	assert.deepEqual(sided.map((pair) => pair.n).sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
	assert.ok(sided.every((pair) => pair.left === "a" || pair.left === "b"));
	assert.ok(sided.some((pair) => pair.left === "a") && sided.some((pair) => pair.left === "b"), "all pairs have variant a on one side");
	assert.notDeepEqual(sided.map((pair) => pair.n), [1, 2, 3, 4, 5, 6, 7, 8], "the order of the pairs is not shuffled");
	assert.deepEqual(assignSides(pairs, mulberry32(7)), sided);
});

test("signTest: the two-sided exact p value for k of n with the chance 0.5", () => {
	assert.equal(signTest(0, 0), 1);
	assert.equal(signTest(5, 5), 0.0625);
	assert.equal(signTest(0, 5), 0.0625);
	assert.equal(signTest(5, 10), 1);
	assert.equal(signTest(9, 10), 0.021484375);
	assert.equal(signTest(1, 10), 0.021484375);
	assert.ok(Math.abs(signTest(14, 20) - 0.1153183) < 1e-6);
});

const key: { a: string; b: string; pairs: { id: string; task: string; n: number; left: "a" | "b" }[] } = {
	a: "default",
	b: "current",
	pairs: [
		{ id: "p1", task: "t1", n: 1, left: "a" },
		{ id: "p2", task: "t1", n: 2, left: "b" },
		{ id: "p3", task: "t2", n: 1, left: "b" },
		{ id: "p4", task: "t2", n: 2, left: "a" },
	],
};

test("scoreChoices: left and right are counted for the variant of that side", () => {
	const result = scoreChoices(key, { p1: "left", p2: "left", p3: "right", p4: "same" });
	assert.deepEqual(result.rows, [
		{ task: "t1", pairs: 2, a: 1, b: 1, same: 0, undecided: 0 },
		{ task: "t2", pairs: 2, a: 1, b: 0, same: 1, undecided: 0 },
	]);
	assert.deepEqual(result.total, { pairs: 4, a: 2, b: 1, same: 1, undecided: 0 });
	assert.equal(result.p, signTest(2, 3));
});

test("scoreChoices: a pair without a choice is undecided; an unknown pair or choice is an error", () => {
	const result = scoreChoices(key, { p1: "right" });
	assert.deepEqual(result.total, { pairs: 4, a: 0, b: 1, same: 0, undecided: 3 });
	assert.throws(() => scoreChoices(key, { p9: "left" }), /unknown pair p9/);
	assert.throws(() => scoreChoices(key, { p1: "best" }), /the choice of p1 must be "left", "right" or "same"/);
});

test("renderPage: one section for each pair with the files of the two sides", () => {
	const html = renderPage({
		title: "Blind <comparison>",
		pageId: "page-1",
		pairs: [
			{ id: "p1", task: "d-task", prompt: "Make a page with <b>.", left: [{ name: "index.html", kind: "html", content: '<p class="x">left & "quoted"</p>' }], right: [{ name: "notes.txt", kind: "text", content: "right <b>text</b>" }] },
			{ id: "p2", task: "d-task", left: [], right: [{ name: "shot.png", kind: "image", content: "data:image/png;base64,AAAA" }] },
		],
	});
	assert.match(html, /^<!DOCTYPE html>/);
	assert.match(html, /<title>Blind &lt;comparison&gt;<\/title>/);
	assert.match(html, /data-pair="p1"/);
	assert.match(html, /data-pair="p2"/);
	// allow-forms: without it the browser does not send the submit event, and the script of a form page cannot show its messages.
	assert.match(html, /<iframe sandbox="allow-scripts allow-forms" srcdoc="&lt;p class=&quot;x&quot;&gt;left &amp; &quot;quoted&quot;&lt;\/p&gt;"/);
	assert.match(html, /right &lt;b&gt;text&lt;\/b&gt;/);
	assert.match(html, /Make a page with &lt;b&gt;\./);
	assert.match(html, /<img src="data:image\/png;base64,AAAA"/);
	assert.match(html, /no file/i);
	assert.match(html, /compare-choices\.json/);
	assert.equal((html.match(/<input type="radio"/g) ?? []).length, 6, "three choices for each pair");
});

test("renderPage: a page cannot load a resource from a network address", () => {
	const html = renderPage({ title: "t", pairs: [{ id: "p1", task: "d-task", left: [], right: [] }] });
	assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]*">/);
	assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//);
});

test("renderPage: only the id, the task, the prompt and the files of a pair go into the page", () => {
	// A pair of assignSides has the directories of the two variants and the side of variant a. None of them can be in the page.
	const pair = { id: "p1", task: "d-task", n: 2, a: "/results/variant-alpha/d-task-2.artifacts", b: "/results/variant-beta/d-task-2.artifacts", side: "variant-alpha", left: [], right: [] };
	const html = renderPage({ title: "t", pairs: [pair] });
	assert.doesNotMatch(html, /variant-alpha|variant-beta|\.artifacts/);
});

test("renderPage: a pair id that is not p + number is an error", () => {
	assert.throws(() => renderPage({ title: "t", pairs: [{ id: 'p1" onload="x', task: "d-task", left: [], right: [] }] }), /pair id/);
});
