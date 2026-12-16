"""Token definitions for the Prose lexer."""

from dataclasses import dataclass


class TokenType:
    NEWLINE = "NEWLINE"
    INDENT = "INDENT"
    DEDENT = "DEDENT"
    EOF = "EOF"
    PERIOD = "PERIOD"
    COMMA = "COMMA"
    LPAREN = "LPAREN"
    RPAREN = "RPAREN"
    LBRACE = "LBRACE"
    RBRACE = "RBRACE"
    POSSESSIVE = "POSSESSIVE"
    DOT = "DOT"
    BULLET = "BULLET"
    OPERATOR = "OPERATOR"
    LBRACKET = "LBRACKET"
    RBRACKET = "RBRACKET"
    NUMBER = "NUMBER"
    TEXT = "TEXT"
    COMMAND = "COMMAND"
    HEREDOC = "HEREDOC"
    BRACEBLOCK = "BRACEBLOCK"
    INTERPOLATED = "INTERPOLATED"
    WORD = "WORD"


ARTICLES = {"a", "an", "the"}


def is_small_variable_name(name):
    if not name:
        return False
    c = name[0]
    if c == "_":
        return True
    return c == c.lower() and c != c.upper()


def small_variable_hint(name):
    if not name:
        return name
    return name[0].lower() + name[1:]


@dataclass
class Token:
    type: str
    value: str
    line: int
    column: int

    def __str__(self):
        return f'Token({self.type}, "{self.value}", {self.line}:{self.column})'
