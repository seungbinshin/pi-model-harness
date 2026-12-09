import re
import sys

AMOUNT = re.compile(r"(-?)([0-9]+)(?:\.([0-9]{1,2}))?")


def cents_of(text):
    """The amount in whole cents, or None when the text is not an amount."""
    match = AMOUNT.fullmatch(text)
    if not match:
        return None
    cents = int(match.group(2)) * 100 + int((match.group(3) or "0").ljust(2, "0"))
    return -cents if match.group(1) else cents


def money(cents):
    sign = "-" if cents < 0 else ""
    return "%s%d.%02d" % (sign, abs(cents) // 100, abs(cents) % 100)


def main(argv):
    if len(argv) != 2:
        print("usage: tally.py <file>", file=sys.stderr)
        return 2
    try:
        with open(argv[1], encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except OSError as error:
        print("tally.py: %s" % error, file=sys.stderr)
        return 2
    totals = {}  # lower-case name -> [first spelling, cents]
    errors = []
    for number, line in enumerate(lines, start=1):
        text = line.strip()
        if not text or text.startswith("#"):
            continue
        name, colon, amount = text.partition(":")
        name = name.strip()
        if not colon:
            errors.append("line %d: no colon" % number)
            continue
        if not name:
            errors.append("line %d: no name" % number)
            continue
        cents = cents_of(amount.strip())
        if cents is None:
            errors.append("line %d: wrong amount %r" % (number, amount.strip()))
            continue
        entry = totals.setdefault(name.lower(), [name, 0])
        entry[1] += cents
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    for key, (name, cents) in sorted(totals.items(), key=lambda item: (-item[1][1], item[0])):
        print("%s %s" % (name, money(cents)))
    print("TOTAL %s" % money(sum(cents for _, cents in totals.values())))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
