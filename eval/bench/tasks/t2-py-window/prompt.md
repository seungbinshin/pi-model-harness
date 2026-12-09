This directory has the project `sensorlog`. Read `README.md` first.

The README describes the options `--since` and `--until` of the `stats` command. Its code map says that `select` in `sensorlog/clean.py` takes `since` and `until`. The program does not have them: `python3 -m sensorlog stats data/plant.csv --since 2026-03-01T10:15:00` prints an error about unrecognized arguments.

Add the two options and the two parameters of `select` as the README describes them. Add tests for them. The tests of the project pass now. They must also pass after your change.

Use `python` when the computer has no `python3` command.
