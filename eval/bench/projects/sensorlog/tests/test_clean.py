import unittest
from datetime import datetime

from sensorlog.clean import clean, select


def at(minute):
    return datetime(2026, 3, 1, 10, minute, 0)


class CleanTest(unittest.TestCase):
    def test_sorts_by_sensor_then_time(self):
        readings = [(at(5), "b", 1.0), (at(1), "b", 2.0), (at(9), "a", 3.0)]
        self.assertEqual(clean(readings), [(at(9), "a", 3.0), (at(1), "b", 2.0), (at(5), "b", 1.0)])

    def test_select_one_sensor(self):
        readings = [(at(1), "a", 1.0), (at(2), "b", 2.0)]
        self.assertEqual(select(readings, sensor="b"), [(at(2), "b", 2.0)])
        self.assertEqual(select(readings), readings)


if __name__ == "__main__":
    unittest.main()
