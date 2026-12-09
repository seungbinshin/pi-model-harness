This directory has the project `sensorlog`. Read `README.md` first.

A user reports this problem:

> `python3 -m sensorlog stats data/plant.csv` shows 99.00 as the max of the sensor hall. The file has two rows for hall at 10:15:00. The later row has the value 21.0. The README says that the later row replaces the earlier row, so the max must be 23.50.

Find the cause in the code and correct it. Add a test for it. The tests of the project pass now. They must also pass after your change.

Use `python` when the computer has no `python3` command.
