import io
import os
import tempfile

from sensorlog.cli import main

HEADER = "timestamp,sensor,value,unit\n"


def write_csv(rows, header=HEADER):
    """Writes a temporary CSV file with these row texts. Gives its path."""
    handle, path = tempfile.mkstemp(suffix=".csv")
    with os.fdopen(handle, "w", newline="\n") as out:
        out.write(header + "".join(row + "\n" for row in rows))
    return path


def run(argv):
    """Runs a command. Gives (exit status, standard output, standard error)."""
    out = io.StringIO()
    err = io.StringIO()
    status = main(argv, out=out, err=err)
    return status, out.getvalue(), err.getvalue()
