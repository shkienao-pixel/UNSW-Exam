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


_EXP_VALUE = re.compile(
    rf"(?<![a-zA-Z0-9_])(?:exp|e\s*\^)\s*\(\s*"
    rf"(?P<factor>[+-]?\s*{_NUMBER})\s*(?P<pi>(?:\*\s*)?(?:π|pi)(?:²|\^2)?)?\s*\)"
    rf"\s*(?:=|≈)\s*(?P<right>-?{_NUMBER})(?![a-zA-Z0-9%/×^]|[.,][0-9])"
    rf"(?!\s*(?:[*×/+\-^]|\.{{3}}|…))",
    re.I,
)


def exponential_mismatch(text: str) -> str | None:
    """Check standalone numeric exponentials, never execute code or guess missing factors."""
    expr = text.translate(str.maketrans("−×·", "-**"))
    issues = []
    for m in _EXP_VALUE.finditer(expr):
        before = expr[: m.start()].rstrip()
        if before.endswith(("+", "-", "*", "/", "^", "(", "√", "π", "⋅")):
            continue
        # If the exponent is itself rounded in a chain, extra precision cannot be inferred.
        if re.search(r"≈\s*[^。，,;=\n]{0,42}=\s*$", before):
            continue
        power = float(re.sub(r"\s", "", m["factor"]))
        if m["pi"]:
            power *= math.pi ** (2 if m["pi"].endswith(("²", "^2")) else 1)
        digits = len(m["right"].partition(".")[2])
        if abs(power) > 30 or digits > 9:
            continue
        actual = math.exp(power)
        if not math.isclose(
            actual, float(m["right"]), rel_tol=1e-12, abs_tol=0.50001 * 10**-digits
        ):
            issues.append(
                f"Recalculate the exponential in both languages: {m[0]} is inaccurate. "
                f"The exponential is {actual:.12g}. Use full precision until the last step."
            )
    return " ".join(issues[:4]) or None


def inconsistent_sum(text: str) -> bool:
    """Flag a demonstrably false arithmetic identity, allowing final-digit rounding."""
    text = text.translate(str.maketrans("−×÷", "-*/"))
    for m in _EXPR.finditer(text):
        left, right = m["left"], m["right"]
        if not re.search(r"[+*/\-]", left[1:]):
            continue
        # No partial matches after operators, mathematical identifiers or commas.
        before = text[: m.start()].rstrip()
        if before.endswith(
            ("+", "-", "*", "/", "^", "%", "(", "π", "√", "·", "⋅", "±")
        ) or re.search(r"(?:\b(?:log|log10|ln|sin|cos|tan|sqrt|exp)|\d\s*[xX])$", before):
            continue
        if before.endswith(",") and len(before) > 1 and before[-2].isdigit():
            continue
        try:
            actual = _value(left)
        except (ValueError, IndexError, ZeroDivisionError):
            continue
        digits = len(right.rstrip("%").partition(".")[2])
        scaled = actual * (100 if right.endswith("%") else 1)
        # A trailing ellipsis denotes a prefix of the expansion, not a rounded
        # last digit. Check the exact prefix, including negative values.
        if "." in right and text[m.end() :].lstrip().startswith(("...", "…")):
            prefix = Fraction(right.rstrip("%"))
            if int(scaled * 10**digits) != prefix * 10**digits:
                return True
            continue
        expected = float(right.rstrip("%"))
        got = float(scaled)
        if not math.isclose(expected, got, rel_tol=1e-10, abs_tol=0.501 * 10**-digits):
            return True
    return False


# Explicit comparisons can change the result at a decision boundary. Do not require
# a word-for-word translation or a particular ordering of the calculation steps.
_DECIMAL = r"-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)"
_COMPARE = re.compile(rf"(<=|>=|!=|<|>)\s*({_DECIMAL})")
_STANDALONE = re.compile(rf"(?<![a-zA-Z0-9_.])({_DECIMAL})(%?)(?![a-zA-Z0-9_])")


def conflicting_numbers(english: str, chinese: str) -> bool:
    """Check comparable, explicit numerical statements. Leave paraphrases to the reviewer."""
    import unicodedata
    from collections import Counter

    def parse(text):
        normalized = unicodedata.normalize("NFKC", text).translate(
            str.maketrans({"−": "-", "≥": ">=", "≤": "<=", "≠": "!="})
        )
        for macro, sign in ((r"\geq", ">="), (r"\leq", "<="), (r"\ge", ">="), (r"\le", "<=")):
            normalized = normalized.replace(macro, sign)
        inequalities = Counter(
            (sign, Fraction(value)) for sign, value in _COMPARE.findall(normalized)
        )
        values = Counter(
            Fraction(value) / (100 if pct else 1) for value, pct in _STANDALONE.findall(normalized)
        )
        return inequalities, values

    a, x = parse(english)
    b, y = parse(chinese)
    if a and b and a.total() == b.total() and a != b:
        return True
    # 'one' versus '1', approximations or an extra worked step can change the count.
    return bool(x and y and x.total() == y.total() and x != y)
