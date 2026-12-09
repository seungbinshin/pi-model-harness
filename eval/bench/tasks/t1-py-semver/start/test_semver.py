import unittest

from semver import compare, parse, sort_versions


class SemverTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse("1.0.0-rc.1"), (1, 0, 0, ("rc", 1)))

    def test_parse_rejects_leading_zeros(self):
        with self.assertRaises(ValueError):
            parse("01.2.3")

    def test_pre_release_is_lower(self):
        self.assertEqual(compare("1.0.0-rc.1", "1.0.0"), -1)

    def test_sort(self):
        self.assertEqual(sort_versions(["1.10.0", "1.9.0"]), ["1.9.0", "1.10.0"])


if __name__ == "__main__":
    unittest.main()
