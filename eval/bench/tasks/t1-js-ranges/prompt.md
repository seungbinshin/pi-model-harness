Write the module `src/ranges.js`. It exports two functions for page ranges.

`parseRanges(text)` reads a text such as `"1-3, 5, 7-9"` and gives a list of ranges: `[[1, 3], [5, 5], [7, 9]]`.

- The text has one or more items with a comma between them. Spaces around an item and around the `-` are ignored.
- An item is one whole number (`"5"` is the range from 5 to 5) or two whole numbers with `-` between them (`"7-9"`).
- The numbers are 1 or more and are written with digits only.
- The result is sorted by the first number. Ranges that overlap or touch are merged into one range:
  `"1-3, 2-6"` gives `[[1, 6]]`, `"1-3, 4-6"` gives `[[1, 6]]`, `"5, 1-2"` gives `[[1, 2], [5, 5]]`, `"3, 3"` gives `[[3, 3]]`.
- An error is a `RangeError`: an empty text, an empty item (`"1,,2"`, `"1,"`), a first number larger than the second (`"3-1"`), the number 0, an item that is not a number or a pair of numbers (`"a"`, `"1-"`, `"1-2-3"`, `"1.5"`), a value that is not a string.

`formatRanges(ranges)` gives the text of a list of ranges: `[[1, 3], [5, 5], [7, 9]]` gives `"1-3,5,7-9"`.

- A range from n to n is written `n`. There is no space in the text.
- The list is first put in the standard form (sorted and merged, as `parseRanges` does): `[[4, 6], [1, 3]]` gives `"1-6"`.
- An empty list gives `""`.
- An error is a `RangeError`: a value that is not a list, or a range that is not a list of two whole numbers of 1 or more with first <= second.

The file `src/ranges.js` has the two function names. The file `test/ranges.test.js` has a few tests. Run them with `node --test test/`. They do not cover every rule.
