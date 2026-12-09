# Test harness of the hidden tests (Python 3.9 or later). A hidden test runs in the work directory:
#   import os, sys
#   sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
#   sys.path.insert(0, os.getcwd())
#   from t import test, run
#   @test
#   def name(): ...
#   run()
# Each case is one point. The score "passed/total" goes to the file $SCORE_FILE after each case, so a case that
# never ends keeps the points of the cases before it. Exit status 0 only when every case passed.
import os
import subprocess
import sys

_cases = []


def test(fn):
    _cases.append(fn)
    return fn


def _write_score(passed):
    path = os.environ.get("SCORE_FILE")
    if path:
        with open(path, "w") as handle:
            handle.write("%d/%d\n" % (passed, len(_cases)))


def run():
    passed = 0
    _write_score(0)
    for fn in _cases:
        try:
            fn()
            passed += 1
            print("ok    " + fn.__name__)
        except KeyboardInterrupt:
            raise
        except BaseException as error:  # also SystemExit from the code under test
            text = (str(error) or type(error).__name__).splitlines()[0]
            print("FAIL  %s: %s" % (fn.__name__, text))
        _write_score(passed)
    print("SCORE: %d/%d" % (passed, len(_cases)))
    sys.exit(0 if _cases and passed == len(_cases) else 1)


def python(args, stdin=None, timeout=60):
    """Runs the Python of this process with args in the work directory. Gives (exit status, stdout, stderr)."""
    done = subprocess.run([sys.executable] + list(args), input=stdin, capture_output=True, text=True, timeout=timeout)
    return done.returncode, done.stdout, done.stderr


def numbers(line):
    """The numbers of a text line, for a comparison that does not depend on column widths."""
    import re

    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", line)]


def near(a, b, tolerance):
    return abs(a - b) <= tolerance
