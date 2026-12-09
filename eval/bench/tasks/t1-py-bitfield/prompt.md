Write the module `bitfield.py`. It packs named fields into one register word and unpacks them.

A layout is a list of fields. A field is a tuple `(name, msb, lsb)`: the field uses the bits from `lsb` to `msb` of the word. Bit 0 is the least significant bit. Example:

    layout = [("enable", 0, 0), ("mode", 3, 1), ("count", 15, 8)]

`pack(layout, values)` gives the word (an int) for a dict of field values.

- Example: `pack(layout, {"enable": 1, "mode": 5, "count": 200})` is `1 + (5 << 1) + (200 << 8)`, which is 51211.
- Every field of the layout must be in `values`, and `values` must have no other name.
- A value must be an int from 0 to the largest number that fits in the field.

`unpack(layout, word)` gives the dict of the field values of a word.

- Example: `unpack(layout, 51211)` is `{"enable": 1, "mode": 5, "count": 200}`.
- Bits of the word that are in no field are ignored.
- The word must be an int of 0 or more. It can be larger than 64 bits.

Both functions check the layout first:

- `msb` and `lsb` are ints with `0 <= lsb <= msb`.
- No two fields have the same name. No two fields use the same bit.
- The layout can be empty: `pack` gives 0 and `unpack` gives `{}`.

Every error is a `ValueError`: a wrong layout, a missing name, an unknown name, a value that does not fit, a negative value, a value or a word that is not an int. `True` and `False` are not ints here.

The file `bitfield.py` has the two function names. The file `test_bitfield.py` has a few tests. Run them with `python3 -m unittest -v` (use `python` when the computer has no `python3` command). They do not cover every rule.
