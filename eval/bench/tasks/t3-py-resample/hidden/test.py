import os
import re
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402

HEADER = "bucket_start,sensor,mean,count"


def resample(rows, extra):
    """The CSV lines of a resample command that must end with status 0. rows: a list of row texts, or a file path."""
    path = rows if isinstance(rows, str) else H.write_csv(rows)
    status, out, err = H.cmd(["resample", path] + list(extra))
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


def expect(lines, rows):
    """Compares CSV lines with the expected rows (bucket_start, sensor, mean, count). The mean must have 2 decimals."""
    assert lines[0] == HEADER, "the header line is %r" % lines[0]
    assert len(lines) == len(rows) + 1, "%d rows, not %d: %r" % (len(lines) - 1, len(rows), lines[1:])
    for line, (start, sensor, mean, count) in zip(lines[1:], rows):
        cells = line.split(",")
        assert len(cells) == 4, "the line %r" % line
        assert cells[0] == start and cells[1] == sensor, "the line %r is not for %s %s" % (line, start, sensor)
        assert re.match(r"^-?\d+\.\d{2}$", cells[2]) and abs(float(cells[2]) - mean) <= 0.0051, "the mean of %r is not %.2f" % (line, mean)
        assert cells[3] == str(count), "the count of %r is not %d" % (line, count)


def day(time, date="2026-03-01"):
    return "%sT%s" % (date, time)


@test
def the_file_of_the_project():
    expect(resample(H.sample("plant.csv"), ["--minutes", "15"]), [
        (day("10:00:00"), "boiler", 61.6, 2),
        (day("10:15:00"), "boiler", 63.0, 1),
        (day("10:45:00"), "boiler", 64.0, 1),
        (day("10:00:00"), "hall", 20.0, 1),
        (day("10:15:00"), "hall", 21.0, 1),
        (day("10:30:00"), "hall", 23.5, 1),
    ])


@test
def the_limits_of_a_bucket():
    rows = [day("10:14:59") + ",a,1,C", day("10:15:00") + ",a,2,C", day("10:29:59") + ",a,4,C", day("10:30:00") + ",a,8,C", day("00:00:00") + ",a,16,C", day("23:59:59") + ",a,32,C"]
    expect(resample(rows, ["--minutes", "15"]), [
        (day("00:00:00"), "a", 16.0, 1),
        (day("10:00:00"), "a", 1.0, 1),
        (day("10:15:00"), "a", 3.0, 2),
        (day("10:30:00"), "a", 8.0, 1),
        (day("23:45:00"), "a", 32.0, 1),
    ])


@test
def bucket_sizes_of_one_minute_two_hours_and_one_day():
    rows = [day("09:59:30") + ",a,1,C", day("10:00:10") + ",a,2,C", day("11:59:59") + ",a,6,C", "2026-03-02T00:00:00,a,10,C"]
    expect(resample(rows, ["--minutes", "1"]), [(day("09:59:00"), "a", 1.0, 1), (day("10:00:00"), "a", 2.0, 1), (day("11:59:00"), "a", 6.0, 1), ("2026-03-02T00:00:00", "a", 10.0, 1)])
    expect(resample(rows, ["--minutes", "120"]), [(day("08:00:00"), "a", 1.0, 1), (day("10:00:00"), "a", 4.0, 2), ("2026-03-02T00:00:00", "a", 10.0, 1)])
    expect(resample(rows, ["--minutes", "1440"]), [(day("00:00:00"), "a", 3.0, 3), ("2026-03-02T00:00:00", "a", 10.0, 1)])


@test
def rows_are_sorted_by_sensor_then_by_time():
    rows = [day("10:40:00") + ",zeta,1,C", day("10:00:00") + ",zeta,2,C", day("10:20:00") + ",alpha,3,C", day("09:00:00") + ",mid,4,C", day("10:00:00") + ",alpha,5,C"]
    expect(resample(rows, ["--minutes", "30"]), [
        (day("10:00:00"), "alpha", 4.0, 2),
        (day("09:00:00"), "mid", 4.0, 1),
        (day("10:00:00"), "zeta", 2.0, 1),
        (day("10:30:00"), "zeta", 1.0, 1),
    ])


@test
def ffill_gives_rows_to_the_buckets_without_readings():
    expect(resample(H.sample("plant.csv"), ["--minutes", "15", "--fill", "ffill"]), [
        (day("10:00:00"), "boiler", 61.6, 2),
        (day("10:15:00"), "boiler", 63.0, 1),
        (day("10:30:00"), "boiler", 63.0, 0),
        (day("10:45:00"), "boiler", 64.0, 1),
        (day("10:00:00"), "hall", 20.0, 1),
        (day("10:15:00"), "hall", 21.0, 1),
        (day("10:30:00"), "hall", 23.5, 1),
    ])


@test
def ffill_of_more_than_one_bucket_and_no_rows_outside_the_readings_of_a_sensor():
    rows = [day("10:00:00") + ",a,4,C", day("10:05:00") + ",a,6,C", day("10:50:00") + ",a,8,C", day("10:20:00") + ",b,1,C"]
    expect(resample(rows, ["--minutes", "10", "--fill", "ffill"]), [
        (day("10:00:00"), "a", 5.0, 2),
        (day("10:10:00"), "a", 5.0, 0),
        (day("10:20:00"), "a", 5.0, 0),
        (day("10:30:00"), "a", 5.0, 0),
        (day("10:40:00"), "a", 5.0, 0),
        (day("10:50:00"), "a", 8.0, 1),
        (day("10:20:00"), "b", 1.0, 1),
    ])


@test
def ffill_over_midnight():
    rows = [day("23:10:00") + ",a,2,C", "2026-03-02T01:10:00,a,9,C"]
    expect(resample(rows, ["--minutes", "60", "--fill", "ffill"]), [
        (day("23:00:00"), "a", 2.0, 1),
        ("2026-03-02T00:00:00", "a", 2.0, 0),
        ("2026-03-02T01:00:00", "a", 9.0, 1),
    ])


@test
def fill_none_is_the_default():
    rows = [day("10:00:00") + ",a,4,C", day("10:50:00") + ",a,8,C"]
    assert resample(rows, ["--minutes", "10", "--fill", "none"]) == resample(rows, ["--minutes", "10"])
    expect(resample(rows, ["--minutes", "10"]), [(day("10:00:00"), "a", 4.0, 1), (day("10:50:00"), "a", 8.0, 1)])


@test
def a_wrong_minutes_value():
    path = H.write_csv([day("10:00:00") + ",a,4,C"])
    for value in ("7", "0", "abc", "2000", "1.5", "-15"):
        status, out, err = H.cmd(["resample", path, "--minutes=" + value])
        assert status == 2, "exit status %s for --minutes %s" % (status, value)
        assert out == [], "standard output is not empty for --minutes %s" % value
        assert err.strip() == "error: --minutes must be a whole number that divides 1440", "standard error %r for --minutes %s" % (err.strip(), value)


@test
def a_wrong_command_line_and_a_file_that_is_not_there():
    path = H.write_csv([day("10:00:00") + ",a,4,C"])
    expect(resample(path, ["--minutes", "5"]), [(day("10:00:00"), "a", 4.0, 1)])  # the command is there
    for args in (["resample", path], ["resample", path, "--minutes", "15", "--fill", "zero"]):
        status, out, err = H.cmd(args)
        assert status == 2 and out == [] and err.strip(), "status %s for %r" % (status, args[2:])
    status, out, err = H.cmd(["resample", "not-there.csv", "--minutes", "15"])
    assert status == 1 and out == [] and err.startswith("error: "), "status %s, standard error %r" % (status, err.strip())


@test
def the_resample_function():
    from sensorlog.resample import resample as fn

    def at(hour, minute):
        return datetime(2026, 3, 1, hour, minute, 0)

    readings = [(at(10, 0), "a", 4.0), (at(10, 14), "a", 6.0), (at(10, 50), "a", 8.0), (at(10, 20), "b", 1.0)]
    assert list(map(tuple, fn(readings, 15, "none"))) == [(at(10, 0), "a", 5.0, 2), (at(10, 45), "a", 8.0, 1), (at(10, 15), "b", 1.0, 1)]
    assert list(map(tuple, fn(readings, 15, "ffill"))) == [(at(10, 0), "a", 5.0, 2), (at(10, 15), "a", 5.0, 0), (at(10, 30), "a", 5.0, 0), (at(10, 45), "a", 8.0, 1), (at(10, 15), "b", 1.0, 1)]


@test
def the_tests_of_the_project_pass_and_stats_is_as_before():
    H.regress(skip=("test_resample.py",))
    rows, skipped = H.table(H.cmd(["stats", H.sample("plant.csv")])[1])
    H.expect_row(rows, "boiler", [4, 61.2, 64.0, 62.55, 62.5])
    H.expect_row(rows, "hall", [3, 20.0, 23.5, 21.5, 21.0])
    assert skipped == 2


run()
