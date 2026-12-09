import unittest
from datetime import datetime

from sensorlog.resample import bucket_start, resample

from . import run, write_csv


def at(hour, minute, second=0):
    return datetime(2026, 3, 1, hour, minute, second)


class ResampleTest(unittest.TestCase):
    def test_buckets_are_counted_from_midnight(self):
        self.assertEqual(bucket_start(at(10, 29, 59), 15), at(10, 15))
        self.assertEqual(bucket_start(at(10, 30), 15), at(10, 30))
        self.assertEqual(bucket_start(at(13, 7), 120), at(12, 0))

    def test_mean_and_count_of_each_bucket(self):
        readings = [(at(10, 0), "a", 1.0), (at(10, 14), "a", 2.0), (at(10, 15), "a", 5.0), (at(10, 2), "b", 9.0)]
        self.assertEqual(resample(readings, 15), [(at(10, 0), "a", 1.5, 2), (at(10, 15), "a", 5.0, 1), (at(10, 0), "b", 9.0, 1)])

    def test_ffill_gives_rows_to_the_buckets_without_readings(self):
        readings = [(at(10, 0), "a", 4.0), (at(10, 50), "a", 8.0), (at(10, 20), "b", 1.0)]
        rows = resample(readings, 15, "ffill")
        self.assertEqual(rows, [(at(10, 0), "a", 4.0, 1), (at(10, 15), "a", 4.0, 0), (at(10, 30), "a", 4.0, 0), (at(10, 45), "a", 8.0, 1), (at(10, 15), "b", 1.0, 1)])

    def test_the_command_prints_csv(self):
        path = write_csv(["2026-03-01T10:00:00,a,1,C", "2026-03-01T10:14:00,a,2,C", "2026-03-01T10:15:00,a,5,C"])
        status, out, _ = run(["resample", path, "--minutes", "15"])
        self.assertEqual(status, 0)
        self.assertEqual(out.splitlines(), ["bucket_start,sensor,mean,count", "2026-03-01T10:00:00,a,1.50,2", "2026-03-01T10:15:00,a,5.00,1"])

    def test_minutes_must_divide_a_day(self):
        path = write_csv(["2026-03-01T10:00:00,a,1,C"])
        for value in ("7", "0", "abc", "2000"):
            status, out, err = run(["resample", path, "--minutes", value])
            self.assertEqual((status, out, err), (2, "", "error: --minutes must be a whole number that divides 1440\n"), value)


if __name__ == "__main__":
    unittest.main()
