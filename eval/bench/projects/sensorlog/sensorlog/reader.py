import csv
import math
from datetime import datetime

from .units import to_celsius

HEADER = ["timestamp", "sensor", "value", "unit"]
TIME_FORM = "%Y-%m-%dT%H:%M:%S"


def parse_time(text):
    """The datetime of a timestamp text. A text with another form raises ValueError."""
    return datetime.strptime(text, TIME_FORM)


def read_readings(path):
    """Reads a CSV file of readings. Gives (readings, skipped).

    A reading is (timestamp, sensor, value in Celsius). skipped is the number of wrong rows.
    A first line that is not the header raises ValueError.
    """
    readings = []
    skipped = 0
    with open(path, newline="", encoding="utf-8") as handle:
        rows = csv.reader(handle)
        if next(rows, None) != HEADER:
            raise ValueError("the first line must be %s" % ",".join(HEADER))
        for row in rows:
            if not row:
                continue  # a blank line
            if len(row) != 4:
                skipped += 1
                continue
            try:
                timestamp = parse_time(row[0].strip())
                number = float(row[2])
            except ValueError:
                skipped += 1
                continue
            sensor = row[1].strip()
            if not sensor or not math.isfinite(number):
                skipped += 1
                continue
            try:
                value = to_celsius(number, row[3].strip())
            except ValueError:
                skipped += 1
                continue
            readings.append((timestamp, sensor, value))
    return readings, skipped
