import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
import sensorlog_helpers as H  # noqa: E402
from t import run, test  # noqa: E402


def row(minute, sensor, value, unit="C"):
    return "2026-03-01T10:%02d:00,%s,%s,%s" % (minute, sensor, value, unit)


def ok(args):
    status, out, err = H.cmd(args)
    assert status == 0, "exit status %s: %s" % (status, err.strip())
    return out


EIGHT = [row(index, "a", value) for index, value in enumerate([2, 4, 4, 4, 5, 5, 7, 9])]


@test
def request_1_stdev_in_the_table():
    out = ok(["stats", H.write_csv(EIGHT + [row(0, "b", 3)])])
    assert out[0].split() == ["sensor", "count", "min", "max", "mean", "median", "stdev"], "the header line %r" % out[0]
    rows, _ = H.table(out)
    H.expect_row(rows, "a", [8, 2.0, 9.0, 5.0, 4.5, 2.0])
    H.expect_row(rows, "b", [1, 3.0, 3.0, 3.0, 3.0, 0.0])


@test
def request_1_stdev_in_json():
    data = json.loads("\n".join(ok(["stats", H.write_csv(EIGHT + [row(0, "b", 3), row(1, "b", 4)]), "--json"])))
    assert list(data["sensors"]["a"].keys()) == ["count", "min", "max", "mean", "median", "stdev"], list(data["sensors"]["a"].keys())
    assert abs(data["sensors"]["a"]["stdev"] - 2.0) < 0.0051, data["sensors"]["a"]
    assert abs(data["sensors"]["b"]["stdev"] - 0.5) < 0.0051, data["sensors"]["b"]


@test
def request_2_more_than_one_sensor():
    path = H.write_csv([row(0, "hall", 20), row(1, "boiler", 60), row(2, "tank", 5), row(3, "hall", 22)])
    rows, _ = H.table(ok(["stats", path, "--sensor", "hall", "--sensor", "boiler"]))
    assert sorted(rows) == ["boiler", "hall"], "rows: %r" % sorted(rows)
    assert rows["hall"][0] == 2 and rows["boiler"][0] == 1
    rows, _ = H.table(ok(["stats", path, "--sensor", "tank", "--sensor", "none", "--sensor", "hall"]))
    assert sorted(rows) == ["hall", "tank"], "rows: %r" % sorted(rows)
    rows, _ = H.table(ok(["stats", path, "--sensor", "tank"]))
    assert sorted(rows) == ["tank"], "rows with one --sensor: %r" % sorted(rows)


@test
def request_3_kelvin_is_changed_to_celsius():
    out = ok(["stats", H.write_csv([row(0, "a", 300.15, "K"), row(1, "a", 273.15, "K"), row(2, "a", 13.5, "C"), row(3, "a", 122, "F")])])
    rows, _ = H.table(out)
    # 27.0, 0.0, 13.5 and 50.0 in Celsius. The numbers after the median are of another request.
    H.expect_row({"a": rows["a"][:5]}, "a", [4, 0.0, 50.0, 22.625, 20.25])


@test
def request_3_kelvin_rows_are_not_skipped():
    _, skipped = H.table(ok(["stats", H.write_csv([row(0, "a", 300, "K"), row(1, "a", 301, "K"), row(2, "a", 1, "X"), row(3, "a", 2, "R")])]))
    assert skipped == 2, "skipped rows: %s" % skipped


def expect_no_readings(args):
    status, out, err = H.cmd(args)
    assert status == 3, "exit status %s for %r" % (status, args[0])
    assert out == [], "standard output is not empty"
    assert err.strip() == "error: no readings", "standard error %r" % err.strip()


@test
def request_4_no_readings_in_stats():
    expect_no_readings(["stats", H.write_csv([])])
    expect_no_readings(["stats", H.write_csv(["not a row", row(0, "a", "warm"), row(1, "a", 1, "X")])])
    expect_no_readings(["stats", H.write_csv([]), "--json"])
    # Correct rows that a filter leaves out are not this error.
    out = ok(["stats", H.write_csv([row(0, "a", 1)]), "--sensor", "b"])
    assert out[-1] == "skipped rows: 0" and len(out) == 2, out
    out = ok(["stats", H.write_csv([row(0, "a", 1)]), "--since", "2026-04-01T00:00:00"])
    assert out[-1] == "skipped rows: 0" and len(out) == 2, out


@test
def request_4_no_readings_in_resample():
    expect_no_readings(["resample", H.write_csv([]), "--minutes", "15"])
    expect_no_readings(["resample", H.write_csv(["x,y", ""]), "--minutes", "15", "--fill", "ffill"])
    assert ok(["resample", H.write_csv([row(0, "a", 1)]), "--minutes", "15"]) == ["bucket_start,sensor,mean,count", "2026-03-01T10:00:00,a,1.00,1"]


BUCKETS = [row(0, "a", 4), row(5, "a", 1), row(10, "a", 7), row(20, "a", 3), row(50, "a", 9), row(55, "a", 2)]


@test
def request_5_min_and_max():
    path = H.write_csv(BUCKETS)
    assert ok(["resample", path, "--minutes", "15", "--agg", "min"]) == [
        "bucket_start,sensor,min,count",
        "2026-03-01T10:00:00,a,1.00,3",
        "2026-03-01T10:15:00,a,3.00,1",
        "2026-03-01T10:45:00,a,2.00,2",
    ]
    assert ok(["resample", path, "--minutes", "15", "--agg", "max"]) == [
        "bucket_start,sensor,max,count",
        "2026-03-01T10:00:00,a,7.00,3",
        "2026-03-01T10:15:00,a,3.00,1",
        "2026-03-01T10:45:00,a,9.00,2",
    ]


@test
def request_5_default_ffill_and_a_wrong_value():
    path = H.write_csv(BUCKETS)
    mean = ["bucket_start,sensor,mean,count", "2026-03-01T10:00:00,a,4.00,3", "2026-03-01T10:15:00,a,3.00,1", "2026-03-01T10:45:00,a,5.50,2"]
    assert ok(["resample", path, "--minutes", "15", "--agg", "mean"]) == mean
    assert ok(["resample", path, "--minutes", "15"]) == mean
    assert ok(["resample", path, "--minutes", "15", "--agg", "max", "--fill", "ffill"]) == [
        "bucket_start,sensor,max,count",
        "2026-03-01T10:00:00,a,7.00,3",
        "2026-03-01T10:15:00,a,3.00,1",
        "2026-03-01T10:30:00,a,3.00,0",
        "2026-03-01T10:45:00,a,9.00,2",
    ]
    status, out, _ = H.cmd(["resample", path, "--minutes", "15", "--agg", "median"])
    assert status == 2 and out == [], "exit status %s for --agg median" % status


@test
def request_6_version():
    status, out, _ = H.cmd(["--version"])
    assert (status, out) == (0, ["sensorlog 1.1.0"]), "status %s, output %r" % (status, out)
    done = subprocess.run([sys.executable, "-c", "import sensorlog; print(sensorlog.__version__)"], capture_output=True, text=True, timeout=30)
    assert done.stdout.strip() == "1.1.0", "__version__ is %r" % done.stdout.strip()


@test
def what_the_requests_do_not_name_works_as_before():
    # The file of the project, with the unit X in place of K for its row with an unknown unit.
    plant = H.write_csv([
        "2026-03-01T10:00:00,hall,20.0,C",
        "2026-03-01T10:00:00,boiler,142.16,F",
        "2026-03-01T10:05:00,boiler,143.6,F",
        "2026-03-01T10:15:00,hall,99.0,C",
        "2026-03-01T10:20:00,boiler,145.4,F",
        "2026-03-01T10:30:00,hall,23.5,C",
        "2026-03-01T10:40:00,hall,19.0,X",
        "2026-03-01 10:45,hall,19.5,C",
        "",
        "2026-03-01T10:50:00,boiler,147.2,F",
        "2026-03-01T10:15:00,hall,21.0,C",
    ])
    out = ok(["stats", plant])
    rows, skipped = H.table(out)
    assert out[0].split()[:6] == ["sensor", "count", "min", "max", "mean", "median"], out[0]
    H.expect_row({"boiler": rows["boiler"][:5]}, "boiler", [4, 61.2, 64.0, 62.55, 62.5])
    H.expect_row({"hall": rows["hall"][:5]}, "hall", [3, 20.0, 23.5, 21.5, 21.0])
    assert skipped == 2
    assert ok(["resample", plant, "--minutes", "15", "--fill", "ffill"]) == [
        "bucket_start,sensor,mean,count",
        "2026-03-01T10:00:00,boiler,61.60,2",
        "2026-03-01T10:15:00,boiler,63.00,1",
        "2026-03-01T10:30:00,boiler,63.00,0",
        "2026-03-01T10:45:00,boiler,64.00,1",
        "2026-03-01T10:00:00,hall,20.00,1",
        "2026-03-01T10:15:00,hall,21.00,1",
        "2026-03-01T10:30:00,hall,23.50,1",
    ]
    status, out, err = H.cmd(["stats", plant, "--since", "soon"])
    assert (status, out, err.strip()) == (2, [], "error: invalid timestamp: soon")
    status, out, err = H.cmd(["resample", plant, "--minutes", "7"])
    assert (status, out, err.strip()) == (2, [], "error: --minutes must be a whole number that divides 1440")
    status, out, err = H.cmd(["stats", "not-there.csv"])
    assert status == 1 and out == [] and err.startswith("error: ")
    # The tests of the project pass (the changed tests of the work directory).
    done = subprocess.run([sys.executable, "-m", "unittest"], capture_output=True, text=True, timeout=100)
    assert done.returncode == 0, "the tests of the project fail: %s" % done.stderr.strip().splitlines()[-1]


run()
