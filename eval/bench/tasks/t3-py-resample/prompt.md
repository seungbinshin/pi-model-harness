This directory has the project `sensorlog`. Read `README.md` first.

The README describes a `resample` command, and its code map names a module `sensorlog/resample.py`. The program does not have them: `python3 -m sensorlog resample data/plant.csv --minutes 15` prints an error about an invalid choice.

Add the command and the module as the README describes them:

- the buckets that are counted from midnight, and the CSV output with its header line,
- the order of the rows,
- the options `--minutes` and `--fill none|ffill`,
- the error message and the exit status for a wrong `--minutes` value,
- the function `resample(readings, minutes, fill)` in `sensorlog/resample.py`, which gives a list of rows `(bucket_start, sensor, mean, count)`. `bucket_start` is a `datetime`. `readings` are cleaned readings (the result of `clean`).

The command uses the cleaned readings, as `stats` does. Add tests. The tests of the project pass now. They must also pass after your change.

Use `python` when the computer has no `python3` command.
