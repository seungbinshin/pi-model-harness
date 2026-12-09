import json

from .reader import TIME_FORM


def stats_table(summary, skipped):
    """The table of the stats command: one row for each sensor, then the number of skipped rows."""
    width = max([6] + [len(name) for name in summary])
    lines = ["%-*s %7s %9s %9s %9s %9s" % (width, "sensor", "count", "min", "max", "mean", "median")]
    for name in sorted(summary):
        row = summary[name]
        lines.append("%-*s %7d %9.2f %9.2f %9.2f %9.2f" % (width, name, row["count"], row["min"], row["max"], row["mean"], row["median"]))
    lines.append("skipped rows: %d" % skipped)
    return "\n".join(lines) + "\n"


def stats_json(summary, skipped):
    """The JSON text of the stats command. The numbers are rounded to 2 decimals."""
    sensors = {}
    for name in sorted(summary):
        row = summary[name]
        sensors[name] = {
            "count": row["count"],
            "min": round(row["min"], 2),
            "max": round(row["max"], 2),
            "mean": round(row["mean"], 2),
            "median": round(row["median"], 2),
        }
    return json.dumps({"sensors": sensors, "skipped": skipped}, indent=2) + "\n"


def resample_csv(rows):
    """The CSV text of the resample command."""
    lines = ["bucket_start,sensor,mean,count"]
    for start, sensor, value, count in rows:
        lines.append("%s,%s,%.2f,%d" % (start.strftime(TIME_FORM), sensor, value, count))
    return "\n".join(lines) + "\n"
