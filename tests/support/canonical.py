"""An independent implementation of the v1 canonical form, using only Python's standard library.

It parses the JSON file named on the command line, writes it again from the written rules, and prints
the SHA-256 of the result. It shares no code with src/.
"""
import hashlib
import json
import sys


def number(value):
    """Number formatting as in ECMAScript's Number::toString."""
    value = float(value)
    if value == 0:
        return "0"
    sign, value = ("-", -value) if value < 0 else ("", value)
    mantissa, _, exponent = f"{value!r}".partition("e")
    whole, _, fraction = mantissa.partition(".")
    fraction = "" if fraction == "0" else fraction
    point = len(whole) + int(exponent or 0)
    digits = whole + fraction
    stripped = digits.lstrip("0")
    point -= len(digits) - len(stripped)
    digits = stripped.rstrip("0")
    count = len(digits)
    if count <= point <= 21:
        return sign + digits + "0" * (point - count)
    if 0 < point <= 21:
        return sign + digits[:point] + "." + digits[point:]
    if -6 < point <= 0:
        return sign + "0." + "0" * -point + digits
    power = point - 1
    tail = "." + digits[1:] if count > 1 else ""
    return f"{sign}{digits[0]}{tail}e{'+' if power > 0 else '-'}{abs(power)}"


def string(value):
    return json.dumps(value, ensure_ascii=False)


def write(value, indent=""):
    inner = indent + "  "
    if value is None or isinstance(value, bool):
        return json.dumps(value)
    if isinstance(value, str):
        return string(value)
    if isinstance(value, (int, float)):
        return number(value)
    if not value:
        return "[]" if isinstance(value, list) else "{}"
    if isinstance(value, list):
        opening, closing, items = "[", "]", [write(item, inner) for item in value]
    else:
        keys = sorted(value, key=lambda key: key.encode("utf-16-be"))
        opening, closing, items = "{", "}", [f"{string(key)}: {write(value[key], inner)}" for key in keys]
    return opening + "\n" + ",\n".join(inner + item for item in items) + "\n" + indent + closing


with open(sys.argv[1], "rb") as source:
    data = json.loads(source.read().decode("utf-8"))
print(hashlib.sha256((write(data) + "\n").encode("utf-8")).hexdigest())
