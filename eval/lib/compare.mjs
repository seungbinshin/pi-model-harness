// Blind pair comparison of kept artifacts: the functions that do not read or write a file.
// eval/compare.mjs reads the artifacts, calls these functions, and writes the page and the key.

/** A small random number generator with a seed. The same seed gives the same sequence. Each value is >= 0 and < 1. */
export function mulberry32(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** A shuffled copy of the list (Fisher-Yates). */
export function shuffle(list, random) {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/**
 * The pairs of runs that the two variants have with the same task and the same run number.
 * @param {{ task: string, n: number, dir: string }[]} aRuns
 * @param {{ task: string, n: number, dir: string }[]} bRuns
 * @returns {{ task: string, n: number, a: string, b: string }[]} sorted by task, then by run number
 */
export function pairRuns(aRuns, bRuns) {
	const keyOf = (run) => `${run.task}\u0000${run.n}`;
	const others = new Map(bRuns.map((run) => [keyOf(run), run]));
	return aRuns
		.filter((run) => others.has(keyOf(run)))
		.map((run) => ({ task: run.task, n: run.n, a: run.dir, b: others.get(keyOf(run)).dir }))
		.sort((x, y) => (x.task < y.task ? -1 : x.task > y.task ? 1 : x.n - y.n));
}

/**
 * Put the pairs in a random sequence, and put variant a on a random side of each pair.
 * @returns the pairs with `id` ("p1" is the first pair of the page) and `left` ("a" | "b": the variant of the left side)
 */
export function assignSides(pairs, random) {
	return shuffle(pairs, random).map((pair, index) => ({ ...pair, id: `p${index + 1}`, left: random() < 0.5 ? "a" : "b" }));
}

/**
 * The exact sign test: the two-sided p value for k of n when each of the two results has the chance 0.5.
 * A small p value shows that a difference of this size is not usual when the two sides are equal.
 */
export function signTest(k, n) {
	if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) throw new Error(`signTest: ${k} of ${n} is not a count`);
	if (n === 0) return 1;
	const low = Math.min(k, n - k);
	let term = 0.5 ** n;
	let sum = 0;
	for (let i = 0; i <= low; i++) {
		sum += term;
		term = (term * (n - i)) / (i + 1);
	}
	return Math.min(1, 2 * sum);
}

const CHOICES = ["left", "right", "same"];

/**
 * Count the choices for each variant.
 * @param {{ pairs: { id: string, task: string, left: "a" | "b" }[] }} key the contents of compare-key.json
 * @param {Record<string, string>} choices pair id -> "left" | "right" | "same"
 */
export function scoreChoices(key, choices) {
	const known = new Set(key.pairs.map((pair) => pair.id));
	for (const [id, choice] of Object.entries(choices)) {
		if (!known.has(id)) throw new Error(`unknown pair ${id}`);
		if (!CHOICES.includes(choice)) throw new Error(`the choice of ${id} must be "left", "right" or "same"`);
	}
	const zero = () => ({ pairs: 0, a: 0, b: 0, same: 0, undecided: 0 });
	const total = zero();
	const byTask = new Map();
	for (const pair of key.pairs) {
		if (!byTask.has(pair.task)) byTask.set(pair.task, zero());
		const choice = choices[pair.id];
		const field = choice === undefined ? "undecided" : choice === "same" ? "same" : choice === "left" ? pair.left : pair.left === "a" ? "b" : "a";
		for (const counts of [byTask.get(pair.task), total]) {
			counts.pairs++;
			counts[field]++;
		}
	}
	const rows = [...byTask.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([task, counts]) => ({ task, ...counts }));
	return { rows, total, p: signTest(total.a, total.a + total.b) };
}

const escapeHtml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fileHtml(file) {
	const name = `<div class="file-name">${escapeHtml(file.name)}</div>`;
	// allow-forms: without it the browser does not send the submit event, and the script of a form page cannot show its messages.
	// The form cannot send data: the policy of the page (form-action 'none') applies to the frame also.
	if (file.kind === "html") return `${name}<div class="frame"><iframe sandbox="allow-scripts allow-forms" srcdoc="${escapeHtml(file.content)}" title="${escapeHtml(file.name)}"></iframe></div>`;
	if (file.kind === "image") return `${name}<img src="${escapeHtml(file.content)}" alt="${escapeHtml(file.name)}">`;
	return `${name}<pre>${escapeHtml(file.content)}</pre>`;
}

const sideHtml = (label, files) => `<div class="side"><h3>${label}</h3>${files.length > 0 ? files.map(fileHtml).join("") : '<p class="none">No file.</p>'}</div>`;

function pairHtml(pair) {
	if (!/^p\d+$/.test(pair.id)) throw new Error(`pair id "${pair.id}" is not "p" + a number`);
	const radio = (value, label) => `<label><input type="radio" name="${pair.id}" value="${value}"> ${label}</label>`;
	const prompt = typeof pair.prompt === "string" && pair.prompt !== "" ? `<details><summary>The request</summary><pre>${escapeHtml(pair.prompt)}</pre></details>` : "";
	return `<section class="pair" data-pair="${pair.id}">
<h2>${pair.id} <span class="task">${escapeHtml(pair.task)}</span></h2>
${prompt}
<div class="sides">${sideHtml("Left", pair.left)}${sideHtml("Right", pair.right)}</div>
<fieldset><legend>Which side is better?</legend>${radio("left", "Left")}${radio("same", "Same")}${radio("right", "Right")}</fieldset>
</section>`;
}

const STYLE = `
:root { color-scheme: light dark; --line: #8884; --soft: #8882; --accent: #2563eb; }
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 system-ui, sans-serif; }
header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; padding: 10px 16px; background: Canvas; border-bottom: 1px solid var(--line); }
header h1 { margin: 0; font-size: 16px; }
header .grow { flex: 1; }
button { font: inherit; padding: 6px 12px; border: 1px solid var(--accent); border-radius: 6px; background: var(--accent); color: #fff; cursor: pointer; }
main { padding: 8px 16px 48px; }
.help { max-width: 70em; color: GrayText; }
.pair { margin: 24px 0; padding-top: 12px; border-top: 2px solid var(--line); }
.pair h2 { margin: 0 0 8px; font-size: 16px; }
.pair .task { font-weight: normal; color: GrayText; }
.pair.done h2::after { content: " \\2713"; color: var(--accent); }
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
body.stacked .sides { grid-template-columns: 1fr; }
.side { min-width: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.side h3 { margin: 0; padding: 6px 10px; font-size: 13px; background: var(--soft); }
.file-name { padding: 4px 10px; font-size: 12px; color: GrayText; border-top: 1px solid var(--line); }
.frame { overflow: auto; background: #fff; }
iframe { display: block; width: 100%; height: 75vh; border: 0; background: #fff; }
body.phone .frame { background: var(--soft); }
body.phone iframe { width: 390px; height: 720px; margin: 0 auto; }
img { display: block; max-width: 100%; }
pre { margin: 0; padding: 10px; max-height: 60vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.45 ui-monospace, monospace; }
.none { margin: 0; padding: 10px; color: GrayText; }
details { margin: 0 0 8px; }
summary { cursor: pointer; color: GrayText; }
fieldset { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 10px 0 0; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
legend { padding: 0 6px; }
@media (max-width: 800px) { .sides { grid-template-columns: 1fr; } }
`;

// The script of the page. It keeps the choices in the page and, when the browser lets it, in the local storage of the browser.
const SCRIPT = `
(() => {
	const pageId = document.body.dataset.page;
	const storeKey = pageId ? "compare-choices:" + pageId : null;
	const pairs = [...document.querySelectorAll("section.pair")];
	let choices = {};
	try { if (storeKey) choices = JSON.parse(localStorage.getItem(storeKey) || "{}") || {}; } catch { choices = {}; }
	const count = document.getElementById("count");
	const show = () => {
		let chosen = 0;
		for (const pair of pairs) {
			const choice = choices[pair.dataset.pair];
			pair.classList.toggle("done", Boolean(choice));
			if (choice) chosen++;
			for (const input of pair.querySelectorAll("input[type=radio]")) input.checked = input.value === choice;
		}
		count.textContent = chosen + " of " + pairs.length + " pairs have a choice";
	};
	document.addEventListener("change", (event) => {
		const input = event.target;
		if (input.type === "radio" && input.checked) {
			choices[input.name] = input.value;
			try { if (storeKey) localStorage.setItem(storeKey, JSON.stringify(choices)); } catch {}
			show();
		} else if (input.id === "stacked" || input.id === "phone") document.body.classList.toggle(input.id, input.checked);
	});
	document.getElementById("save").addEventListener("click", () => {
		const text = JSON.stringify({ choices }, null, 2) + "\\n";
		const link = document.createElement("a");
		link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
		link.download = "compare-choices.json";
		document.body.append(link);
		link.click();
		link.remove();
	});
	show();
})();
`;

/**
 * The comparison page as one HTML text. The page has no name and no path of a variant: it shows only the id, the task,
 * the request and the files of each pair. A network address cannot be loaded from the page or from a shown HTML file.
 * @param {{ title: string, pageId?: string, pairs: { id: string, task: string, prompt?: string, left: { name: string, kind: "html" | "image" | "text", content: string }[], right: { name: string, kind: "html" | "image" | "text", content: string }[] }[] }} input
 */
export function renderPage({ title, pageId = "", pairs }) {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body data-page="${escapeHtml(pageId)}">
<header>
<h1>${escapeHtml(title)}</h1>
<span id="count"></span>
<span class="grow"></span>
<label><input type="checkbox" id="stacked"> One below the other</label>
<label><input type="checkbox" id="phone"> Phone width</label>
<button type="button" id="save">Save the choices</button>
</header>
<main>
<p class="help">Each pair shows the results of two variants for the same task and the same run number. The side of a variant is random for each pair. Select the better side, or "Same". Then select "Save the choices": the browser saves the file compare-choices.json. Give that file and the key file to <code>eval/compare.mjs --score</code>.</p>
${pairs.map(pairHtml).join("\n")}
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
