"use strict";

function parseCsvLine(line) {
  if (typeof line !== "string") throw new TypeError("the line must be a string");
  const fields = [];
  let i = 0;
  for (;;) {
    let field = "";
    if (line[i] === '"') {
      i++;
      for (;;) {
        if (i >= line.length) throw new SyntaxError("a quote does not close");
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        field += line[i++];
      }
      if (i < line.length && line[i] !== ",") throw new SyntaxError("text after a closing quote");
    } else {
      while (i < line.length && line[i] !== ",") {
        if (line[i] === '"') throw new SyntaxError("a quote in a field that is not quoted");
        field += line[i++];
      }
    }
    fields.push(field);
    if (i >= line.length) return fields;
    i++; // the comma
  }
}

function formatCsvLine(fields) {
  if (!Array.isArray(fields)) throw new TypeError("the fields must be a list");
  return fields
    .map((field) => {
      if (typeof field !== "string" || /[\r\n]/.test(field)) throw new TypeError("a field must be a string without a line break");
      return /[",]|^ | $/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
    })
    .join(",");
}

module.exports = { parseCsvLine, formatCsvLine };
