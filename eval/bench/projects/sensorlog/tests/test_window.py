import unittest
from datetime import datetime

from sensorlog.clean import select

from . import run, write_csv


def at(minute):
    return datetime(2026, 3, 1, 10, minute, 0)


class WindowTest(unittest.TestCase):
    def test_since_includes_its_time_and_until_does_not(self):
        readings = [(at(0), "a", 1.0), (at(10), "a", 2.0), (at(20), "a", 3.0)]
        self.assertEqual(select(readings, since=at(10)), readings[1:])
        self.assertEqual(select(readings, until=at(20)), readings[:2])
        self.assertEqual(select(readings, since=at(10), until=at(20)), readings[1:2])

    def test_stats_with_a_time_window(self):
        path = write_csv(["2026-03-01T10:00:00,a,1,C", "2026-03-01T10:10:00,a,2,C", "2026-03-01T10:20:00,a,6,C"])
        status, out, _ = run(["stats", path, "--since", "2026-03-01T10:10:00"])
        self.assertEqual(status, 0)
        self.assertEqual(out.splitlines()[1].split(), ["a", "2", "2.00", "6.00", "4.00", "4.00"])

    def test_a_wrong_timestamp(self):
        path = write_csv(["2026-03-01T10:00:00,a,1,C"])
        status, out, err = run(["stats", path, "--until", "yesterday"])
        self.assertEqual((status, out, err), (2, "", "error: invalid timestamp: yesterday\n"))


if __name__ == "__main__":
    unittest.main()
