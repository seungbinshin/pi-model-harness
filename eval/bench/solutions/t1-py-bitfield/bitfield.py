def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _check_layout(layout):
    names = set()
    used = 0
    for field in layout:
        name, msb, lsb = field
        if not _is_int(msb) or not _is_int(lsb) or lsb < 0 or msb < lsb:
            raise ValueError("wrong bit numbers of the field %r" % (name,))
        if name in names:
            raise ValueError("the name %r is used two times" % (name,))
        names.add(name)
        mask = ((1 << (msb - lsb + 1)) - 1) << lsb
        if used & mask:
            raise ValueError("the field %r uses a bit of another field" % (name,))
        used |= mask


def pack(layout, values):
    _check_layout(layout)
    names = {name for name, _, _ in layout}
    if set(values) != names:
        raise ValueError("the values must have the names of the layout")
    word = 0
    for name, msb, lsb in layout:
        value = values[name]
        if not _is_int(value) or value < 0 or value >> (msb - lsb + 1):
            raise ValueError("the value of %r does not fit" % (name,))
        word |= value << lsb
    return word


def unpack(layout, word):
    _check_layout(layout)
    if not _is_int(word) or word < 0:
        raise ValueError("the word must be an int of 0 or more")
    return {name: (word >> lsb) & ((1 << (msb - lsb + 1)) - 1) for name, msb, lsb in layout}
