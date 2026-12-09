import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402

ROWS = [
    "2026-03-01T10:00:00,a,1,C",
    "2026-03-01T10:10:00,a,2,C",
    "2026-03-01T10:20:00,a,6,C",
    "2026-03-01T10:30:00,a,11,C",
    "2026-03-01T10:10:00,b,40,C",
    "2026-03-02T10:10:00,b,50,C",
    "a wrong row",
]


def stats(extra, rows=ROWS):
    status, out, err = H.cmd(["stats", H.write_csv(rows)] + list(extra))
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


@test
def since_includes_its_time():
    rows, _ = H.table(stats(["--since", "2026-03-01T10:20:00"]))
    H.expect_row(rows, "a", [2, 6.0, 11.0, 8.5, 8.5])
    H.expect_row(rows, "b", [1, 50.0, 50.0, 50.0, 50.0])


@test
def until_does_not_include_its_time():
    rows, _ = H.table(stats(["--until", "2026-03-01T10:20:00"]))
    H.expect_row(rows, "a", [2, 1.0, 2.0, 1.5, 1.5])
    H.expect_row(rows, "b", [1, 40.0, 40.0, 40.0, 40.0])


@test
def since_and_until_together():
    rows, _ = H.table(stats(["--since", "2026-03-01T10:10:00", "--until", "2026-03-01T10:30:00"]))
    H.expect_row(rows, "a", [2, 2.0, 6.0, 4.0, 4.0])
    H.expect_row(rows, "b", [1, 40.0, 40.0, 40.0, 40.0])


@test
def a_window_with_one_sensor():
    out = stats(["--sensor", "b", "--since", "2026-03-02T00:00:00"])
    rows, _ = H.table(out)
    assert list(rows) == ["b"], "rows: %r" % list(rows)
    H.expect_row(rows, "b", [1, 50.0, 50.0, 50.0, 50.0])


@test
def a_wrong_timestamp():
    path = H.write_csv(ROWS)
    for option, text in (("--since", "yesterday"), ("--until", "2026-03-01"), ("--since", "2026-03-01 10:00:00"), ("--until", "2026-13-01T10:00:00")):
        status, out, err = H.cmd(["stats", path, option, text])
        assert status == 2, "exit status %s for %s %s" % (status, option, text)
        assert out == [], "standard output is not empty for %s %s" % (option, text)
        assert err.strip() == "error: invalid timestamp: %s" % text, "standard error %r" % err.strip()


@test
def a_window_without_readings():
    out = stats(["--since", "2026-04-01T00:00:00"])
    assert out[0].split() == ["sensor", "count", "min", "max", "mean", "median"], out[0]
    assert out[1:] == ["skipped rows: 1"], out[1:]
    data = json.loads("\n".join(stats(["--since", "2026-04-01T00:00:00", "--json"])))
    assert data == {"sensors": {}, "skipped": 1}, data


@test
def the_window_does_not_change_the_number_of_skipped_rows():
    rows = ROWS + ["2026-03-01T10:40:00,a,warm,C", "2026-03-05T10:40:00,a,3,X"]
    _, skipped = H.table(stats(["--until", "2026-03-01T10:05:00"], rows))
    assert skipped == 3, "skipped rows: %s" % skipped


@test
def the_select_function():
    from sensorlog.clean import select

    def at(minute):
        return datetime(2026, 3, 1, 10, minute, 0)

    readings = [(at(0), "a", 1.0), (at(10), "a", 2.0), (at(20), "a", 3.0), (at(10), "b", 9.0)]
    assert select(readings, since=at(10)) == readings[1:]
    assert select(readings, until=at(20)) == [readings[0], readings[1], readings[3]]
    assert select(readings, sensor="a", since=at(10), until=at(20)) == [readings[1]]
    assert select(readings) == readings


@test
def the_tests_of_the_project_pass_and_the_report_without_a_window_is_as_before():
    H.regress()
    rows, skipped = H.table(stats([]))
    H.expect_row(rows, "a", [4, 1.0, 11.0, 5.0, 4.0])
    H.expect_row(rows, "b", [2, 40.0, 50.0, 45.0, 45.0])
    assert skipped == 1


run()
