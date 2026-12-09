import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402

# The cases of one defect do not depend on the other defects:
# - the Fahrenheit cases have whole numbers as means and no wrong row,
# - the mean cases and the skipped-row cases have Celsius rows only.


def row(minute, sensor, value, unit="C"):
    return "2026-03-01T10:%02d:00,%s,%s,%s" % (minute, sensor, value, unit)


def stats(rows, extra=()):
    path = rows if isinstance(rows, str) else H.write_csv(rows)
    status, out, err = H.cmd(["stats", path] + list(extra))
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


@test
def fahrenheit_values_in_stats():
    rows, _ = H.table(stats([row(0, "a", 212, "F"), row(1, "b", 32, "F"), row(2, "c", -40, "F")]))
    H.expect_row(rows, "a", [1, 100.0, 100.0, 100.0, 100.0])
    H.expect_row(rows, "b", [1, 0.0, 0.0, 0.0, 0.0])
    H.expect_row(rows, "c", [1, -40.0, -40.0, -40.0, -40.0])


@test
def fahrenheit_and_celsius_rows_of_one_sensor():
    rows, _ = H.table(stats([row(0, "a", 50, "F"), row(1, "a", 30, "C"), row(2, "a", 122, "F")]))
    H.expect_row(rows, "a", [3, 10.0, 50.0, 30.0, 30.0])


@test
def fahrenheit_values_in_resample():
    status, out, err = H.cmd(["resample", H.write_csv([row(0, "a", 50, "F"), row(5, "a", 122, "F")]), "--minutes", "15"])
    assert status == 0, err.strip()
    assert out == ["bucket_start,sensor,mean,count", "2026-03-01T10:00:00,a,30.00,2"], out


@test
def a_mean_that_is_not_a_whole_number():
    rows, _ = H.table(stats([row(0, "a", 1), row(1, "a", 2), row(0, "b", 0.1), row(1, "b", 0.2), row(2, "b", 0.4)]))
    H.expect_row(rows, "a", [2, 1.0, 2.0, 1.5, 1.5])
    H.expect_row(rows, "b", [3, 0.1, 0.4, 0.2333, 0.2])


@test
def a_mean_of_negative_values():
    rows, _ = H.table(stats([row(0, "a", -1), row(1, "a", -2), row(2, "a", -4.5)]))
    H.expect_row(rows, "a", [3, -4.5, -1.0, -2.5, -2.0])


@test
def the_mean_in_the_json_output():
    data = json.loads("\n".join(stats([row(0, "a", 3), row(1, "a", 4), row(2, "a", 4)], ["--json"])))
    assert abs(data["sensors"]["a"]["mean"] - 3.67) < 0.0051, data["sensors"]["a"]


@test
def rows_with_an_unknown_unit_are_counted():
    _, skipped = H.table(stats([row(0, "a", 1), row(1, "a", 2, "K"), row(2, "a", 3, "X"), row(3, "a", 4, "")]))
    assert skipped == 3, "skipped rows: %s" % skipped


@test
def every_kind_of_wrong_row_is_counted():
    rows = [
        row(0, "a", 1),
        "2026-03-01T10:01:00,a,2",
        "2026-03-01 10:02,a,2,C",
        "2026-03-01T10:03:00,,2,C",
        "2026-03-01T10:04:00,a,warm,C",
        "2026-03-01T10:05:00,a,inf,C",
        "2026-03-01T10:06:00,a,2,Q",
        "",
    ]
    table, skipped = H.table(stats(rows))
    assert skipped == 6, "skipped rows: %s" % skipped
    H.expect_row(table, "a", [1, 1.0, 1.0, 1.0, 1.0])


@test
def the_skipped_rows_in_the_json_output():
    data = json.loads("\n".join(stats([row(0, "a", 1), row(1, "a", 2, "K"), "not a row"], ["--json"])))
    assert data["skipped"] == 2, data


@test
def the_report_of_the_file_is_the_expected_report():
    rows, skipped = H.table(stats(H.sample("plant.csv")))
    H.expect_row(rows, "boiler", [4, 61.2, 64.0, 62.55, 62.5])
    H.expect_row(rows, "hall", [3, 20.0, 23.5, 21.5, 21.0])
    assert skipped == 2, "skipped rows: %s" % skipped


@test
def the_tests_of_the_project_pass():
    H.regress()


run()
