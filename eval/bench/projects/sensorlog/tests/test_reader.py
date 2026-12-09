import unittest
from datetime import datetime

from sensorlog.reader import read_readings

from . import write_csv


class ReaderTest(unittest.TestCase):
    def test_reads_rows_and_changes_fahrenheit(self):
        path = write_csv(["2026-03-01T10:00:00,hall,20.5,C", "2026-03-01T10:05:00,boiler,212,F"])
        readings, skipped = read_readings(path)
        self.assertEqual(skipped, 0)
        self.assertEqual(readings[0], (datetime(2026, 3, 1, 10, 0, 0), "hall", 20.5))
        self.assertAlmostEqual(readings[1][2], 100.0)

    def test_wrong_rows_are_skipped_and_counted(self):
        rows = [
            "2026-03-01T10:00:00,hall,20.5,C",
            "2026-03-01T10:00:00,hall,20.5",  # three fields
            "2026-03-01 10:00,hall,20.5,C",  # wrong timestamp
            "2026-03-01T10:00:00,,20.5,C",  # no sensor name
            "2026-03-01T10:00:00,hall,warm,C",  # wrong value
            "2026-03-01T10:00:00,hall,nan,C",  # nan is not permitted
            "2026-03-01T10:00:00,hall,20.5,X",  # unknown unit
        ]
        readings, skipped = read_readings(write_csv(rows))
        self.assertEqual(len(readings), 1)
        self.assertEqual(skipped, 6)

    def test_blank_lines_are_ignored(self):
        readings, skipped = read_readings(write_csv(["", "2026-03-01T10:00:00,hall,20.5,C", ""]))
        self.assertEqual((len(readings), skipped), (1, 0))

    def test_first_line_must_be_the_header(self):
        with self.assertRaises(ValueError):
            read_readings(write_csv(["2026-03-01T10:00:00,hall,20.5,C"], header="time,name,value,unit\n"))


if __name__ == "__main__":
    unittest.main()
