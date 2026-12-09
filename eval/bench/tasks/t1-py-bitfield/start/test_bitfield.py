import unittest

from bitfield import pack, unpack

LAYOUT = [("enable", 0, 0), ("mode", 3, 1), ("count", 15, 8)]


class BitfieldTest(unittest.TestCase):
    def test_pack(self):
        self.assertEqual(pack(LAYOUT, {"enable": 1, "mode": 5, "count": 200}), 51211)

    def test_unpack(self):
        self.assertEqual(unpack(LAYOUT, 51211), {"enable": 1, "mode": 5, "count": 200})

    def test_value_that_does_not_fit(self):
        with self.assertRaises(ValueError):
            pack(LAYOUT, {"enable": 2, "mode": 0, "count": 0})


if __name__ == "__main__":
    unittest.main()
