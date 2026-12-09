"""Helpers of the hidden tests of the sensorlog tasks.

A hidden test runs in the work directory, which has the project of the task.
"""
import atexit
import os
import shutil
import subprocess
import sys
import tempfile

# The original project. The work directory has a copy that the task changed.
PROJECT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "projects", "sensorlog")
HEADER = "timestamp,sensor,value,unit"

_temp = tempfile.mkdtemp(prefix="sensorlog-hidden-")
atexit.register(shutil.rmtree, _temp, True)
_files = [0]


def write_csv(rows, header=HEADER):
    """Writes a temporary CSV file with the header and these row texts. Gives its path."""
    _files[0] += 1
    path = os.path.join(_temp, "%d.csv" % _files[0])
    with open(path, "w", newline="\n") as handle:
        handle.write("".join(line + "\n" for line in [header] + list(rows)))
    return path


def sample(name):
    """A data file of the original project."""
    return os.path.join(PROJECT, "data", name)


def cmd(args, timeout=60):
    """Runs "python -m sensorlog" with args in the work directory. Gives (status, output lines, error text)."""
    done = subprocess.run([sys.executable, "-m", "sensorlog"] + list(args), capture_output=True, text=True, timeout=timeout)
    return done.returncode, [line for line in done.stdout.splitlines() if line.strip()], done.stderr


def table(lines):
    """The rows of a stats table: ({sensor: [numbers of the row]}, skipped rows). The header is checked by the caller."""
    rows = {}
    skipped = None
    for line in lines[1:]:
        if line.startswith("skipped rows:"):
            skipped = int(line.split(":")[1])
            continue
        cells = line.split()
        rows[cells[0]] = [float(cell) for cell in cells[1:]]
    return rows, skipped


def expect_row(rows, sensor, numbers):
    """Compares one row of a stats table with the expected numbers (count first). Two decimals can differ by rounding."""
    assert sensor in rows, "no row for %s" % sensor
    got = rows[sensor]
    assert len(got) == len(numbers), "the row of %s has %d numbers, not %d" % (sensor, len(got), len(numbers))
    for index, (a, b) in enumerate(zip(got, numbers)):
        assert abs(a - b) <= (0 if index == 0 else 0.0051), "%s: %r is not %r (column %d)" % (sensor, a, b, index + 2)


def regress(skip=()):
    """Runs the original test files of the project on the code of the work directory. skip: test file names to leave out."""
    target = os.path.join(os.getcwd(), "bench_regress")
    shutil.rmtree(target, True)
    os.mkdir(target)
    try:
        for name in sorted(os.listdir(os.path.join(PROJECT, "tests"))):
            if name.endswith(".py") and name not in skip:
                shutil.copy(os.path.join(PROJECT, "tests", name), os.path.join(target, name))
        done = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "bench_regress", "-t", "."], capture_output=True, text=True, timeout=100)
        if done.returncode != 0:
            failed = [line for line in done.stderr.splitlines() if line.startswith(("FAIL:", "ERROR:"))][:3]
            raise AssertionError("tests of the project fail: %s" % ("; ".join(failed) or done.stderr.strip().splitlines()[-1]))
    finally:
        shutil.rmtree(target, True)
