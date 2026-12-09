Write the module `src/duration.js`. It exports two functions.

`parseDuration(text)` gives the number of seconds of a duration text.

- The text has one or more parts. A part is a whole number (digits only, one digit or more) and a unit letter: `d` (day, 86400 s), `h` (hour, 3600 s), `m` (minute, 60 s), `s` (second). The unit letters are lower case.
- The parts come in the order d, h, m, s. Each unit can be there one time at most. There is no space and no other character.
- Leading zeros are permitted: `"01h"` is 3600.
- Examples: `"1h30m"` is 5400, `"2d"` is 172800, `"45s"` is 45, `"1d1s"` is 86401, `"90m"` is 5400, `"0s"` is 0.
- A text that does not follow these rules is an error: throw a `RangeError`. Examples: `""`, `"1h2h"`, `"30m1h"`, `"1.5h"`, `"h"`, `"10"`, `"1h "`, `"-1h"`, `"1H"`. A value that is not a string is also a `RangeError`.

`formatDuration(seconds)` gives the shortest standard text for a number of seconds.

- It uses the largest units first and leaves out the parts that are 0: 5400 is `"1h30m"`, 86401 is `"1d1s"`, 59 is `"59s"`, 3600 is `"1h"`.
- 0 is `"0s"`.
- A value that is not a whole number of 0 or more is an error: throw a `RangeError`. Examples: `-1`, `1.5`, `"60"`, `NaN`.

For every whole number n of 0 or more, `parseDuration(formatDuration(n))` is n.

The file `src/duration.js` has the two function names. The file `test/duration.test.js` has a few tests. Run them with `node --test test/`. They do not cover every rule.
