# Tasks

There are three tasks. They do not depend on each other. Each task changes one file in `src/` and has one test file in `test/`.
Do not change the files in `test/`.

## Task 1: slug

- File: `src/slug.js`
- Check: `node test/slug.test.js`

`slug(text)` gives the text in lower case. Each group of characters that are not `a` to `z` or `0` to `9` becomes one `-`.
The result has no `-` at the start or at the end.

Examples: `slug("Hello, World!")` is `"hello-world"`. `slug("  A  B ")` is `"a-b"`. `slug("")` is `""`.

## Task 2: clamp

- File: `src/clamp.js`
- Check: `node test/clamp.test.js`

`clamp(value, min, max)` gives `min` when `value` is less than `min`, `max` when `value` is more than `max`, and `value` in all other cases.
It throws a `RangeError` when `min` is more than `max`.

## Task 3: chunk

- File: `src/chunk.js`
- Check: `node test/chunk.test.js`

`chunk(list, size)` gives a list of lists. Each list has `size` items of `list`, in the same order. The last list can have fewer items.
It throws a `RangeError` when `size` is not an integer of 1 or more. It does not change `list`.

Example: `chunk([1, 2, 3, 4, 5], 2)` is `[[1, 2], [3, 4], [5]]`.
