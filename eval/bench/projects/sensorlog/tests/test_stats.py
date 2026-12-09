import unittest
from datetime import datetime

from sensorlog.stats import mean, median, summarize


class StatsTest(unittest.TestCase):
    def test_mean(self):
        self.assertAlmostEqual(mean([1.0, 2.0, 4.5]), 2.5)

    def test_median_of_an_odd_count(self):
        self.assertEqual(median([5.0, 1.0, 3.0]), 3.0)

    def test_median_of_an_even_count(self):
        self.assertEqual(median([4.0, 1.0, 3.0, 2.0]), 2.5)

    def test_summarize(self):
        time = datetime(2026, 3, 1, 10, 0, 0)
        summary = summarize([(time, "a", 1.0), (time, "a", 2.0), (time, "a", 6.0), (time, "b", 7.5)])
        self.assertEqual(summary["a"], {"count": 3, "min": 1.0, "max": 6.0, "mean": 3.0, "median": 2.0})
        self.assertEqual(summary["b"]["count"], 1)


if __name__ == "__main__":
    unittest.main()
