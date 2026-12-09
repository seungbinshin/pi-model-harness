This directory has the project `stockroom`. Read `README.md` first.

The README describes a `history` command, and its code map names a module `src/history.js`. The program does not have them: `node bin/stockroom.js history data/sample.log bolt-m4` prints `unknown command history`.

Add the command and the module as the README describes them:

- the output lines and the last line with the final quantity,
- the `--as-of` option,
- the message and the exit status for a sku that has no event to print,
- the errors and the exit status for a wrong log and for a wrong command line, as for the other commands,
- the function `history(events, sku, { asOf })` in `src/history.js`,
- a line for the command in the usage text (the text that the program prints for a wrong command line).

Add tests. The tests of the project pass now. They must also pass after your change.
