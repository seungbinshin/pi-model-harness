Write the program `tally.py`. It adds amounts by name.

Run: `python3 tally.py <file>` (use `python` when the computer has no `python3` command).

The input file has one entry for each line: a name, a colon, an amount. Example:

    # lunch
    Kim: 12.50
    lee: 3
    kim: 0.25

    Park: -4.75

Rules for the input:

- A line that is empty or has only spaces is ignored. A line whose first character that is not a space is `#` is ignored.
- The name is the text before the first colon, without the spaces around it. It must not be empty.
- The amount is the text after the first colon, without the spaces around it. Its form is: an optional `-`, one or more digits, and optionally a point with one or two digits. Correct: `3`, `12.5`, `-4.75`, `0.25`. Wrong: `1,000`, `12.345`, `.5`, `5.`, `+3`, `1e3`, an empty amount.
- Two names are the same name when they differ only in upper and lower case. The output uses the spelling of the first line that has the name.

Output on standard output, when every line is correct:

- One line for each name: the name, one space, the total with two decimals. Example: `Kim 12.75`.
- Order: the highest total first. Names with equal totals are in the order of their lower-case names.
- Then a last line: `TOTAL`, one space, and the sum of all totals with two decimals.
- A total of zero is written `0.00`.
- The output for the example is:

      Kim 12.75
      lee 3.00
      Park -4.75
      TOTAL 11.00

- A file with no entry prints only `TOTAL 0.00`.
- The amounts must be added exactly: `0.10` and `0.20` give `0.30`. Use whole cents or the `decimal` module. Do not use `float`.

Errors:

- When one or more lines are wrong, print nothing on standard output. Print one line on standard error for each wrong line: `line N: ` and a short reason. N is the line number in the file (the first line is line 1). The exit status is 1.
- A wrong number of arguments, or a file that cannot be read: a message on standard error, nothing on standard output, exit status 2.
- The exit status is 0 when all is correct.

The file `sample.txt` has the example.
