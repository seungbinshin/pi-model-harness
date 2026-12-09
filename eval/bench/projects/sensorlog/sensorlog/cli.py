import argparse
import sys

from .clean import clean, select
from .reader import parse_time, read_readings
from .report import resample_csv, stats_json, stats_table
from .resample import resample
from .stats import summarize


class CommandError(Exception):
    """A problem that ends the command with a message and an exit status."""

    def __init__(self, message, status):
        super().__init__(message)
        self.message = message
        self.status = status


def build_parser():
    parser = argparse.ArgumentParser(prog="sensorlog", description="Statistics of sensor readings.")
    commands = parser.add_subparsers(dest="command", required=True)
    stats = commands.add_parser("stats", help="statistics for each sensor")
    stats.add_argument("file")
    stats.add_argument("--sensor", help="only this sensor")
    stats.add_argument("--since", help="only readings at or after this timestamp")
    stats.add_argument("--until", help="only readings before this timestamp")
    stats.add_argument("--json", action="store_true", help="print JSON")
    buckets = commands.add_parser("resample", help="the mean of each time bucket")
    buckets.add_argument("file")
    buckets.add_argument("--minutes", required=True, help="the size of a bucket")
    buckets.add_argument("--fill", choices=["none", "ffill"], default="none", help="rows for buckets without readings")
    return parser


def time_of(text):
    try:
        return parse_time(text)
    except ValueError:
        raise CommandError("invalid timestamp: %s" % text, 2)


def load(path):
    """The cleaned readings of a file and the number of skipped rows."""
    try:
        readings, skipped = read_readings(path)
    except OSError:
        raise CommandError("cannot read %s" % path, 1)
    except ValueError as error:
        raise CommandError(str(error), 1)
    return clean(readings), skipped


def run_stats(args, out):
    since = time_of(args.since) if args.since is not None else None
    until = time_of(args.until) if args.until is not None else None
    readings, skipped = load(args.file)
    summary = summarize(select(readings, sensor=args.sensor, since=since, until=until))
    out.write(stats_json(summary, skipped) if args.json else stats_table(summary, skipped))


def run_resample(args, out):
    minutes = int(args.minutes) if args.minutes.isdigit() else 0
    if minutes < 1 or 1440 % minutes != 0:
        raise CommandError("--minutes must be a whole number that divides 1440", 2)
    readings, _ = load(args.file)
    out.write(resample_csv(resample(readings, minutes, args.fill)))


COMMANDS = {
    "stats": run_stats,
    "resample": run_resample,
}


def main(argv=None, out=None, err=None):
    """Runs one command. Gives the exit status."""
    out = out or sys.stdout
    err = err or sys.stderr
    args = build_parser().parse_args(argv)
    try:
        COMMANDS[args.command](args, out)
    except CommandError as error:
        err.write("error: %s\n" % error.message)
        return error.status
    return 0
