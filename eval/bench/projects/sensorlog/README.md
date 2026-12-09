# sensorlog

A small command-line program that reads a CSV file of sensor readings and prints statistics. It needs Python 3.9 or later and has no dependency.

    python3 -m sensorlog <command> ...
    python3 -m unittest              (the tests)

Use `python` when the computer has no `python3` command.

## The input file

The first line is the header `timestamp,sensor,value,unit`. Then one reading for each line:

    timestamp,sensor,value,unit
    2026-03-01T10:00:00,hall,20.5,C
    2026-03-01T10:00:00,boiler,142.16,F

- `timestamp`: `YYYY-MM-DDTHH:MM:SS`.
- `sensor`: the name of the sensor. It is not empty.
- `value`: a decimal number. `nan` and `inf` are not permitted.
- `unit`: `C` or `F`. A Fahrenheit value is changed to Celsius: C = (F − 32) × 5 / 9. All output is in Celsius.
- A blank line is ignored.
- A row that is wrong is skipped and counted: not four fields, a wrong timestamp, an empty sensor name, a wrong value, an unknown unit.
- Two rows with the same timestamp and the same sensor: the row that is later in the file replaces the earlier row.

## Commands

### `stats <file> [--sensor NAME] [--since TS] [--until TS] [--json]`

Prints one row for each sensor, sorted by the sensor name, and then the number of skipped rows:

    sensor   count       min       max      mean    median
    boiler       4     61.20     64.00     62.55     62.50
    hall         3     20.00     23.50     21.50     21.00
    skipped rows: 2

- `count` is the number of readings. `min`, `max`, `mean` and `median` have 2 decimals.
- The median of an even number of readings is the mean of the two middle values.
- Columns are separated by one or more spaces.
- `--sensor NAME`: only the readings of this sensor.
- `--since TS`: only the readings at or after `TS`. `--until TS`: only the readings before `TS`. `TS` has the form of a timestamp. A `TS` with another form gives `error: invalid timestamp: <text>` on standard error and status 2.
- The number of skipped rows is the number of wrong rows of the file. `--sensor`, `--since` and `--until` do not change it.
- `--json`: prints a JSON object in place of the table. The numbers are rounded to 2 decimals:

      {"sensors": {"boiler": {"count": 4, "min": 61.2, "max": 64.0, "mean": 62.55, "median": 62.5}}, "skipped": 2}

### `resample <file> --minutes N [--fill none|ffill]`

Puts the readings of each sensor into time buckets of N minutes and prints the mean of each bucket as CSV:

    bucket_start,sensor,mean,count
    2026-03-01T10:00:00,boiler,61.60,2
    2026-03-01T10:15:00,boiler,63.00,1

- N is a whole number from 1 to 1440 that divides 1440. Another value gives `error: --minutes must be a whole number that divides 1440` on standard error and status 2.
- The buckets are counted from midnight: with N = 15 the buckets start at 00:00, 00:15, 00:30 and so on. A reading is in the bucket with `bucket_start` <= timestamp < `bucket_start` + N minutes.
- One row for each bucket that has readings: the start of the bucket, the sensor, the mean with 2 decimals, the number of readings.
- The rows are sorted by sensor, then by `bucket_start`.
- `--fill none` (the default): a bucket without readings has no row.
- `--fill ffill`: for each sensor, each bucket without readings between its first and its last bucket with readings gets a row. This row has the mean of the row before it and the count 0.

## Errors and exit status

- Status 0: no problem.
- Status 1: the file cannot be read, or its first line is not the header. The message `error: <reason>` is on standard error.
- Status 2: a wrong command line, a wrong `TS`, or a wrong `--minutes` value. The message is on standard error.

## Code map

- `sensorlog/cli.py`: the command line. `main(argv)` gives the exit status.
- `sensorlog/reader.py`: `read_readings(path)` gives `(readings, skipped)`. A reading is a tuple `(timestamp, sensor, value)` with a `datetime` and the value in Celsius.
- `sensorlog/clean.py`: `clean(readings)` removes replaced rows and sorts by sensor and time. `select(readings, sensor, since, until)` gives the readings of a sensor and a time window.
- `sensorlog/units.py`: `to_celsius(value, unit)`.
- `sensorlog/stats.py`: `mean(values)`, `median(values)`, and `summarize(readings)`, which gives a dict from sensor to `{"count", "min", "max", "mean", "median"}`.
- `sensorlog/resample.py`: `resample(readings, minutes, fill)` gives rows `(bucket_start, sensor, mean, count)`.
- `sensorlog/report.py`: the output text of the commands.
