import unittest

from sensorlog.units import to_celsius


class UnitsTest(unittest.TestCase):
    def test_celsius_stays(self):
        self.assertEqual(to_celsius(21.5, "C"), 21.5)

    def test_fahrenheit_is_changed_to_celsius(self):
        self.assertAlmostEqual(to_celsius(212.0, "F"), 100.0)
        self.assertAlmostEqual(to_celsius(32.0, "F"), 0.0)
        self.assertAlmostEqual(to_celsius(-40.0, "F"), -40.0)

    def test_unknown_unit(self):
        with self.assertRaises(ValueError):
            to_celsius(1.0, "X")


if __name__ == "__main__":
    unittest.main()
