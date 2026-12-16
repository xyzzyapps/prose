"""Indentation-aware tokenizer for Prose."""

import json

from .errors import SyntaxError
from .markdown import (
    fence_open,
    inline_markdown_ranges,
    is_blockquote_line,
    is_fence_close,
    is_table_row,
    is_table_start,
)
from .token import Token, TokenType, is_small_variable_name, small_variable_hint


class Lexer:
    def __init__(self, source, filename="<input>"):
        self.source = str(source).lstrip("\ufeff\u200b")
        self.filename = filename
        self.tokens = []
        self.pos = 0
        self.line = 1
        self.column = 1
        self.indent_stack = [0]
        self.start_of_line = True
        self.pending_newline = False
        self._md_ranges = []
        self._md_idx = 0

    def tokenize(self):
        while self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            self._advance_line()
        while self.pos < len(self.source):
            self._tokenize_line()
        while len(self.indent_stack) > 1:
            self.indent_stack.pop()
            self._emit(TokenType.DEDENT, "")
        self._emit(TokenType.EOF, "")
        return self.tokens

    def _tokenize_line(self):
        if self.start_of_line and self._skip_markdown_block_line():
            return
        if self.start_of_line:
            p = self.pos
            while p < len(self.source) and self.source[p] in " \t":
                p += 1
            if p >= len(self.source) or self._is_newline(self.source[p]):
                if self.pending_newline:
                    self._emit(TokenType.NEWLINE, "\n")
                    self.pending_newline = False
                self.pos = p
                self._advance_line()
                return
        if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            if self.pending_newline:
                self._emit(TokenType.NEWLINE, "\n")
                self.pending_newline = False
            self._advance_line()
            return
        if self.start_of_line:
            indent = self._read_indent()
            self.start_of_line = False
            if indent > self.indent_stack[-1]:
                self.indent_stack.append(indent)
                self._emit(TokenType.INDENT, "")
            elif indent < self.indent_stack[-1]:
                while indent < self.indent_stack[-1]:
                    self.indent_stack.pop()
                    self._emit(TokenType.DEDENT, "")
                if indent != self.indent_stack[-1]:
                    raise SyntaxError(
                        f"Inconsistent indentation (expected {self.indent_stack[-1]}, got {indent})",
                        self.line,
                        self.column,
                    )
        md_start = self.pos
        md_end = self._line_end_at(self.pos)
        self._md_ranges = inline_markdown_ranges(self.source[md_start:md_end])
        self._md_idx = 0
        at_line_content_start = True
        while self.pos < len(self.source) and not self._is_newline(self.source[self.pos]):
            while self._md_idx < len(self._md_ranges):
                r = self._md_ranges[self._md_idx]
                start = md_start + r["start"]
                if self.pos < start:
                    break
                if self.pos == start:
                    end = md_start + r["end"]
                    while self.pos < end:
                        self._advance()
                    self._md_idx += 1
                    continue
                self._md_idx += 1
            if self.pos >= len(self.source) or self._is_newline(self.source[self.pos]):
                break
            if self.source[self.pos] in " \t":
                self._advance()
                continue
            if at_line_content_start and self.source[self.pos] in "-*+":
                nxt = self.source[self.pos + 1] if self.pos + 1 < len(self.source) else ""
                if nxt in " \t" and nxt != "":
                    self._advance()
                    self._emit(TokenType.BULLET, "-")
                    at_line_content_start = False
                    continue
            at_line_content_start = False
            ch = self.source[self.pos]
            if ch == "#":
                self._skip_comment()
                break
            if ch == "{":
                self._read_brace_block()
                continue
            if ch == "'" and self.source[self.pos + 1 : self.pos + 2] == "s":
                self._advance()
                self._advance()
                self._emit(TokenType.POSSESSIVE, "'s")
                continue
            if ch == '"':
                self._read_string()
                continue
            if ch == "`":
                self._read_command()
                continue
            if ch == "(":
                self._advance()
                self._emit(TokenType.LPAREN, "(")
                continue
            if ch == ")":
                self._advance()
                self._emit(TokenType.RPAREN, ")")
                continue
            if ch == ":":
                raise SyntaxError('Do not use ":"', self.line, self.column)
            if ch == ",":
                self._advance()
                self._emit(TokenType.COMMA, ",")
                continue
            if ch == ".":
                nxt = self.source[self.pos + 1] if self.pos + 1 < len(self.source) else ""
                if nxt and self._is_word_start(nxt):
                    self._advance()
                    self._emit(TokenType.DOT, ".")
                    continue
                self._advance()
                self._emit(TokenType.PERIOD, ".")
                self.pending_newline = True
                continue
            if ch == "<" and self.source[self.pos + 1 : self.pos + 2] == "<":
                self._read_chevron_heredoc()
                continue
            two = self.source[self.pos : self.pos + 2]
            if two in (">=", "<=", "==", "!="):
                self._advance()
                self._advance()
                self._emit(TokenType.OPERATOR, two)
                continue
            if ch == "[":
                self._advance()
                self._emit(TokenType.LBRACKET, "[")
                continue
            if ch == "]":
                self._advance()
                self._emit(TokenType.RBRACKET, "]")
                continue
            if ch in "+-*/%><=!|":
                self._advance()
                self._emit(TokenType.OPERATOR, ch)
                continue
            if self._is_digit(ch):
                self._read_number()
                continue
            if self._is_word_start(ch):
                saved_pos, saved_line, saved_col = self.pos, self.line, self.column
                word = self._read_raw_word()
                if word == "exists":
                    self._advance_whitespace()
                    if self._source_match("as follows until"):
                        self._emit(TokenType.WORD, word, saved_line, saved_col)
                        self._advance_whitespace()
                        term_line, term_col = self.line, self.column
                        terminator = ""
                        while self.pos < len(self.source) and self._is_word_char(self.source[self.pos]):
                            terminator += self.source[self.pos]
                            self._advance()
                        self._skip_to_end_of_line()
                        if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
                            self._advance_line()
                        value = ""
                        while self.pos < len(self.source):
                            first_word = ""
                            wp = self.pos
                            while wp < len(self.source) and self._is_word_char(self.source[wp]):
                                first_word += self.source[wp]
                                wp += 1
                            if first_word == terminator:
                                after = wp
                                if (
                                    after >= len(self.source)
                                    or self._is_newline(self.source[after])
                                    or self.source[after] in " \t"
                                ):
                                    self.pos = after
                                    self._skip_to_end_of_line()
                                    if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
                                        self._advance_line()
                                    break
                            line_content = ""
                            while self.pos < len(self.source) and not self._is_newline(self.source[self.pos]):
                                line_content += self.source[self.pos]
                                self._advance()
                            if value:
                                value += "\n"
                            value += line_content
                            if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
                                self._advance_line()
                            elif self.pos >= len(self.source):
                                break
                        self._emit(TokenType.HEREDOC, value, term_line, term_col)
                        self.pending_newline = True
                        continue
                    self.pos, self.line, self.column = saved_pos, saved_line, saved_col
                    self.pos += len(word)
                    self.column += len(word)
                    self._emit(TokenType.WORD, word, saved_line, saved_col)
                    continue
                self._emit(TokenType.WORD, word, saved_line, saved_col)
                continue
            raise SyntaxError(f"Unexpected character '{self.source[self.pos]}'", self.line, self.column)
        if self.pos >= len(self.source) or self._is_newline(self.source[self.pos]):
            self._emit(TokenType.NEWLINE, "\n")
            self.pending_newline = False
            if self.pos < len(self.source):
                self._advance_line()
                self.start_of_line = True

    def _line_end_at(self, pos):
        p = pos
        while p < len(self.source) and not self._is_newline(self.source[p]):
            p += 1
        return p

    def _next_line_start(self, line_end):
        p = line_end
        if p < len(self.source):
            if self.source[p] == "\r":
                p += 1
                if p < len(self.source) and self.source[p] == "\n":
                    p += 1
            elif self.source[p] == "\n":
                p += 1
        return p

    def _consume_raw_line(self):
        self._skip_to_end_of_line()
        if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            self._advance_line()

    def _finish_skipped_lines(self):
        if self.pending_newline:
            self._emit(TokenType.NEWLINE, "\n")
            self.pending_newline = False
        self.start_of_line = True

    def _skip_markdown_block_line(self):
        if self.pos >= len(self.source):
            return False
        line_end = self._line_end_at(self.pos)
        trimmed = self.source[self.pos:line_end].strip()
        if is_blockquote_line(trimmed) or trimmed.startswith("#"):
            self._consume_raw_line()
            self._finish_skipped_lines()
            return True
        fence = fence_open(trimmed)
        if fence:
            self._consume_raw_line()
            while self.pos < len(self.source):
                end = self._line_end_at(self.pos)
                text = self.source[self.pos:end].strip()
                self._consume_raw_line()
                if is_fence_close(text, fence["char"], fence["len"]):
                    break
            self._finish_skipped_lines()
            return True
        next_start = self._next_line_start(line_end)
        if next_start < len(self.source):
            next_end = self._line_end_at(next_start)
            header_line = self.source[self.pos:line_end]
            delimiter_line = self.source[next_start:next_end]
            if is_table_start(header_line, delimiter_line):
                self._consume_raw_line()
                self._consume_raw_line()
                while self.pos < len(self.source):
                    end = self._line_end_at(self.pos)
                    if not is_table_row(self.source[self.pos:end].strip()):
                        break
                    self._consume_raw_line()
                self._finish_skipped_lines()
                return True
        return False

    def _read_indent(self):
        spaces = 0
        start_pos = self.pos
        while self.pos < len(self.source) and self.source[self.pos] in " \t":
            spaces += 4 if self.source[self.pos] == "\t" else 1
            self._advance()
        if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            self.pos = start_pos
            return 0
        return spaces

    def _read_command(self):
        start_line, start_col = self.line, self.column
        self._advance()
        value = ""
        while self.pos < len(self.source):
            ch = self.source[self.pos]
            if ch == "`":
                self._advance()
                self._emit(TokenType.COMMAND, value, start_line, start_col)
                return
            if self._is_newline(ch):
                raise SyntaxError("Unterminated command (`)", start_line, start_col)
            if ch == "\\" and self.pos + 1 < len(self.source):
                self._advance()
                escaped = self.source[self.pos]
                value += escaped if escaped in ("`", "\\") else "\\" + escaped
                self._advance()
                continue
            value += ch
            self._advance()
        raise SyntaxError("Unterminated command (`)", start_line, start_col)

    def _read_string(self):
        start_line, start_col = self.line, self.column
        self._advance()
        has_interp = False
        value = ""
        segments = []
        while self.pos < len(self.source):
            ch = self.source[self.pos]
            if ch == '"':
                self._advance()
                if has_interp:
                    if value:
                        segments.append({"t": "text", "v": value})
                    self._emit(
                        TokenType.INTERPOLATED,
                        json.dumps(segments, separators=(",", ":")),
                        start_line,
                        start_col,
                    )
                else:
                    self._emit(TokenType.TEXT, value, start_line, start_col)
                return
            if ch == "$" and self.source[self.pos + 1 : self.pos + 2] == "{":
                has_interp = True
                if value:
                    segments.append({"t": "text", "v": value})
                    value = ""
                self._advance()
                self._advance()
                var_name = ""
                while self.pos < len(self.source) and self.source[self.pos] != "}":
                    if self._is_newline(self.source[self.pos]):
                        raise SyntaxError("Unterminated interpolation", start_line, start_col)
                    var_name += self.source[self.pos]
                    self._advance()
                if self.pos < len(self.source):
                    self._advance()
                trimmed = var_name.strip()
                if trimmed and " " not in trimmed and not is_small_variable_name(trimmed):
                    raise SyntaxError(
                        f'Variable names start with a lowercase letter (use "${{{small_variable_hint(trimmed)}}}")',
                        start_line,
                        start_col,
                    )
                segments.append({"t": "var", "n": trimmed})
                continue
            if ch == "\\" and self.pos + 1 < len(self.source):
                self._advance()
                escaped = self.source[self.pos]
                value += {
                    "n": "\n",
                    "t": "\t",
                    "r": "\r",
                    '"': '"',
                    "\\": "\\",
                    "$": "$",
                }.get(escaped, escaped)
                self._advance()
            elif self._is_newline(ch):
                raise SyntaxError("Unterminated string literal", start_line, start_col)
            else:
                value += ch
                self._advance()
        raise SyntaxError("Unterminated string literal", start_line, start_col)

    def _read_chevron_heredoc(self):
        start_line, start_col = self.line, self.column
        self._advance()
        self._advance()
        self._advance_whitespace()
        terminator = ""
        while self.pos < len(self.source) and self._is_word_char(self.source[self.pos]):
            terminator += self.source[self.pos]
            self._advance()
        if not terminator:
            raise SyntaxError("Expected terminator after <<", start_line, start_col)
        self._skip_to_end_of_line()
        if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            self._advance_line()
        value = ""
        while self.pos < len(self.source):
            first_word = ""
            wp = self.pos
            while wp < len(self.source) and self._is_word_char(self.source[wp]):
                first_word += self.source[wp]
                wp += 1
            if first_word == terminator:
                self.pos = wp
                self._skip_to_end_of_line()
                if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
                    self._advance_line()
                break
            line_content = ""
            while self.pos < len(self.source) and not self._is_newline(self.source[self.pos]):
                line_content += self.source[self.pos]
                self._advance()
            if value:
                value += "\n"
            value += line_content
            if self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
                self._advance_line()
            else:
                break
        self._emit(TokenType.HEREDOC, value, start_line, start_col)
        self._emit(TokenType.NEWLINE, "\n")

    def _read_number(self):
        start_col = self.column
        value = ""
        while self.pos < len(self.source) and self._is_digit(self.source[self.pos]):
            value += self.source[self.pos]
            self._advance()
        if self.pos < len(self.source) and self.source[self.pos] == ".":
            if self.pos + 1 < len(self.source) and self._is_digit(self.source[self.pos + 1]):
                value += "."
                self._advance()
                while self.pos < len(self.source) and self._is_digit(self.source[self.pos]):
                    value += self.source[self.pos]
                    self._advance()
        if self.pos < len(self.source) and self.source[self.pos] in "eE":
            exp = self.source[self.pos]
            after_e = self.source[self.pos + 1] if self.pos + 1 < len(self.source) else ""
            digits_start = self.pos + 1 + (1 if after_e in "+-" else 0)
            if digits_start < len(self.source) and self._is_digit(self.source[digits_start]):
                self._advance()
                if self.source[self.pos] in "+-":
                    exp += self.source[self.pos]
                    self._advance()
                while self.pos < len(self.source) and self._is_digit(self.source[self.pos]):
                    exp += self.source[self.pos]
                    self._advance()
                value += exp
        self._emit(TokenType.NUMBER, value, self.line, start_col)

    def _skip_comment(self):
        while self.pos < len(self.source) and not self._is_newline(self.source[self.pos]):
            self._advance()

    def _skip_to_end_of_line(self):
        while self.pos < len(self.source) and not self._is_newline(self.source[self.pos]):
            self._advance()

    def _read_brace_block(self):
        start_line, start_col = self.line, self.column
        self._advance()
        depth = 1
        value = ""
        while self.pos < len(self.source) and depth > 0:
            ch = self.source[self.pos]
            if ch == "{":
                depth += 1
                value += ch
                self._advance()
            elif ch == "}":
                depth -= 1
                if depth > 0:
                    value += ch
                self._advance()
            elif ch == "\\" and self.pos + 1 < len(self.source):
                nxt = self.source[self.pos + 1]
                if nxt in "{}":
                    value += nxt
                    self._advance()
                    self._advance()
                else:
                    value += ch
                    self._advance()
            else:
                value += ch
                self._advance()
        if depth > 0:
            raise SyntaxError("Unterminated brace block (missing closing })", start_line, start_col)
        self._emit(TokenType.BRACEBLOCK, value, start_line, start_col)

    def _emit(self, type_, value, line=None, column=None):
        self.tokens.append(
            Token(type_, value, self.line if line is None else line, self.column if column is None else column)
        )

    def _advance(self):
        if self.pos < len(self.source):
            if self.source[self.pos] == "\n":
                self.line += 1
                self.column = 1
            else:
                self.column += 1
            self.pos += 1

    def _advance_line(self):
        while self.pos < len(self.source) and self._is_newline(self.source[self.pos]):
            if self.source[self.pos] == "\r":
                self.pos += 1
                if self.pos < len(self.source) and self.source[self.pos] == "\n":
                    self.pos += 1
                self.line += 1
                self.column = 1
            elif self.source[self.pos] == "\n":
                self.pos += 1
                self.line += 1
                self.column = 1

    def _advance_whitespace(self):
        while self.pos < len(self.source) and self.source[self.pos] in " \t":
            self._advance()

    def _read_raw_word(self):
        value = ""
        while self.pos < len(self.source) and self._is_word_char(self.source[self.pos]):
            value += self.source[self.pos]
            self._advance()
        return value

    def _source_match(self, s):
        for i, ch in enumerate(s):
            if self.pos + i >= len(self.source) or self.source[self.pos + i] != ch:
                return False
        for _ in s:
            self._advance()
        return True

    def _is_digit(self, ch):
        return "0" <= ch <= "9"

    def _is_alpha(self, ch):
        return ("a" <= ch <= "z") or ("A" <= ch <= "Z") or ch == "_"

    def _is_word_start(self, ch):
        return self._is_alpha(ch)

    def _is_word_char(self, ch):
        return self._is_alpha(ch) or self._is_digit(ch) or ch in "_-"

    def _is_newline(self, ch):
        return ch in "\n\r"
