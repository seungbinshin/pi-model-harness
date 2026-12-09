This directory has the project `stockroom`. Read `README.md` first.

The program is too slow for large logs. This command makes a correct log of 200,000 events:

    node tools/gen.js 200000 > big.log

With this log, `node bin/stockroom.js check big.log` and `node bin/stockroom.js stock big.log` do not end in a reasonable time.

Make the program fast:

- `check big.log`, `stock big.log` and `stock big.log --as-of 2026-09-01` must each end in less than 5 seconds on this computer.
- The functions `parseEvents` (in `src/parse.js`) and `applyEvents` (in `src/ledger.js`) must each take less than 5 seconds for this log. Keep their names, their parameters and what they give (see the code map of the README).
- The output must stay the same for every log, also the error lines for a wrong log (the same line numbers and the same texts).
- The program has more than one slow part. Find all of them.

The tests of the project pass now. They must also pass after your change.
