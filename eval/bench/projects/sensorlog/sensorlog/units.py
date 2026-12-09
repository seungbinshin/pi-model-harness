def to_celsius(value, unit):
    """The value in Celsius. unit is "C" or "F". Another unit raises ValueError."""
    if unit == "C":
        return value
    if unit == "F":
        return (value - 32.0) * 5.0 / 9.0
    raise ValueError("unknown unit %r" % (unit,))
