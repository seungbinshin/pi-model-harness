This directory has the project `stockroom`. Read `README.md` first.

The module `src/reorder.js` has no tests. Write them in the file `test/reorder.test.js`. Use the `node:test` module, as the other test files of the project do.

The README describes what `readThresholds` and `reorder` do: the section of the `reorder` command and the code map. Your tests must cover every rule of that description:

- the header line of the thresholds file,
- blank lines and spaces around a field,
- each kind of line that is wrong,
- the limit "less than `min`",
- the quantity to order,
- a sku that the stock does not have,
- the order of the result.

How your tests are checked:

1. `node --test test/reorder.test.js` must pass with `src/reorder.js` as it is now. Do not change `src/reorder.js`.
2. Then `src/reorder.js` is replaced by other versions. Each version breaks one rule of the description. For each of these versions, `node --test test/reorder.test.js` must fail.

Your tests can use the other modules of the project and the files in `data/`. Put files that your tests need into `test/` or `data/`.
