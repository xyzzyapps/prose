"""Tab completion helpers matching the JS runtime."""

import re

BUILTIN_COMMANDS = [
    ".help",
    ".exit",
    ".quit",
    ".q",
    ".run",
    ".load",
    ".vars",
    ".v",
    ".verbs",
    ".reset",
    ".clear",
    ".cls",
    ".color",
    ".echo",
    ".pwd",
]

PROSE_KEYWORDS = [
    "print", "if", "otherwise", "while", "to", "return", "label", "jump",
    "execute", "a", "an", "named", "exists", "number", "text", "list",
    "dictionary", "user", "account", "increase", "lower", "set", "keep",
    "call", "with", "whenever", "using", "include", "break", "continue",
    "true", "false", "not", "read", "write", "delete", "make", "copy",
    "rename", "touch", "append", "try", "catch", "finally", "run", "given",
    "await", "start", "wait", "together", "schedule", "every", "listen",
    "worker", "on", "main", "thread", "uppercase", "lowercase", "length",
    "split", "join", "replace",
]


def completer(line):
    """Return (hits, line), matching the JS completer signature."""
    m = re.match(r"^[ \t]*", line)
    lead_ws = m.group(0) if m else ""
    trimmed = line[len(lead_ws) :]
    if not trimmed:
        return [], line
    hits = []
    if trimmed.startswith("."):
        for cmd in BUILTIN_COMMANDS:
            if cmd.startswith(trimmed):
                hits.append(lead_ws + cmd)
    else:
        words = re.split(r"\s+", trimmed)
        last_word = words[-1] if words else ""
        before_last = trimmed[: len(trimmed) - len(last_word)]
        for kw in PROSE_KEYWORDS:
            if kw.startswith(last_word):
                hits.append(lead_ws + before_last + kw)
    return (hits if hits else []), line
