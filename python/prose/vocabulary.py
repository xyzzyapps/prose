"""Shared grammar vocabulary for the lexer, parser, and interpreter."""

ROLE_FILLERS = {"using", "with", "into", "from", "by", "as", "to", "at", "on"}
ANAPHOR_WORDS = {"it", "there", "here", "those", "others"}
NOISE = set()

OPERATOR_WORDS = {
    "is",
    "to",
    "by",
    "of",
    "then",
    "where",
    "and",
    "or",
    "followed",
    "plus",
    "minus",
    "times",
    "divided",
    "modulo",
}

PHRASE_STOP = {
    *OPERATOR_WORDS,
    *ROLE_FILLERS,
    "named",
    "exists",
    "maps",
    "contains",
    "print",
    "if",
    "while",
    "for",
    "call",
    "set",
    "keep",
    "end",
    "the",
    "a",
    "an",
    "given",
    "await",
    "start",
    "schedule",
    "listen",
    "wait",
    "together",
    "worker",
    "finally",
}

BUILTIN_TYPES = {"number", "text", "list", "dictionary", "account", "system"}


def is_type_name(name):
    if not name:
        return False
    if name in BUILTIN_TYPES:
        return True
    return len(name) >= 2 and name[0].islower() and name[0] != name[0].upper()


BODY_STARTERS = {
    "print",
    "if",
    "otherwise",
    "while",
    "for",
    "to",
    "return",
    "set",
    "increase",
    "lower",
    "decrease",
    "label",
    "jump",
    "try",
    "catch",
    "keep",
    "call",
    "using",
    "include",
    "whenever",
    "after",
    "every",
    "read",
    "write",
    "delete",
    "make",
    "change",
    "copy",
    "rename",
    "touch",
    "append",
    "run",
    "execute",
    "break",
    "continue",
    "find",
    "inside",
    "with",
    "end",
    "wait",
    "together",
    "worker",
    "finally",
}

BUILTIN_COMPARATOR_SIGNATURES = {
    "is-greater-than": {"arity": 2, "compare": "greater_than"},
    "is-less-than": {"arity": 2, "compare": "less_than"},
    "is-greater-than-or-equal-to": {"arity": 2, "compare": "greater_equal"},
    "is-less-than-or-equal-to": {"arity": 2, "compare": "less_equal"},
    "is-equal-to": {"arity": 2, "compare": "equal_to"},
    "is-not-equal-to": {"arity": 2, "compare": "not_equal_to"},
    "is-divisible-by": {"arity": 2, "compare": "divisible_by"},
}
