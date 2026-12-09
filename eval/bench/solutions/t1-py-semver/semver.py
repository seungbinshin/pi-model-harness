import functools
import re

_NUMBER = r"(0|[1-9][0-9]*)"
_FORM = re.compile(r"^%s\.%s\.%s(?:-([0-9A-Za-z.-]+))?$" % (_NUMBER, _NUMBER, _NUMBER))
_IDENTIFIER = re.compile(r"^[0-9A-Za-z-]+$")


def parse(text):
    if not isinstance(text, str):
        raise ValueError("the version must be a str")
    match = _FORM.match(text)
    # "$" also matches before a last line break: compare the lengths.
    if not match or match.end() != len(text):
        raise ValueError("not a version: %r" % (text,))
    identifiers = []
    if match.group(4) is not None:
        for part in match.group(4).split("."):
            if not _IDENTIFIER.match(part):
                raise ValueError("not a version: %r" % (text,))
            if part.isdigit():
                if len(part) > 1 and part[0] == "0":
                    raise ValueError("not a version: %r" % (text,))
                identifiers.append(int(part))
            else:
                identifiers.append(part)
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)), tuple(identifiers))


def _cmp(a, b):
    return (a > b) - (a < b)


def _compare_identifier(a, b):
    if isinstance(a, int) and isinstance(b, int):
        return _cmp(a, b)
    if isinstance(a, int):
        return -1
    if isinstance(b, int):
        return 1
    return _cmp(a, b)


def compare(a, b):
    va = parse(a)
    vb = parse(b)
    numbers = _cmp(va[:3], vb[:3])
    if numbers:
        return numbers
    pa, pb = va[3], vb[3]
    if not pa or not pb:
        return _cmp(bool(pb), bool(pa))  # the version without a pre-release part is higher
    for x, y in zip(pa, pb):
        result = _compare_identifier(x, y)
        if result:
            return result
    return _cmp(len(pa), len(pb))


def sort_versions(texts):
    return sorted(texts, key=functools.cmp_to_key(compare))
