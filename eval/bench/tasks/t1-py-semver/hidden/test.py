import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
from t import run, test  # noqa: E402


def mod():
    import semver

    return semver


def rejects(call):
    try:
        call()
    except ValueError:
        return
    except Exception as error:
        raise AssertionError("%s in place of ValueError" % type(error).__name__)
    raise AssertionError("no ValueError")


@test
def parse_examples():
    assert mod().parse("1.2.3") == (1, 2, 3, ())
    assert mod().parse("1.0.0-rc.1") == (1, 0, 0, ("rc", 1))
    assert mod().parse("2.10.0-alpha") == (2, 10, 0, ("alpha",))


@test
def parse_zeros_and_large_numbers():
    assert mod().parse("0.0.0") == (0, 0, 0, ())
    assert mod().parse("10.200.3000") == (10, 200, 3000, ())
    assert mod().parse("1.0.0-0") == (1, 0, 0, (0,))


@test
def parse_identifier_kinds():
    # A hyphen is part of an identifier. Digits with a letter or a hyphen are a str.
    assert mod().parse("1.0.0-x-y.7") == (1, 0, 0, ("x-y", 7))
    assert mod().parse("1.0.0-1a.2-b.03x") == (1, 0, 0, ("1a", "2-b", "03x"))
    assert mod().parse("1.0.0-Beta.11") == (1, 0, 0, ("Beta", 11))
    assert mod().parse("1.0.0--") == (1, 0, 0, ("-",))


@test
def parse_rejects_a_wrong_number_part():
    for text in ("1.2", "1.2.3.4", "01.2.3", "1.02.3", "1.2.03", "v1.2.3", "1.2.x", "1..3", "-1.2.3", ""):
        rejects(lambda: mod().parse(text))


@test
def parse_rejects_a_wrong_pre_release_part():
    for text in ("1.2.3-", "1.2.3-rc..1", "1.2.3-01", "1.2.3-rc.", "1.2.3-.rc", "1.2.3-rc_1", "1.2.3-rc 1", "1.2.3+build", "1.2.3-rc+b"):
        rejects(lambda: mod().parse(text))


@test
def parse_rejects_spaces_and_other_types():
    for value in (" 1.2.3", "1.2.3 ", "1.2.3\n", None, 123, 1.2, ("1", "2", "3")):
        rejects(lambda: mod().parse(value))


@test
def compare_numbers():
    c = mod().compare
    assert c("2.0.0", "1.99.99") == 1
    assert c("1.9.0", "1.10.0") == -1
    assert c("1.2.3", "1.2.3") == 0
    assert c("1.2.10", "1.2.9") == 1
    assert c("0.9.9", "1.0.0") == -1


@test
def compare_pre_release_against_release():
    c = mod().compare
    assert c("1.0.0-rc.1", "1.0.0") == -1
    assert c("1.0.0", "1.0.0-alpha") == 1
    assert c("1.0.1-alpha", "1.0.0") == 1
    assert c("1.0.0-rc.1", "1.0.0-rc.1") == 0


@test
def compare_identifiers():
    c = mod().compare
    assert c("1.0.0-alpha", "1.0.0-beta") == -1
    assert c("1.0.0-beta.2", "1.0.0-beta.11") == -1  # ints as numbers
    assert c("1.0.0-1", "1.0.0-alpha") == -1  # an int is lower than a str
    assert c("1.0.0-alpha.beta", "1.0.0-alpha.1") == 1
    assert c("1.0.0-Beta", "1.0.0-alpha") == -1  # ASCII order: "B" is before "a"
    assert c("1.0.0-rc-1", "1.0.0-rc.1") == 1  # "rc-1" is one identifier, higher than "rc"


@test
def compare_shorter_part_is_lower():
    c = mod().compare
    assert c("1.0.0-alpha", "1.0.0-alpha.1") == -1
    assert c("1.0.0-alpha.1.2", "1.0.0-alpha.1") == 1
    assert c("1.0.0-a.b", "1.0.0-a.b.0") == -1


@test
def compare_rejects_a_wrong_text():
    rejects(lambda: mod().compare("1.0", "1.0.0"))
    rejects(lambda: mod().compare("1.0.0", "1.0.0-01"))


@test
def sort_full_order():
    order = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1", "1.1.0-0", "1.1.0", "2.0.0"]
    mixed = [order[i] for i in (7, 2, 11, 0, 5, 9, 3, 1, 10, 6, 4, 8)]
    before = list(mixed)
    assert mod().sort_versions(mixed) == order
    assert mixed == before, "the list was changed"
    assert mod().sort_versions([]) == []


@test
def sort_keeps_the_order_of_equal_texts():
    result = mod().sort_versions(["2.0.0", "1.0.0", "2.0.0", "1.0.0-rc.1"])
    assert result == ["1.0.0-rc.1", "1.0.0", "2.0.0", "2.0.0"]


run()
