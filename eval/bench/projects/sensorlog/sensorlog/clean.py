def clean(readings):
    """Removes replaced rows and sorts the readings by sensor, then by time.

    Two readings with the same timestamp and sensor: the reading that is later in the list replaces the earlier one.
    """
    latest = {}
    for timestamp, sensor, value in readings:
        latest[(sensor, timestamp)] = value
    return [(timestamp, sensor, value) for (sensor, timestamp), value in sorted(latest.items())]


def select(readings, sensor=None, since=None, until=None):
    """The readings of one sensor (None: all sensors) with since <= timestamp < until (None: no limit)."""
    out = []
    for timestamp, name, value in readings:
        if sensor is not None and name != sensor:
            continue
        if since is not None and timestamp < since:
            continue
        if until is not None and timestamp >= until:
            continue
        out.append((timestamp, name, value))
    return out
