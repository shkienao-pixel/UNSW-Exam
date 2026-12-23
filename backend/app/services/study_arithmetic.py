"""Check plain numerical equalities in explanations. Never evaluate model code."""

from __future__ import annotations

import math
import re
from fractions import Fraction

# Deliberately skip algebra, scientific notation, formatted thousands and units.
# Those require the independent examiner, not a substring interpreted as a sum.
_NUMBER = r"(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)"
_CHARS = r"0-9.()+*/ \t\-"
_EXPR = re.compile(
    rf"(?<![\w.$,*/^%+\-])(?P<left>[0-9.(\-][{_CHARS}]{{1,95}})"
    rf"(?:=|≈)[ \t]*(?P<right>-?{_NUMBER}%?)(?![\w^/×*%]|[.,][0-9])"
    rf"(?![ \t]*[*/+\-^])"
)
_TOKEN = re.compile(rf"{_NUMBER}|[()+*/\-]")


def _value(text: str) -> Fraction:
    tokens = _TOKEN.findall(text)
    if not tokens or len(tokens) > 45 or "".join(tokens) != "".join(text.split()):
        raise ValueError
    offset = 0

    def parse(level: int = 0) -> Fraction:
        nonlocal offset
        token = tokens[offset]
        offset += 1
        if token == "(":
            total = parse()
            if tokens[offset] != ")":
                raise ValueError
            offset += 1
        elif token in ("+", "-"):
            total = (1 if token == "+" else -1) * parse(3)
        else:
            total = Fraction(token)
        precedence = {"+": 1, "-": 1, "*": 2, "/": 2}
        while offset < len(tokens) and precedence.get(tokens[offset], 0) > level:
            op = tokens[offset]
            offset += 1
            rhs = parse(precedence[op])
            if op == "+":
                total += rhs
            elif op == "-":
                total -= rhs
            elif op == "*":
                total *= rhs
            else:
                total /= rhs
        return total

    value = parse()
    if offset != len(tokens):
        raise ValueError
    return value


def inconsistent_sum(text: str) -> bool:
    """Flag a demonstrably false arithmetic identity, allowing final-digit rounding."""
    text = text.translate(str.maketrans("−×÷", "-*/"))
    for m in _EXPR.finditer(text):
        left, right = m["left"], m["right"]
        if not re.search(r"[+*/\-]", left[1:]):
            continue
        # No partial matches after operators, mathematical identifiers or commas.
        before = text[: m.start()].rstrip()
        if before.endswith(("+", "-", "*", "/", "^", "%", "(", "π", "√", "log", "ln")):
            continue
        if before.endswith(",") and len(before) > 1 and before[-2].isdigit():
            continue
        try:
            actual = _value(left)
        except (ValueError, IndexError, ZeroDivisionError):
            continue
        digits = len(right.rstrip("%").partition(".")[2])
        expected = float(right.rstrip("%"))
        got = float(actual) * (100 if right.endswith("%") else 1)
        if not math.isclose(expected, got, rel_tol=1e-10, abs_tol=0.501 * 10**-digits):
            return True
    return False
