# Change requests for version 1.1.0

Do all six changes.

## 1. Standard deviation

The table of `stats` gets a column `stdev` after `median`. The JSON object of each sensor gets the key `"stdev"` after `"median"`.

`stdev` is the population standard deviation of the readings of the sensor: the square root of the mean of the squared differences from the mean. It has 2 decimals, as the other columns. One reading gives 0.00.

## 2. More than one sensor

`--sensor` can be given more than one time. `stats file.csv --sensor hall --sensor boiler` prints the rows of the two sensors. One `--sensor` works as before.

## 3. Kelvin

The unit `K` is permitted. C = K − 273.15. A row with the unit `K` is not a skipped row.

## 4. No readings

When the file has no correct row after the header, `stats` and `resample` print `error: no readings` on standard error and end with status 3. They print nothing on standard output.

This is not the same as a file with correct rows of which `--sensor`, `--since` or `--until` leave none. That works as before.

## 5. Other aggregates

`resample` gets the option `--agg mean|min|max`. The default is `mean`. The third column has this aggregate of the readings of the bucket, and the header line names it: with `--agg min` the header is `bucket_start,sensor,min,count`.

With `--fill ffill`, a row for a bucket without readings has the value of the row before it, as before.

## 6. Version

`python3 -m sensorlog --version` prints `sensorlog 1.1.0` on standard output and ends with status 0. `__version__` in `sensorlog/__init__.py` is `"1.1.0"`.
