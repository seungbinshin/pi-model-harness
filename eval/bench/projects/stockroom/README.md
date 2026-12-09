# stockroom

A small command-line program that reads a log of stock events and reports the stock. It needs Node.js 22 and has no dependency.

    node bin/stockroom.js <command> ...
    node --test          (the tests)

## The event log

A text file with one event for each line:

    # receive 100 bolts at 0.12 each
    2026-03-01 receive bolt-m4 100 @0.12
    2026-03-02 ship bolt-m4 30
    2026-03-03 return bolt-m4 5
    2026-03-04 adjust bolt-m4 -2

- Fields are separated by one or more spaces: date, type, sku, quantity, and for a receive the unit cost.
- A blank line is ignored. A line that starts with `#` is ignored.
- The date is `YYYY-MM-DD` and must be a real date. The date of a line must not be before the date of an earlier line.
- The sku has the characters `a-z`, `0-9` and `-`, and starts with a letter or a digit.
- The types:
  - `receive`: goods come in. The quantity is a whole number of 1 or more. The unit cost is `@` and a number with 0 to 4 decimals (`@2.50`).
  - `ship`: goods go out. The quantity is a whole number of 1 or more. It must not be more than the quantity on hand.
  - `return`: a customer gives goods back. The quantity is a whole number of 1 or more.
  - `adjust`: a count correction. The quantity has a sign (`+3` or `-2`) and is not 0. The stock must not become negative.
- A `ship`, `return` or `adjust` of a sku that was never received is an error.

## The average cost

Each sku has a moving average unit cost.

- A `receive` changes it: new cost = (quantity on hand × cost + received quantity × unit cost) / (quantity on hand + received quantity).
- `ship`, `return` and `adjust` change the quantity only. The average cost stays the same.

## Commands

### `stock <log> [--as-of DATE] [--csv]`

Prints the stock, one row for each sku that the log has, sorted by sku:

    SKU          QTY    AVG COST         VALUE
    bolt-m4       73      0.1200          8.76
    nut-m4       200      0.0500         10.00
    TOTAL                                18.76

- `AVG COST` has 4 decimals. `VALUE` is quantity × average cost, with 2 decimals. `TOTAL` is the sum of the values, with 2 decimals.
- Columns are separated by two or more spaces. A sku with the quantity 0 has a row.
- `--as-of DATE`: only the events on or before this date count. The events of that date count.
- `--csv`: comma-separated output: the header line `sku,qty,avg_cost,value`, then one line for each sku with the same numbers as the table. No spaces and no `TOTAL` line.

### `reorder <log> <thresholds.csv>`

The thresholds file starts with the header line `sku,min,target`, then one line for each sku:

    sku,min,target
    bolt-m4,100,500
    washer-m4,50,200

- `min` and `target` are whole numbers of 0 or more, and `target` is not less than `min`. Blank lines are ignored. Spaces around a field are ignored.
- The command prints one line for each sku whose quantity on hand is less than `min`: the sku, the quantity on hand, and the quantity to order (`target` minus the quantity on hand), separated by one space. The lines are sorted by sku.
- A sku that the log does not have has the quantity 0.
- When no sku is below its `min`, the command prints `nothing to reorder`.

### `history <log> <sku> [--as-of DATE]`

Prints one line for each event of the sku, in the order of the log: the date, the type, the change of the quantity with its sign, and the quantity on hand after the event. Then a last line with the final quantity:

    2026-03-01 receive +100 100
    2026-03-02 ship -30 70
    2026-03-03 return +5 75
    2026-03-04 adjust -2 73
    final: 73

- `--as-of DATE`: only the events on or before this date.
- When there is no event to print for the sku, the command prints `no events for <sku>` on standard error and ends with status 1.

### `check <log>`

Prints `ok: N events` when the log is correct (N is the number of events).

## Errors and exit status

- Status 0: no problem.
- Status 1: the data is wrong. Nothing is printed on standard output.
  - Each wrong line of the log gives one line on standard error: `line N: ` and the reason (N is the line number in the file).
  - When all lines have the correct form, the first event that the stock does not permit (for example `insufficient stock`) gives one such line.
  - A wrong thresholds file gives one line with the reason.
- Status 2: a wrong command line (an unknown command or option, a missing argument, a `--as-of` value that is not a date) or a file that cannot be read. The message is on standard error.

## Code map

- `bin/stockroom.js`: the command line. `main(argv)` gives the exit status.
- `src/parse.js`: `parseEvents(text)` gives `{ events, errors }`. An event is `{ line, date, type, sku, quantity, cost }`. For a `ship` the quantity is positive; for an `adjust` it has its sign.
- `src/ledger.js`: `applyEvents(events, { asOf })` gives a `Map` from sku to `{ quantity, cost }`. It throws an `EventError` for an event that the stock does not permit.
- `src/report.js`: `stockTable(stock)` and `stockCsv(stock)` give the report text.
- `src/reorder.js`: `readThresholds(text)` gives a list of `{ sku, min, target }` and throws an `Error` for a wrong file. `reorder(stock, thresholds)` gives a list of `{ sku, onHand, order }` sorted by sku.
- `src/history.js`: `history(events, sku, { asOf })` gives a list of `{ date, type, change, balance }`.
- `src/dates.js`, `src/format.js`, `src/errors.js`: small helpers.
- `tools/gen.js`: `node tools/gen.js <number of events> [seed]` prints a correct log for tests with large inputs.
