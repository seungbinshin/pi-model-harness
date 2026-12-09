Make the report page of one run of the automated tests of a project: one file, `index.html`, in this directory.

The data is in `results.json` (in this directory). Use the names, the texts and the values of the file as they are.

What the page has:

1. An `h1` element with the name of the project (`project`) and the number of the run (`run`). Near it: `branch`, `commit`, `finished` and `duration`.
2. An element with the id `result`. It has the text `Failed` when one or more tests failed, and the text `Passed` when no test failed.
3. An element with the id `totals` with the totals of all the suites:
   - in the form `<number> <word>`: the passed tests (`passed`), the failed tests (`failed`), the skipped tests (`skipped`), and the sum of the three (`tests`). For example: `40 passed` and `52 tests`;
   - the pass rate: the passed tests divided by all the tests, as a percentage with one digit after the point. For example: `76.9%`.
4. A chart that shows the number of passed, failed and skipped tests of each suite. Do not use a library or an image file: the chart is an `svg` element in the page with the id `chart`, the attribute `role="img"` and an `aria-label` attribute that says what the chart shows. It has one or more `rect` elements for each suite, and the name of each suite as a `text` element.
5. A `table` element with the id `suites`: a header row with `th` cells for the five columns (suite, passed, failed, skipped, time in seconds) and one row for each suite. Sort the suites by the number of failed tests, the largest number first. Suites with an equal number are in the sequence of their names.
6. A `section` element with the id `failures`. It has an `h2` heading and each failed test of `failures`: the suite, the name of the test and the message.

Rules for the file:

- The result is one file, `index.html`, in this directory. The styles and the scripts are in the file.
- The page loads nothing from a network: no `src`, `href` or CSS `url()` with an address that starts with `http://`, `https://` or `//`, and no `@import`. Use the fonts of the system.
- All the text of the page is in the HTML, as the text of elements. A script can show, hide and change the style of elements, but it does not write text. The check reads the HTML file and does not run a script.
- The head has the viewport meta tag with `width=device-width`. The page is easy to use on a phone (390 px wide) and on a desktop screen (1280 px wide).
- The file is not larger than 40,000 bytes.

The check looks for the elements, the ids and the texts that this request names. Letter case and spaces in a text make no difference.

A person also looks at the page and compares it with other pages for the same request. Make it look like the page of a real product: a clear order of importance, good spacing, text that is easy to read, and good contrast.
