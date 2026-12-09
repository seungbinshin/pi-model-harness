import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402


def rows_of(values, sensor="a", unit="C"):
    return ["2026-03-01T10:%02d:00,%s,%s,%s" % (index, sensor, value, unit) for index, value in enumerate(values)]


def stats(rows, extra=()):
    status, out, err = H.cmd(["stats", H.write_csv(rows)] + list(extra))
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


@test
def median_of_two_readings():
    rows, _ = H.table(stats(rows_of([10, 20])))
    H.expect_row(rows, "a", [2, 10.0, 20.0, 15.0, 15.0])


@test
def median_of_four_readings_that_are_not_sorted():
    rows, _ = H.table(stats(rows_of([4.0, 1.0, 3.5, 2.0])))
    H.expect_row(rows, "a", [4, 1.0, 4.0, 2.625, 2.75])


@test
def median_of_six_readings_with_negative_values():
    rows, _ = H.table(stats(rows_of([-5, 7, -1, 0, 3, 12])))
    H.expect_row(rows, "a", [6, -5.0, 12.0, 2.6667, 1.5])


@test
def median_in_the_json_output():
    data = json.loads("\n".join(stats(rows_of([1, 2, 3, 10]) + rows_of([50, 212], "b", "F"), ["--json"])))
    assert abs(data["sensors"]["a"]["median"] - 2.5) < 0.0051, data["sensors"]["a"]
    assert abs(data["sensors"]["b"]["median"] - 55.0) < 0.0051, data["sensors"]["b"]


@test
def the_median_function():
    from sensorlog.stats import median

    assert median([4.0, 1.0, 3.0, 2.0]) == 2.5
    assert median([1.0, 9.0]) == 5.0
    assert median([2.0, 2.0, 8.0, 8.0, 9.0, 1.0]) == 5.0


@test
def the_tests_of_the_project_pass_and_odd_counts_are_as_before():
    H.regress()
    rows, _ = H.table(stats(rows_of([3, 1, 2]) + rows_of([7], "b")))
    H.expect_row(rows, "a", [3, 1.0, 3.0, 2.0, 2.0])
    H.expect_row(rows, "b", [1, 7.0, 7.0, 7.0, 7.0])


run()
