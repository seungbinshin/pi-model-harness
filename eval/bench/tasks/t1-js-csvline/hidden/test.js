const assert = require("node:assert/strict");
const path = require("node:path");
const { test, run } = require(path.join(__dirname, "..", "..", "..", "lib", "t.js"));

const load = () => require(path.resolve("src/csvline.js"));
const parse = (line) => load().parseCsvLine(line);
const format = (fields) => load().formatCsvLine(fields);
const rejects = (fn, values, kind) => {
  for (const value of values) assert.throws(() => fn(value), kind, `no ${kind.name} for ${JSON.stringify(value) ?? String(value)}`);
};

test("parse: fields between commas", () => {
  assert.deepEqual(parse("a,b,c"), ["a", "b", "c"]);
  assert.deepEqual(parse("one"), ["one"]);
});

test("parse: empty fields and the empty line", () => {
  assert.deepEqual(parse(""), [""]);
  assert.deepEqual(parse("a,,c"), ["a", "", "c"]);
  assert.deepEqual(parse("a,"), ["a", ""]);
  assert.deepEqual(parse(","), ["", ""]);
});

test("parse: a quoted field can have commas", () => {
  assert.deepEqual(parse('"a,b",c'), ["a,b", "c"]);
  assert.deepEqual(parse('x,"1,2,3"'), ["x", "1,2,3"]);
});

test("parse: a double quote in a quoted field is written two times", () => {
  assert.deepEqual(parse('"say ""hi""",x'), ['say "hi"', "x"]);
  assert.deepEqual(parse('""""'), ['"']);
  assert.deepEqual(parse('"a""",""'), ['a"', ""]);
});

test("parse: spaces are part of a field", () => {
  assert.deepEqual(parse("a, b"), ["a", " b"]);
  assert.deepEqual(parse(" a ,b "), [" a ", "b "]);
  assert.deepEqual(parse('" a ",b'), [" a ", "b"]);
});

test("parse: a quoted empty field", () => {
  assert.deepEqual(parse('"",a'), ["", "a"]);
  assert.deepEqual(parse('a,""'), ["a", ""]);
});

test("parse: a quote that does not close is a SyntaxError", () => {
  rejects(parse, ['"abc', 'a,"b', '"a""', '"'], SyntaxError);
});

test("parse: text after the closing quote and a quote in a field that is not quoted are SyntaxErrors", () => {
  rejects(parse, ['"a"b,c', '"a" ,b', 'ab"c', 'a, "b"', 'a"'], SyntaxError);
});

test("parse: a value that is not a string is a TypeError", () => {
  rejects(parse, [null, undefined, 5, ["a"]], TypeError);
});

test("format: plain fields are written as they are", () => {
  assert.equal(format(["a", "b", "c"]), "a,b,c");
  assert.equal(format(["a", "", "c"]), "a,,c");
  assert.equal(format(["in side"]), "in side");
  assert.equal(format([]), "");
  assert.equal(format([""]), "");
});

test("format: a field with a comma, a quote, or a space at its start or end is quoted", () => {
  assert.equal(format(["a,b", "c"]), '"a,b",c');
  assert.equal(format(['say "hi"']), '"say ""hi"""');
  assert.equal(format([" a", "b ", "c d"]), '" a","b ",c d');
});

test("format: a wrong value is a TypeError", () => {
  rejects(format, [null, "a,b", [1], ["a", null], ["line\nbreak"], ["cr\r"]], TypeError);
});

test("round trip", () => {
  const lists = [["a", "b"], ["", ""], ['"', ",", " "], ["x,y", 'he said "no"', "  padded  ", ""], ["only"], [""], ['""', ',",']];
  for (const fields of lists) assert.deepEqual(parse(format(fields)), fields, JSON.stringify(fields));
});

run();
