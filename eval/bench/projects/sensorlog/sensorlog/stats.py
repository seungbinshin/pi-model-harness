def mean(values):
    return sum(values) / len(values)


def median(values):
    """The middle value. For an even number of values: the mean of the two middle values."""
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2.0


def summarize(readings):
    """Gives a dict from sensor to {"count", "min", "max", "mean", "median"}."""
    by_sensor = {}
    for _, sensor, value in readings:
        by_sensor.setdefault(sensor, []).append(value)
    return {
        sensor: {"count": len(values), "min": min(values), "max": max(values), "mean": mean(values), "median": median(values)}
        for sensor, values in by_sensor.items()
    }
