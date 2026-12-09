This directory has the project `stockroom`. Read `README.md` first.

The README describes a `--csv` option of the `stock` command, and its code map names a function `stockCsv` in `src/report.js`. The program does not have them: `node bin/stockroom.js stock data/sample.log --csv` prints `unknown option --csv`.

Add the option and the function as the README describes them. Add tests for them. The tests of the project pass now. They must also pass after your change.
