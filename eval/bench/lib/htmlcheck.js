// The check of the design tasks of the bench pack: rules for one HTML file. Only Node is necessary, and no script of the page runs.
// Usage: node htmlcheck.js <rules.json> [<file>]      <file> is index.html of the current directory when it is not given.
// rules.json is a list of rules. Each rule is one point. The score "passed/total" goes to $SCORE_FILE.
// Exit status: 0 when every rule passes, 1 when a rule fails, 2 when the rules cannot be used.
//
// A rule is an object. Every part of a rule must be true.
//   { "viewport": true }             a meta element with the name "viewport" has "width=device-width"
//   { "maxBytes": 40000 }            the file is not larger
//   { "no": "external" }             no src, href or CSS url() with an address that starts with http://, https:// or //, and no @import
//   { "source": "x" }                the text of the file has x. A list: it has each item.
//   { "labelFor": "email" }          a label element names the element with this id with "for", or that element is in a label element
//   { "text": "x" }                  the text of the page has x. A list: it has each item.
//   { "order": ["x", "y"] }          the text of the page has x and, after it, y
//   { "count": { "li": 3 } }         the page has 3 or more li elements
//   { "id": "x", ... }               an element has the id x. With "tag": it is this element. With "attr": it has these attributes
//                                    (true: the attribute is there; a text: the value is equal). "text", "order" and "count" then look in this element only.
//   { "tag": "li", ... }             (without "id") one element with this tag agrees with "attr", "text", "order" and "count"
// The text of the page is the text of the elements of the body: not the head, a comment, a style, a script, a template or a noscript element.
// A text of a rule is found when the letters are equal: letter case, spaces and the borders of elements make no difference.
// A text that starts or ends with a digit is found only as a full number: "5 open" is not found in "15 open".
"use strict";
const fs = require("node:fs");

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title"]);
const NO_TEXT = new Set(["script", "style", "template", "noscript", "head", "title"]);
// The start of the element on the left ends an open element on the right that has no end tag.
const ENDS = {
  li: ["li"],
  option: ["option"],
  optgroup: ["option", "optgroup"],
  dt: ["dt", "dd"],
  dd: ["dt", "dd"],
  td: ["td", "th"],
  th: ["td", "th"],
  tr: ["td", "th", "tr"],
  tbody: ["td", "th", "tr", "thead", "tbody"],
  tfoot: ["td", "th", "tr", "tbody"],
};
const ENDS_P = new Set("address article aside blockquote details div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul".split(" "));
const ADDRESS_ATTRS = ["src", "href", "srcset", "poster", "data", "action", "formaction", "xlink:href", "background"];
const WORDS = ["text", "order", "id", "tag", "attr", "count", "labelFor", "viewport", "maxBytes", "no", "source"];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", mdash: "—", ndash: "–", hellip: "…", times: "×", minus: "−", plusmn: "±", deg: "°", euro: "€", pound: "£", yen: "¥", cent: "¢", larr: "←", rarr: "→", uarr: "↑", darr: "↓", laquo: "«", raquo: "»", check: "✓", cross: "✗" };
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (all, name) => {
    if (name[0] !== "#") return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : all;
    const code = name[1].toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

function attributes(raw) {
  const attrs = {};
  const pattern = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = pattern.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    if (!Object.hasOwn(attrs, name)) attrs[name] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

/** The elements of an HTML text as a tree. The parser is tolerant: it does not stop on a text that is not correct HTML. */
function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null, raw: "" };
  const all = [];
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const open = (tag, attrs) => {
    while (stack.length > 1 && ((ENDS[tag] ?? []).includes(top().tag) || (top().tag === "p" && ENDS_P.has(tag)))) stack.pop();
    const node = { tag, attrs, children: [], parent: top(), raw: "" };
    top().children.push(node);
    all.push(node);
    return node;
  };
  const close = (tag) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].tag === tag) {
        stack.length = i;
        return;
      }
    }
  };
  const text = (value) => {
    if (value.trim() !== "") top().children.push(decode(value));
  };
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      text(html.slice(i));
      break;
    }
    if (lt > i) text(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][^\s/>]*)/.exec(html.slice(lt, lt + 100));
    if (!m) {
      if (html[lt + 1] === "!" || html[lt + 1] === "?") {
        const end = html.indexOf(">", lt);
        i = end === -1 ? n : end + 1;
      } else {
        text("<");
        i = lt + 1;
      }
      continue;
    }
    let j = lt + m[0].length;
    let quote = "";
    for (; j < n; j++) {
      const c = html[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    const rawAttrs = html.slice(lt + m[0].length, j);
    const tag = m[2].toLowerCase();
    i = j + 1;
    if (m[1]) {
      close(tag);
      continue;
    }
    const node = open(tag, attributes(rawAttrs));
    if (RAW.has(tag)) {
      const rest = html.slice(i);
      const end = new RegExp(`</${tag}\\s*>`, "i").exec(rest);
      node.raw = end ? rest.slice(0, end.index) : rest;
      if (tag === "textarea") node.children.push(decode(node.raw));
      i = end ? i + end.index + end[0].length : n;
    } else if (!VOID.has(tag) && !/\/\s*$/.test(rawAttrs)) stack.push(node);
  }
  return { root, all };
}

function textOf(node) {
  const parts = [];
  const walk = (parent) => {
    for (const child of parent.children) {
      if (typeof child === "string") parts.push(child);
      else if (!NO_TEXT.has(child.tag)) walk(child);
    }
  };
  walk(node);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
function descendants(node, tag) {
  let count = 0;
  const walk = (parent) => {
    for (const child of parent.children) {
      if (typeof child === "string") continue;
      if (child.tag === tag) count++;
      walk(child);
    }
  };
  walk(node);
  return count;
}

/**
 * The position after the first place of the needle in the text at or after `from`, or -1 when it is not there.
 * Letter case and spaces make no difference. A needle that starts or ends with a digit is found only as a full number.
 */
function findText(haystack, needle, from = 0) {
  const words = String(needle).trim().split(/\s+/).filter(Boolean);
  const chars = [...words.join("")];
  if (chars.length === 0) throw new Error("a rule has an empty text");
  // Spaces can be between two characters of the needle, but not in a number: "15" is not found in "1 5".
  // Two numbers with a space between them in the needle ("14 09") must have a space in the text also.
  const inNumber = (a, b) => (/\d/.test(a) && /[\d.,]/.test(b)) || (/[.,]/.test(a) && /\d/.test(b));
  const escape = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordPattern = (word) => [...word].map((c, index, all) => (index > 0 && !inNumber(all[index - 1], c) ? "\\s*" : "") + escape(c)).join("");
  const source = words.map((word, index) => (index === 0 ? "" : inNumber(words[index - 1].slice(-1), word[0]) ? "\\s+" : "\\s*") + wordPattern(word)).join("");
  const pattern = new RegExp(source, "gi");
  const digitFirst = /\d/.test(chars[0]);
  const digitLast = /\d/.test(chars[chars.length - 1]);
  pattern.lastIndex = from;
  let m;
  while ((m = pattern.exec(haystack)) !== null) {
    const before = haystack.slice(Math.max(0, m.index - 2), m.index);
    const after = haystack.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (!(digitFirst && /(\d|\d[.,])$/.test(before)) && !(digitLast && /^(\d|[.,]\d)/.test(after))) return m.index + m[0].length;
    pattern.lastIndex = m.index + 1;
  }
  return -1;
}
const hasText = (haystack, needle) => findText(haystack, needle) !== -1;
const list = (value) => (Array.isArray(value) ? value : [value]);
const squeeze = (text) => String(text).toLowerCase().replace(/\s+/g, "");
const isNetwork = (value) => /^(https?:)?\/\//i.test(value.trim());

function externalUse(doc) {
  for (const node of doc.all) {
    for (const name of ADDRESS_ATTRS) {
      if (!Object.hasOwn(node.attrs, name)) continue;
      const values = name === "srcset" ? node.attrs[name].split(",") : [node.attrs[name]];
      if (values.some(isNetwork)) return `<${node.tag} ${name}="${node.attrs[name].trim().slice(0, 60)}">`;
    }
    const css = [node.tag === "style" ? node.raw : "", ...Object.values(node.attrs)].join("\n");
    if (/url\(\s*["']?\s*(https?:)?\/\//i.test(css)) return `url() with a network address in <${node.tag}>`;
    if (node.tag === "style" && /@import\b/i.test(node.raw)) return "@import";
  }
  return "";
}

function validate(rule) {
  if (typeof rule !== "object" || rule === null || Array.isArray(rule)) throw new Error("a rule is not an object");
  const words = Object.keys(rule);
  if (words.length === 0) throw new Error("empty rule");
  for (const word of words) if (!WORDS.includes(word)) throw new Error(`unknown word "${word}" in the rule ${JSON.stringify(rule)}`);
  if ("no" in rule && rule.no !== "external") throw new Error('"no" can be "external" only');
  if ("attr" in rule && !("id" in rule) && !("tag" in rule)) throw new Error('"attr" needs "id" or "tag"');
  if ("order" in rule && (!Array.isArray(rule.order) || rule.order.length < 2)) throw new Error('"order" needs a list of two or more texts');
  for (const item of [...list(rule.text ?? []), ...list(rule.order ?? [])]) if (String(item).trim() === "") throw new Error("a rule has an empty text");
}

/** Why the rule fails for the page, or "" when it passes. */
function failure(rule, html, doc) {
  if ("viewport" in rule) {
    const meta = doc.all.find((node) => node.tag === "meta" && (node.attrs.name ?? "").trim().toLowerCase() === "viewport");
    if (!meta || !squeeze(meta.attrs.content ?? "").includes("width=device-width")) return "no viewport meta element with width=device-width";
  }
  if ("maxBytes" in rule && Buffer.byteLength(html, "utf8") > rule.maxBytes) return `${Buffer.byteLength(html, "utf8")} bytes`;
  if ("no" in rule) {
    const use = externalUse(doc);
    if (use) return use;
  }
  if ("source" in rule) for (const item of list(rule.source)) if (!squeeze(html).includes(squeeze(item))) return `the file does not have "${item}"`;
  if ("labelFor" in rule) {
    const field = doc.all.find((node) => node.attrs.id === rule.labelFor);
    if (!field) return `no element with the id ${rule.labelFor}`;
    let inLabel = false;
    for (let node = field.parent; node; node = node.parent) if (node.tag === "label") inLabel = true;
    if (!inLabel && !doc.all.some((node) => node.tag === "label" && node.attrs.for === rule.labelFor)) return `no label for ${rule.labelFor}`;
  }
  const tag = "tag" in rule ? String(rule.tag).toLowerCase() : "";
  let scopes = [doc.root];
  if ("id" in rule) {
    const node = doc.all.find((n) => n.attrs.id === rule.id);
    if (!node) return `no element with the id ${rule.id}`;
    if (tag && node.tag !== tag) return `the element with the id ${rule.id} is a ${node.tag} element`;
    scopes = [node];
  } else if (tag) {
    scopes = doc.all.filter((node) => node.tag === tag);
    if (scopes.length === 0) return `no ${tag} element`;
  }
  const reasons = scopes.map((node) => {
    for (const [name, want] of Object.entries(rule.attr ?? {})) {
      if (!Object.hasOwn(node.attrs, name.toLowerCase())) return `no attribute ${name}`;
      if (want !== true && node.attrs[name.toLowerCase()].trim().toLowerCase() !== String(want).trim().toLowerCase()) return `${name}="${node.attrs[name.toLowerCase()]}"`;
    }
    if ("text" in rule || "order" in rule) {
      const text = textOf(node);
      for (const item of list(rule.text ?? [])) if (!hasText(text, item)) return `no text "${item}"`;
      let from = 0;
      for (const item of rule.order ?? []) {
        from = findText(text, item, from);
        if (from === -1) return hasText(text, item) ? `"${item}" is not after the text before it` : `no text "${item}"`;
      }
    }
    for (const [name, min] of Object.entries(rule.count ?? {})) {
      const found = descendants(node, name.toLowerCase());
      if (found < min) return `${found} ${name} element(s)`;
    }
    return "";
  });
  return reasons.includes("") ? "" : reasons[0];
}

/**
 * @param {string | null} html the text of the file, or null when the file is not there: then every rule fails
 * @param {object[]} rules
 * @returns {{ rule: object, pass: boolean, why: string }[]}
 */
function check(html, rules, { file = "index.html" } = {}) {
  if (!Array.isArray(rules) || rules.length === 0) throw new Error("the rules are not a list with one or more rules");
  rules.forEach(validate);
  if (html === null) return rules.map((rule) => ({ rule, pass: false, why: `${file} is not there` }));
  const doc = parse(html);
  return rules.map((rule) => {
    const why = failure(rule, html, doc);
    return { rule, pass: why === "", why };
  });
}

const pageText = (html) => textOf(parse(html).root);

module.exports = { check, pageText };

if (require.main === module) {
  const [rulesFile, file = "index.html"] = process.argv.slice(2);
  if (!rulesFile) {
    console.error("usage: node htmlcheck.js <rules.json> [<file>]");
    process.exit(2);
  }
  let results;
  try {
    const rules = JSON.parse(fs.readFileSync(rulesFile, "utf8"));
    const html = fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, "utf8") : null;
    results = check(html, rules, { file });
  } catch (error) {
    console.error(`htmlcheck.js: ${rulesFile}: ${error.message}`);
    process.exit(2);
  }
  const passed = results.filter((result) => result.pass).length;
  results.forEach((result, index) => console.log(`${result.pass ? "ok" : "not ok"} ${index + 1} ${JSON.stringify(result.rule)}${result.pass ? "" : `  (${result.why})`}`));
  if (process.env.SCORE_FILE) fs.writeFileSync(process.env.SCORE_FILE, `${passed}/${results.length}\n`);
  process.exit(passed === results.length ? 0 : 1);
}
