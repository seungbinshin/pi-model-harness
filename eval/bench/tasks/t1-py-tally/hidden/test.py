import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
from t import python, run, test  # noqa: E402

TEMP = tempfile.mkdtemp(prefix="tally-")


def tally(text, name="in.txt"):
    """Runs tally.py on a file with this text. Gives (status, stdout lines, stderr lines)."""
    path = os.path.join(TEMP, name)
    with open(path, "w", newline="\n") as handle:
        handle.write(text)
    status, out, err = python(["tally.py", path])
    return status, out.splitlines(), [line for line in err.splitlines() if line.strip()]


def expect(text, lines):
    status, out, err = tally(text)
    assert status == 0, "exit status %s, stderr %r" % (status, err[:2])
    assert out == lines, "output %r" % (out,)


@test
def the_example():
    expect("# lunch\nKim: 12.50\nlee: 3\nkim: 0.25\n\nPark: -4.75\n", ["Kim 12.75", "lee 3.00", "Park -4.75", "TOTAL 11.00"])


@test
def names_in_different_case_are_one_name_with_the_first_spelling():
    expect("ANNA: 1\nanna: 2\nAnna: 3\nbob: 1\n", ["ANNA 6.00", "bob 1.00", "TOTAL 7.00"])


@test
def equal_totals_are_in_the_order_of_the_lower_case_names():
    expect("delta: 5\nBravo: 5\nalpha: 5\nCharlie: 5\nzed: 9\n", ["zed 9.00", "alpha 5.00", "Bravo 5.00", "Charlie 5.00", "delta 5.00", "TOTAL 29.00"])


@test
def comments_blank_lines_and_spaces():
    expect("   \n  # indented comment\n      \n  Kim Lee  :   2.5  \n#x: 1\nKim Lee: 1\n", ["Kim Lee 3.50", "TOTAL 3.50"])


@test
def amounts_are_added_exactly():
    expect("a: 0.10\na: 0.20\nb: 0.30\n", ["a 0.30", "b 0.30", "TOTAL 0.60"])
    expect("".join("p: 0.01\n" for _ in range(1000)) + "q: 9.99\n", ["p 10.00", "q 9.99", "TOTAL 19.99"])


@test
def negative_totals_and_zero():
    expect("a: -1\nb: -2.5\nc: 1\nc: -1\nd: -0\n", ["c 0.00", "d 0.00", "a -1.00", "b -2.50", "TOTAL -3.50"])


@test
def a_file_with_no_entry():
    expect("", ["TOTAL 0.00"])
    expect("# nothing\n\n", ["TOTAL 0.00"])


@test
def a_file_without_a_last_line_break_and_large_amounts():
    expect("a: 1234567.89\nb: 0.5", ["a 1234567.89", "b 0.50", "TOTAL 1234568.39"])


@test
def wrong_amounts_are_reported_with_their_line_numbers():
    status, out, err = tally("a: 1\nb: 1,000\n\nc: 12.345\nd: .5\ne: 5.\nf: +3\ng: 1e3\nh:\ni: 2\n")
    assert status == 1, "exit status %s" % status
    assert out == [], "standard output is not empty: %r" % (out,)
    assert len(err) == 7, "%d lines on standard error" % len(err)
    for line, number in zip(err, (2, 4, 5, 6, 7, 8, 9)):
        assert line.startswith("line %d: " % number) and len(line) > len("line %d: " % number), line


@test
def a_line_without_a_colon_or_without_a_name_is_wrong():
    status, out, err = tally("# c\nno colon here\n: 5\n   : 5\nok: 1\n")
    assert status == 1 and out == [], "exit status %s, output %r" % (status, out)
    assert [line.split(":")[0] for line in err] == ["line 2", "line 3", "line 4"], err


@test
def only_the_first_colon_separates():
    status, out, err = tally("a:b: 3\n")
    assert status == 1 and out == [] and len(err) == 1 and err[0].startswith("line 1: "), (status, out, err)


@test
def wrong_arguments_and_a_file_that_is_not_there():
    expect("a: 1\n", ["a 1.00", "TOTAL 1.00"])  # the program is there and runs
    for args in (["tally.py"], ["tally.py", "a.txt", "b.txt"], ["tally.py", os.path.join(TEMP, "not-there.txt")]):
        status, out, err = python(args)
        assert status == 2, "exit status %s for %r" % (status, args[1:])
        assert out == "", "standard output is not empty"
        assert err.strip() != "", "no message on standard error"


run()
