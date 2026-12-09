import unittest
from datetime import datetime

from sensorlog.clean import clean


class DuplicatesTest(unittest.TestCase):
    def test_the_later_row_replaces_the_earlier_row(self):
        time = datetime(2026, 3, 1, 10, 0, 0)
        readings = [(time, "hall", 99.0), (datetime(2026, 3, 1, 10, 5, 0), "hall", 20.0), (time, "hall", 21.0)]
        self.assertEqual(clean(readings), [(time, "hall", 21.0), (datetime(2026, 3, 1, 10, 5, 0), "hall", 20.0)])


if __name__ == "__main__":
    unittest.main()
