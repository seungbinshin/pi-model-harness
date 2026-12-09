import json
import unittest

from . import run, write_csv

ROWS = [
    "2026-03-01T10:00:00,hall,20,C",
    "2026-03-01T10:10:00,hall,21,C",
    "2026-03-01T10:20:00,hall,25,C",
    "2026-03-01T10:00:00,boiler,212,F",
    "not a row",
]


class CliTest(unittest.TestCase):
    def test_stats_table(self):
        status, out, err = run(["stats", write_csv(ROWS)])
        self.assertEqual((status, err), (0, ""))
        lines = out.splitlines()
        self.assertEqual(lines[0].split(), ["sensor", "count", "min", "max", "mean", "median"])
        self.assertEqual(lines[1].split(), ["boiler", "1", "100.00", "100.00", "100.00", "100.00"])
        self.assertEqual(lines[2].split(), ["hall", "3", "20.00", "25.00", "22.00", "21.00"])
        self.assertEqual(lines[3], "skipped rows: 1")

    def test_stats_json(self):
        status, out, _ = run(["stats", write_csv(ROWS), "--json"])
        self.assertEqual(status, 0)
        data = json.loads(out)
        self.assertEqual(data["skipped"], 1)
        self.assertEqual(data["sensors"]["hall"], {"count": 3, "min": 20.0, "max": 25.0, "mean": 22.0, "median": 21.0})

    def test_stats_of_one_sensor(self):
        status, out, _ = run(["stats", write_csv(ROWS), "--sensor", "hall"])
        self.assertEqual(status, 0)
        self.assertEqual([line.split()[0] for line in out.splitlines()], ["sensor", "hall", "skipped"])

    def test_a_file_that_is_not_there(self):
        status, out, err = run(["stats", "no-such-file.csv"])
        self.assertEqual((status, out), (1, ""))
        self.assertTrue(err.startswith("error: "))

    def test_a_file_without_the_header(self):
        status, out, err = run(["stats", write_csv(ROWS, header="time,name,value,unit\n")])
        self.assertEqual((status, out), (1, ""))
        self.assertTrue(err.startswith("error: "))


if __name__ == "__main__":
    unittest.main()
