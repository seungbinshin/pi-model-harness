from datetime import timedelta


def bucket_start(timestamp, minutes):
    """The start of the bucket of this timestamp. Buckets of N minutes are counted from midnight."""
    since_midnight = timestamp.hour * 60 + timestamp.minute
    start = since_midnight - since_midnight % minutes
    return timestamp.replace(hour=start // 60, minute=start % 60, second=0, microsecond=0)


def resample(readings, minutes, fill="none"):
    """Gives rows (bucket_start, sensor, mean, count), sorted by sensor, then by bucket_start.

    minutes divides 1440. fill "ffill": a bucket without readings between two buckets of a sensor
    gets a row with the mean of the row before it and the count 0.
    """
    buckets = {}
    for timestamp, sensor, value in readings:
        buckets.setdefault((sensor, bucket_start(timestamp, minutes)), []).append(value)
    rows = []
    step = timedelta(minutes=minutes)
    for (sensor, start), values in sorted(buckets.items()):
        if fill == "ffill" and rows and rows[-1][1] == sensor:
            gap = rows[-1][0] + step
            while gap < start:
                rows.append((gap, sensor, rows[-1][2], 0))
                gap += step
        rows.append((start, sensor, sum(values) / len(values), len(values)))
    return rows
