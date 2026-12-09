Write the module `semver.py` for version texts of the form `MAJOR.MINOR.PATCH` or `MAJOR.MINOR.PATCH-PRERELEASE`.

`parse(text)` gives a tuple `(major, minor, patch, prerelease)`.

- `major`, `minor` and `patch` are whole numbers written with digits only, without leading zeros (`0` is permitted, `01` is not).
- `PRERELEASE` is one or more identifiers with `.` between them. An identifier has one or more of the characters `0-9`, `a-z`, `A-Z` and `-`. An identifier of digits only has no leading zeros.
- `prerelease` is a tuple of the identifiers. An identifier of digits only becomes an int. Another identifier stays a str. Without a pre-release part, `prerelease` is the empty tuple `()`.
- Examples: `parse("1.2.3")` is `(1, 2, 3, ())`. `parse("1.0.0-rc.1")` is `(1, 0, 0, ("rc", 1))`. `parse("2.10.0-alpha")` is `(2, 10, 0, ("alpha",))`.
- A text that does not have this form is a `ValueError`. Examples: `"1.2"`, `"1.2.3.4"`, `"01.2.3"`, `"1.2.3-"`, `"1.2.3-rc..1"`, `"1.2.3-01"`, `"v1.2.3"`, `" 1.2.3"`, `"1.2.3+build"`, `""`. A value that is not a str is also a `ValueError`.

`compare(a, b)` compares two version texts. It gives -1 when a is lower, 0 when they are equal, 1 when a is higher.

- `major`, `minor` and `patch` are compared as numbers, in this order.
- When these numbers are equal, a version with a pre-release part is lower than the version without one: `"1.0.0-rc.1"` is lower than `"1.0.0"`.
- Two pre-release parts are compared identifier by identifier from the left. Two ints are compared as numbers. Two strs are compared in ASCII order. An int is lower than a str.
- When one part ends and all its identifiers are equal to the first identifiers of the other part, the shorter part is lower: `"1.0.0-alpha"` is lower than `"1.0.0-alpha.1"`.
- A text that `parse` does not take is a `ValueError`.

`sort_versions(texts)` gives a new list with the version texts from the lowest to the highest. Texts that compare as equal keep their order. The list `texts` is not changed.

The file `semver.py` has the three function names. The file `test_semver.py` has a few tests. Run them with `python3 -m unittest -v` (use `python` when the computer has no `python3` command). They do not cover every rule.
