Write the module `src/csvline.js`. It exports two functions for one line of a CSV file.

`parseCsvLine(line)` gives the list of the fields of the line.

- Fields are separated by commas: `a,b,c` gives `["a", "b", "c"]`.
- An empty line gives `[""]` (one empty field). `a,,c` gives `["a", "", "c"]`. `a,` gives `["a", ""]`.
- A field can be in double quotes. A quoted field can have commas, and a double quote in it is written two times:
  the line `"a,b",c` gives `["a,b", "c"]`, and the line `"say ""hi""",x` gives `['say "hi"', "x"]`.
- Spaces are part of a field: `a, b` gives `["a", " b"]`.
- A quoted field starts with its quote directly after the comma (or at the start of the line). Its closing quote is directly before the next comma (or at the end of the line).
- An error is a `SyntaxError`: a quote that does not close (`"abc`), text after the closing quote (`"a"b,c`), a double quote in a field that is not quoted (`ab"c`, and also `a, "b"`: the field starts with a space, so it is not a quoted field).
- The line has no line break. A value that is not a string is a `TypeError`.

`formatCsvLine(fields)` gives the line for a list of fields.

- A field is written in double quotes when it has a comma, a double quote, or a space at its start or at its end. Then each double quote in it is written two times. Other fields are written as they are.
- An empty list gives `""`. A list with one empty field also gives `""`.
- An error is a `TypeError`: a value that is not a list, a field that is not a string, a field that has a line break (`\n` or `\r`).

For every list of one or more fields that `formatCsvLine` takes, `parseCsvLine(formatCsvLine(fields))` gives the same fields.

The file `src/csvline.js` has the two function names. The file `test/csvline.test.js` has a few tests. Run them with `node --test test/`. They do not cover every rule.
