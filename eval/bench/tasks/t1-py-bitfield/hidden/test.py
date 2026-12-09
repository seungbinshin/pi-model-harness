import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.insert(0, os.getcwd())
from t import run, test  # noqa: E402

LAYOUT = [("enable", 0, 0), ("mode", 3, 1), ("count", 15, 8)]


def mod():
    import bitfield

    return bitfield


def rejects(call):
    try:
        call()
    except ValueError:
        return
    except Exception as error:  # the wrong kind of error
        raise AssertionError("%s in place of ValueError" % type(error).__name__)
    raise AssertionError("no ValueError")


@test
def pack_example():
    assert mod().pack(LAYOUT, {"enable": 1, "mode": 5, "count": 200}) == 51211
    assert mod().pack(LAYOUT, {"enable": 0, "mode": 0, "count": 0}) == 0
    assert mod().pack(LAYOUT, {"enable": 1, "mode": 7, "count": 255}) == 0xFF0F


@test
def unpack_example():
    assert mod().unpack(LAYOUT, 51211) == {"enable": 1, "mode": 5, "count": 200}
    assert mod().unpack(LAYOUT, 0) == {"enable": 0, "mode": 0, "count": 0}


@test
def unpack_ignores_bits_in_no_field():
    # Bits 4 to 7 and the bits from 16 are in no field.
    assert mod().unpack(LAYOUT, 51211 | 0xF0 | (0xABC << 16)) == {"enable": 1, "mode": 5, "count": 200}


@test
def field_order_in_the_layout_does_not_matter():
    layout = [("hi", 7, 4), ("lo", 3, 0)]
    assert mod().pack(layout, {"lo": 0x3, "hi": 0xA}) == 0xA3
    assert mod().unpack(list(reversed(layout)), 0xA3) == {"hi": 0xA, "lo": 0x3}


@test
def words_larger_than_64_bits():
    layout = [("low", 7, 0), ("big", 99, 20)]
    value = (1 << 80) - 1
    word = mod().pack(layout, {"low": 0x5A, "big": value})
    assert word == 0x5A | (value << 20)
    assert mod().unpack(layout, word) == {"low": 0x5A, "big": value}


@test
def round_trip():
    layout = [("a", 2, 0), ("b", 3, 3), ("c", 11, 4), ("d", 31, 16)]
    for a in (0, 5, 7):
        for b in (0, 1):
            for c in (0, 1, 200, 255):
                for d in (0, 1, 40000, 65535):
                    values = {"a": a, "b": b, "c": c, "d": d}
                    assert mod().unpack(layout, mod().pack(layout, values)) == values


@test
def empty_layout():
    assert mod().pack([], {}) == 0
    assert mod().unpack([], 12345) == {}


@test
def wrong_layout_bit_numbers():
    for layout in ([("a", 0, 1)], [("a", 3, -1)], [("a", 3.5, 0)], [("a", "3", 0)], [("a", 3, None)]):
        rejects(lambda: mod().pack(layout, {"a": 0}))
        rejects(lambda: mod().unpack(layout, 0))


@test
def wrong_layout_names_and_overlap():
    same_name = [("a", 0, 0), ("a", 2, 1)]
    overlap = [("a", 4, 0), ("b", 7, 4)]
    rejects(lambda: mod().pack(same_name, {"a": 0}))
    rejects(lambda: mod().unpack(same_name, 0))
    rejects(lambda: mod().pack(overlap, {"a": 0, "b": 0}))
    rejects(lambda: mod().unpack(overlap, 0))


@test
def pack_missing_and_unknown_names():
    rejects(lambda: mod().pack(LAYOUT, {"enable": 1, "mode": 5}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": 1, "mode": 5, "count": 1, "other": 0}))


@test
def pack_values_that_do_not_fit():
    rejects(lambda: mod().pack(LAYOUT, {"enable": 2, "mode": 0, "count": 0}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": 0, "mode": 8, "count": 0}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": 0, "mode": 0, "count": 256}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": 0, "mode": -1, "count": 0}))


@test
def values_and_words_that_are_not_ints():
    rejects(lambda: mod().pack(LAYOUT, {"enable": True, "mode": 0, "count": 0}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": 1.0, "mode": 0, "count": 0}))
    rejects(lambda: mod().pack(LAYOUT, {"enable": "1", "mode": 0, "count": 0}))
    rejects(lambda: mod().unpack(LAYOUT, -1))
    rejects(lambda: mod().unpack(LAYOUT, "5"))
    rejects(lambda: mod().unpack(LAYOUT, 5.0))
    rejects(lambda: mod().unpack(LAYOUT, True))


run()
