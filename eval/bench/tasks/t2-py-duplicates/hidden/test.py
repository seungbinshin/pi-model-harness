import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402


def stats(path, extra=()):
    status, out, err = H.cmd(["stats", path] + list(extra))
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


@test
def the_file_of_the_report():
    rows, skipped = H.table(stats(H.sample("plant.csv")))
    H.expect_row(rows, "hall", [3, 20.0, 23.5, 21.5, 21.0])
    H.expect_row(rows, "boiler", [4, 61.2, 64.0, 62.55, 62.5])
    assert skipped == 2, "skipped rows: %s" % skipped


@test
def the_last_of_three_rows_wins():
    path = H.write_csv(["2026-03-01T10:00:00,a,1,C", "2026-03-01T10:00:00,a,2,C", "2026-03-01T10:00:00,a,3,C", "2026-03-01T10:05:00,a,5,C"])
    rows, _ = H.table(stats(path))
    H.expect_row(rows, "a", [2, 3.0, 5.0, 4.0, 4.0])


@test
def the_later_row_can_be_far_from_the_earlier_row():
    path = H.write_csv([
        "2026-03-01T10:00:00,a,100,C",
        "2026-03-01T10:01:00,a,10,C",
        "2026-03-01T10:02:00,b,7,C",
        "2026-03-01T10:03:00,a,30,C",
        "2026-03-01T09:00:00,b,8,C",
        "2026-03-01T10:00:00,a,20,C",
    ])
    rows, _ = H.table(stats(path))
    H.expect_row(rows, "a", [3, 10.0, 30.0, 20.0, 20.0])
    H.expect_row(rows, "b", [2, 7.0, 8.0, 7.5, 7.5])


@test
def rows_of_different_sensors_at_one_time_do_not_replace_each_other():
    path = H.write_csv([
        "2026-03-01T10:00:00,a,1,C",
        "2026-03-01T10:00:00,b,50,F",
        "2026-03-01T10:00:00,a,4,C",
        "2026-03-01T10:00:00,b,212,F",
    ])
    data = json.loads("\n".join(stats(path, ["--json"])))
    assert data["sensors"]["a"] == {"count": 1, "min": 4.0, "max": 4.0, "mean": 4.0, "median": 4.0}, data["sensors"]["a"]
    assert data["sensors"]["b"]["count"] == 1 and abs(data["sensors"]["b"]["max"] - 100.0) < 0.0051, data["sensors"]["b"]


@test
def resample_uses_the_later_row():
    path = H.write_csv(["2026-03-01T10:00:00,a,90,C", "2026-03-01T10:05:00,a,20,C", "2026-03-01T10:00:00,a,10,C"])
    status, out, err = H.cmd(["resample", path, "--minutes", "15"])
    assert status == 0, err.strip()
    assert out == ["bucket_start,sensor,mean,count", "2026-03-01T10:00:00,a,15.00,2"], out


@test
def the_tests_of_the_project_pass_and_a_file_without_such_rows_is_as_before():
    H.regress()
    rows, _ = H.table(stats(H.write_csv(["2026-03-01T10:00:00,a,1,C", "2026-03-01T10:01:00,a,2,C", "2026-03-01T10:02:00,a,6,C"])))
    H.expect_row(rows, "a", [3, 1.0, 6.0, 3.0, 2.0])


run()
