"""Recursive-descent parser for Prose."""

from . import ast_nodes as AST
from .ast_nodes import (
    ASTNode,
    AwaitExpr,
    BinaryOpExpr,
    CallExpr,
    ClosureExpr,
    CorefExpr,
    DictLiteralExpr,
    ExpressionStmt,
    FilterExpr,
    IfStmt,
    InfixVerbExpr,
    LiteralExpr,
    LogicalExpr,
    OfPropertyExpr,
    Program,
    PropertyAccessExpr,
    SequenceStmt,
    StartExpr,
    ThenExpr,
    UnaryExpr,
    VariableExpr,
)
from .errors import SyntaxError
from .token import TokenType, is_small_variable_name, small_variable_hint
from .vocabulary import (
    ANAPHOR_WORDS,
    BODY_STARTERS,
    BUILTIN_COMPARATOR_SIGNATURES,
    NOISE,
    PHRASE_STOP,
    ROLE_FILLERS,
    is_type_name,
)

RESERVED_VERB_NAMES = {
    *BODY_STARTERS,
    *NOISE,
    *ROLE_FILLERS,
    "is",
    "and",
    "or",
    "not",
    "true",
    "false",
    "then",
    "where",
    "given",
    "await",
    "start",
    "schedule",
    "listen",
    "finally",
}

VERB_CALL_STOP_WORDS = {
    *NOISE,
    *ROLE_FILLERS,
    "the",
    "named",
    "exists",
    "maps",
    "followed",
    "and",
    "or",
    "not",
    "true",
    "false",
    "then",
    "where",
    "whose",
    "of",
    "is",
    "in",
    "every",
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


def is_verb_word(value):
    return is_small_variable_name(value) and value not in VERB_CALL_STOP_WORDS


def verb_phrase_words(name):
    return [w for w in str(name).split("-") if w]


def collect_verb_signatures(tokens):
    """Collect overload signatures for each verb name before parsing.

    Definitions with the same slot-type signature replace the earlier entry;
    definitions with different types or arities extend the overload list.
    """
    signatures = {}
    boundary = {
        TokenType.NEWLINE,
        TokenType.INDENT,
        TokenType.DEDENT,
        TokenType.PERIOD,
        TokenType.EOF,
    }
    for i, tok in enumerate(tokens):
        if tok.type != TokenType.WORD or tok.value != "to":
            continue
        prev = tokens[i - 1] if i > 0 else None
        if prev and prev.type not in boundary:
            continue
        name_tok = tokens[i + 1] if i + 1 < len(tokens) else None
        if not name_tok or name_tok.type != TokenType.WORD or not is_verb_word(name_tok.value):
            continue
        slots = []
        j = i + 2
        ok = True
        while j < len(tokens):
            tk = tokens[j]
            if tk.type in boundary:
                break
            if tk.type != TokenType.WORD:
                ok = False
                break
            if tk.value in ("a", "an", "the"):
                j += 1
                continue
            if tk.value in ROLE_FILLERS:
                role = tk.value
                j += 1
                while j < len(tokens) and tokens[j].type == TokenType.WORD and tokens[j].value in ("a", "an", "the"):
                    j += 1
                type_tok = tokens[j] if j < len(tokens) else None
                if not type_tok or type_tok.type != TokenType.WORD:
                    ok = False
                    break
                slots.append({"role": role, "type": type_tok.value})
                j += 1
                continue
            if tk.value in BODY_STARTERS:
                break
            slots.append({"role": None, "type": tk.value})
            j += 1
        if ok:
            entries = signatures.setdefault(name_tok.value, [])
            key = "\0".join(slot["type"] for slot in slots)
            entry = {"name": name_tok.value, "slots": slots}
            for idx, existing in enumerate(entries):
                if "\0".join(slot["type"] for slot in existing["slots"]) == key:
                    entries[idx] = entry
                    break
            else:
                entries.append(entry)
    return signatures


def collect_verb_phrases(signatures):
    by_name = {}
    for name, meta in BUILTIN_COMPARATOR_SIGNATURES.items():
        by_name[name] = {
            "name": name,
            "words": verb_phrase_words(name),
            "arity": meta["arity"],
            "arities": [meta["arity"]],
            "builtin": True,
        }
    for name, sigs in signatures.items():
        if "-" not in name:
            continue
        arities = sorted({len(sig["slots"]) if sig.get("slots") is not None else 0 for sig in sigs})
        by_name[name] = {
            "name": name,
            "words": verb_phrase_words(name),
            "arity": 2 if 2 in arities else arities[0],
            "arities": arities,
            "builtin": False,
        }
    phrases = [p for p in by_name.values() if len(p["words"]) > 1]
    phrases.sort(key=lambda p: (-len(p["words"]), -len(p["name"])))
    return phrases


def match_verb_phrase(parser, phrases):
    for phrase in phrases or []:
        matches = True
        for i, word in enumerate(phrase["words"]):
            idx = parser.pos + i
            tok = parser.tokens[idx] if idx < len(parser.tokens) else None
            if not tok or tok.type != TokenType.WORD or tok.value != word:
                matches = False
                break
        if matches:
            return phrase
    return None


class Parser:
    def __init__(self, tokens, options=None):
        options = options or {}
        self.tokens = tokens
        self.pos = 0
        self.recover = options.get("recover") is True
        self.verb_signatures = collect_verb_signatures(tokens)
        self.verb_phrases = collect_verb_phrases(self.verb_signatures)
        self.command_phrases = [p for p in self.verb_phrases if not p["builtin"]]
        self.infix_phrases = [
            p
            for p in self.verb_phrases
            if p["name"].startswith("is-")
            and (2 in p.get("arities", []) or p.get("arity") == 2)
        ]

    def _get_verb_signatures(self, name):
        return self.verb_signatures.get(name)

    def _get_verb_signature(self, name):
        sigs = self.verb_signatures.get(name)
        return sigs[-1] if sigs else None

    # -- token stream primitives ------------------------------------------------
    def _current(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else self.tokens[-1]

    def _peek(self, offset=0):
        idx = self.pos + offset
        return self.tokens[idx] if idx < len(self.tokens) else None

    def _advance(self):
        tok = self._current()
        if self.pos < len(self.tokens):
            self.pos += 1
        return tok

    def _check(self, type_, value=None):
        tok = self._current()
        if tok.type != type_:
            return False
        if value is not None and tok.value != value:
            return False
        return True

    def _expect(self, type_, value=None):
        if not self._check(type_, value):
            tok = self._current()
            expected = f'{type_}("{value}")' if value is not None else type_
            raise SyntaxError(f'Expected {expected} but got {tok.type}("{tok.value}")', tok.line, tok.column)
        return self._advance()

    def _match(self, type_, value=None):
        if self._check(type_, value):
            return self._advance()
        return None

    def _assert_var_name(self, name, tok):
        if not name or " " in name:
            return
        if name in ROLE_FILLERS:
            err = SyntaxError(f'"{name}" is a role word and cannot be used as a variable name', tok.line, tok.column)
            err.committed = True
            raise err
        if is_small_variable_name(name):
            return
        err = SyntaxError(
            f'Variable names start with a lowercase letter (use "{small_variable_hint(name)}")',
            tok.line,
            tok.column,
        )
        err.committed = True
        raise err

    def _match_kw(self, canonical):
        tok = self._current()
        if tok.type != TokenType.WORD:
            return None
        if tok.value != canonical:
            if tok.value.lower() == canonical:
                err = SyntaxError(
                    f'Keywords are lowercase and case-sensitive (use "{canonical}")', tok.line, tok.column
                )
                err.committed = True
                raise err
            return None
        return self._advance()

    def _skip_noise(self):
        while self._current().type == TokenType.WORD and self._current().value in NOISE:
            self._advance()

    def _is_body_starter(self):
        return self._check(TokenType.WORD) and self._current().value in BODY_STARTERS

    def _is_catch_boundary(self):
        if self._check(TokenType.WORD, "catch"):
            return True
        if self._check(TokenType.WORD, "and"):
            nxt = self._peek(1)
            return bool(nxt and nxt.type == TokenType.WORD and nxt.value == "catch")
        return False

    def _at_stmt_end(self):
        return self._at_lexical_end() or self._is_body_starter() or self._is_catch_boundary()

    def _at_lexical_end(self):
        t = self._current().type
        return t in (
            TokenType.PERIOD,
            TokenType.NEWLINE,
            TokenType.DEDENT,
            TokenType.EOF,
            TokenType.RPAREN,
        )

    def _expect_end(self):
        if self._check(TokenType.PERIOD):
            self._advance()
            return
        if self.pos > 0 and self.tokens[self.pos - 1].type == TokenType.DEDENT:
            return
        if self._at_stmt_end():
            return
        tok = self._current()
        raise SyntaxError(f'Expected "." but got {tok.type}("{tok.value}")', tok.line, tok.column)

    def _flatten_stmt(self, stmt, out):
        if isinstance(stmt, SequenceStmt):
            for s in stmt.statements:
                self._flatten_stmt(s, out)
        elif stmt is not None:
            out.append(stmt)

    # -- top-level loop ---------------------------------------------------------
    def parse(self):
        statements = []
        while self.pos < len(self.tokens) and self._current().type != TokenType.EOF:
            while self._check(TokenType.NEWLINE):
                self._advance()
            if self._current().type == TokenType.EOF:
                break
            try:
                stmt = self.parse_statement()
                if stmt is not None:
                    self._flatten_stmt(stmt, statements)
            except SyntaxError as exc:
                if self.recover:
                    while self.pos < len(self.tokens) and not self._check(TokenType.PERIOD) and not self._check(
                        TokenType.NEWLINE
                    ) and not self._check(TokenType.DEDENT) and not self._check(TokenType.EOF):
                        self._advance()
                    if self._check(TokenType.PERIOD) or self._check(TokenType.NEWLINE):
                        self._advance()
                else:
                    raise
        return Program(statements)

    def parse_statement(self):
        while self._check(TokenType.BULLET):
            self._advance()
        saved_pos = self.pos
        patterns = [
            self._parse_numbered_item,
            self._parse_bare_command,
            self._parse_nop_end,
            self._parse_break_continue,
            self._parse_alias_call,
            self._parse_keep_stmt,
            self._parse_with_stmt,
            self._parse_label,
            self._parse_whenever,
            self._parse_after,
            self._parse_every,
            self._parse_try,
            self._parse_together_stmt,
            self._parse_wait_stmt,
            self._parse_if,
            self._parse_while,
            self._parse_for_every,
            self._parse_range_for,
            self._parse_verb_definition,
            self._parse_worker_definition,
            self._parse_jump,
            self._parse_using,
            self._parse_shell_stmt,
            self._parse_pipe_shell,
            self._parse_execute,
            self._parse_read_file,
            self._parse_write_file,
            self._parse_include,
            self._parse_delete_file,
            self._parse_mkdir,
            self._parse_chdir,
            self._parse_copy_file,
            self._parse_rename_file,
            self._parse_touch_file,
            self._parse_append_file,
            self._parse_run_command,
            self._parse_variable_decl,
            self._parse_dictionary_set,
            self._parse_query,
            self._parse_list_add,
            self._parse_result,
            self._parse_mutation,
            self._parse_print,
            self._parse_verb_call,
            self._parse_expression_stmt,
        ]
        for pattern in patterns:
            self.pos = saved_pos
            try:
                stmt = pattern()
                if stmt is not None:
                    return stmt
            except SyntaxError as exc:
                if exc.committed:
                    raise
                continue
        tok = self._current()
        raise SyntaxError(f'Could not parse statement starting with "{tok.value}"', tok.line, tok.column)

    def consume_block(self):
        start_tok = self._current()
        while self._check(TokenType.NEWLINE):
            self._advance()
        if not self._check(TokenType.INDENT):
            if self._at_stmt_end() and not self._is_body_starter():
                err = SyntaxError("Expected a statement in the block", start_tok.line, start_tok.column)
                err.committed = True
                raise err
            try:
                stmt = self.parse_statement()
                return [stmt] if stmt else []
            except SyntaxError as exc:
                exc.committed = True
                raise
        self._advance()
        statements = []
        while self.pos < len(self.tokens) and self._current().type not in (TokenType.DEDENT, TokenType.EOF):
            while self._check(TokenType.NEWLINE):
                self._advance()
            if self._current().type in (TokenType.DEDENT, TokenType.EOF):
                break
            statements.append(self.parse_statement())
        if self._check(TokenType.DEDENT):
            self._advance()
        return statements

    # -- expression parsing -----------------------------------------------------
    def parse_expression(self, options=None):
        return self._parse_binary_op(options or {})

    def _parse_binary_op(self, options):
        left = self._parse_unary(options)
        while True:
            self._skip_noise()
            if self._is_catch_boundary():
                break
            if not options.get("stopAtThen") and self._is_then_op():
                self._advance()
                verb_name = self._take_verb_name()
                if not verb_name:
                    continue
                if self._check(TokenType.LPAREN):
                    self._advance()
                    args = []
                    if not self._check(TokenType.RPAREN):
                        args.append(self.parse_expression())
                        while self._match(TokenType.COMMA):
                            args.append(self.parse_expression())
                    self._expect(TokenType.RPAREN)
                else:
                    args = self._parse_verb_arg_list(
                        {"stopAtAt": True, "stopAtAnd": True, "stopAtThen": True}
                    )
                left = ThenExpr(left, verb_name, args, left.line, left.column)
                continue
            if self._current().type == TokenType.OPERATOR:
                sym = self._advance().value
                self._skip_noise()
                right = self._parse_unary(options)
                op_map = {
                    "+": "plus", "-": "minus", "*": "times", "/": "divided_by",
                    "%": "modulo", ">": "greater_than", "<": "less_than",
                    ">=": "greater_equal", "<=": "less_equal", "==": "equal_to",
                    "!=": "not_equal_to",
                }
                if sym == "=":
                    raise SyntaxError(
                        'Use "==" for equality and "set <target> to <value>" for assignment',
                        left.line, left.column,
                    )
                op = op_map.get(sym)
                if not op:
                    break
                left = BinaryOpExpr(left, op, right, left.line, left.column)
                continue
            if self._check(TokenType.WORD, "followed"):
                self._advance()
                self._skip_noise()
                self._expect(TokenType.WORD, "by")
                self._skip_noise()
                right = self._parse_primary()
                left = BinaryOpExpr(left, "followed_by", right, left.line, left.column)
                continue
            aw_tok = self._current()
            if aw_tok.type == TokenType.WORD:
                aw = aw_tok.value
                if aw in ("plus", "minus", "times", "modulo"):
                    self._advance()
                    self._skip_noise()
                    right = self._parse_primary()
                    left = BinaryOpExpr(left, aw, right, left.line, left.column)
                    continue
                if aw == "divided":
                    self._advance()
                    self._skip_noise()
                    self._expect(TokenType.WORD, "by")
                    self._skip_noise()
                    right = self._parse_primary()
                    left = BinaryOpExpr(left, "divided_by", right, left.line, left.column)
                    continue
            if not options.get("stopAtAnd") and self._check(TokenType.WORD):
                logic = self._current().value
                if logic in ("and", "or"):
                    self._advance()
                    self._skip_noise()
                    right = self._parse_binary_op(options)
                    left = LogicalExpr(left, logic, right, left.line, left.column)
                    continue
            if self._check(TokenType.WORD, "is"):
                saved = self.pos
                is_tok = self._current()
                nxt = self._peek(1)
                if nxt and nxt.type in (TokenType.NUMBER, TokenType.TEXT, TokenType.COMMAND, TokenType.LPAREN):
                    self._advance()
                    self._skip_noise()
                    right = self._parse_primary()
                    left = BinaryOpExpr(left, "equal_to", right, left.line, left.column)
                    continue
                phrase = match_verb_phrase(self, self.infix_phrases)
                if phrase:
                    for _ in phrase["words"]:
                        self._advance()
                    self._skip_noise()
                    right = self._parse_primary()
                    left = InfixVerbExpr(left, phrase["name"], right, left.line, left.column)
                    continue
                if nxt and nxt.type == TokenType.WORD:
                    err = SyntaxError(
                        f'Unknown comparator phrase "is {nxt.value} ...". Define a verb such as "to is-{nxt.value} ..." or use "is equal to".',
                        is_tok.line, is_tok.column,
                    )
                    err.committed = True
                    raise err
                self.pos = saved
                break
            break
        return left

    def _parse_unary(self, options=None):
        options = options or {}
        if self._current().type == TokenType.OPERATOR and self._current().value == "!":
            tok = self._advance()
            return UnaryExpr("not", self._parse_unary(options), tok.line, tok.column)
        if self._check(TokenType.WORD, "not"):
            tok = self._advance()
            return UnaryExpr("not", self._parse_unary(options), tok.line, tok.column)
        if self._check(TokenType.WORD, "await"):
            tok = self._advance()
            return AwaitExpr(self._parse_unary(options), tok.line, tok.column)
        if self._check(TokenType.WORD, "start"):
            tok = self._advance()
            return StartExpr(self._parse_unary(options), tok.line, tok.column)
        if self._current().type == TokenType.OPERATOR and self._current().value == "-":
            tok = self._advance()
            inner = self._parse_unary(options)
            return BinaryOpExpr(LiteralExpr("number", "0", tok.line, tok.column), "minus", inner, tok.line, tok.column)
        return self._parse_postfix(options)

    def _parse_postfix(self, options=None):
        options = options or {}
        left = self._parse_primary()
        while True:
            if self._check(TokenType.LBRACKET):
                self._advance()
                idx = self.parse_expression()
                self._expect(TokenType.RBRACKET)
                left = AST.IndexExpr(left, idx, left.line, left.column)
                continue
            if self._check(TokenType.DOT):
                self._advance()
                field = self._expect(TokenType.WORD)
                left = AST.FieldAccessExpr(left, field.value, left.line, left.column)
                continue
            if not options.get("stopAtAt") and self._check(TokenType.WORD, "at"):
                self._advance()
                idx = self._parse_unary(options)
                left = AST.IndexExpr(left, idx, left.line, left.column)
                continue
            break
        return left

    def _parse_primary(self):
        tok = self._current()
        if tok.type == TokenType.LPAREN:
            return self._parse_paren_expr()
        if tok.type == TokenType.NUMBER:
            self._advance()
            return LiteralExpr("number", tok.value, tok.line, tok.column)
        if tok.type == TokenType.WORD and tok.value in ("true", "false"):
            self._advance()
            return LiteralExpr("number", "1" if tok.value == "true" else "0", tok.line, tok.column)
        if tok.type == TokenType.TEXT:
            self._advance()
            return LiteralExpr("text", tok.value, tok.line, tok.column)
        if tok.type == TokenType.COMMAND:
            self._advance()
            return AST.ShellExpr(LiteralExpr("text", tok.value, tok.line, tok.column), tok.line, tok.column)
        if tok.type == TokenType.HEREDOC:
            self._advance()
            return LiteralExpr("heredoc", tok.value, tok.line, tok.column)
        if tok.type == TokenType.BRACEBLOCK:
            self._advance()
            return LiteralExpr("braceblock", tok.value, tok.line, tok.column)
        if tok.type == TokenType.INTERPOLATED:
            self._advance()
            return LiteralExpr("interpolated", tok.value, tok.line, tok.column)
        if tok.type != TokenType.WORD:
            raise SyntaxError(f'Expected expression but got {tok.type}("{tok.value}")', tok.line, tok.column)
        if tok.value in ANAPHOR_WORDS:
            anaphor_tok = self._advance()
            if self._check(TokenType.POSSESSIVE):
                self._advance()
                prop = self._expect(TokenType.WORD).value
                return OfPropertyExpr(
                    prop,
                    CorefExpr(anaphor_tok.value, [anaphor_tok.value], anaphor_tok.line, anaphor_tok.column),
                    anaphor_tok.line, anaphor_tok.column,
                )
            return CorefExpr(anaphor_tok.value, [anaphor_tok.value], anaphor_tok.line, anaphor_tok.column)
        if tok.value == "the":
            ref = self._try_parse_the_ref()
            if ref:
                return ref
            raise SyntaxError('Expected a reference phrase after "the"', tok.line, tok.column)
        if tok.value == "given":
            return self._parse_given_expr()
        if (
            tok.value == "on"
            and self._peek(1) and self._peek(1).type == TokenType.WORD and self._peek(1).value == "main"
            and self._peek(2) and self._peek(2).type == TokenType.WORD and self._peek(2).value == "thread"
        ):
            return self._parse_on_main_thread_expr()
        if tok.value == "schedule":
            return self._parse_schedule_expr()
        if tok.value == "listen":
            return self._parse_listen_expr()
        if tok.value == "item":
            saved = self.pos
            self._advance()
            try:
                idx = self._parse_unary()
                self._expect(TokenType.WORD, "of")
                obj = self._parse_primary()
                return AST.IndexExpr(obj, idx, tok.line, tok.column)
            except SyntaxError:
                self.pos = saved
        if tok.value == "dictionary":
            self._advance()
            self._match(TokenType.WORD, "of")
            pairs = []
            while self._check(TokenType.WORD):
                key = self._advance().value
                if not self._match(TokenType.WORD, "is"):
                    break
                val = self._parse_primary()
                pairs.append({"key": key, "value": val})
                if not self._match(TokenType.WORD, "and"):
                    break
            return DictLiteralExpr(pairs, tok.line, tok.column)
        if self._peek(1) and self._peek(1).type == TokenType.LPAREN:
            return self._parse_call_primary()
        word_tok = self._advance()
        if self._check(TokenType.POSSESSIVE):
            self._advance()
            prop_tok = self._expect(TokenType.WORD)
            self._assert_var_name(word_tok.value, word_tok)
            return PropertyAccessExpr(word_tok.value, prop_tok.value, word_tok.line, word_tok.column)
        if self._check(TokenType.WORD, "of"):
            self._advance()
            obj = self._parse_primary()
            return OfPropertyExpr(word_tok.value, obj, word_tok.line, word_tok.column)
        self._assert_var_name(word_tok.value, word_tok)
        return VariableExpr(word_tok.value, word_tok.line, word_tok.column)

    def _parse_call_primary(self):
        name_tok = self._advance()
        self._expect(TokenType.LPAREN)
        args = []
        if not self._check(TokenType.RPAREN):
            args.append(self.parse_expression())
            while self._match(TokenType.COMMA):
                args.append(self.parse_expression())
        self._expect(TokenType.RPAREN)
        if name_tok.value == "filter":
            if len(args) != 2:
                raise SyntaxError(
                    "filter expects two arguments: filter(list, condition)",
                    name_tok.line, name_tok.column,
                )
            return FilterExpr(args[0], args[1], name_tok.line, name_tok.column)
        return CallExpr(name_tok.value, args, name_tok.line, name_tok.column)

    def _parse_paren_expr(self):
        self._expect(TokenType.LPAREN)
        expr = self.parse_expression()
        self._expect(TokenType.RPAREN)
        return expr

    def _try_parse_the_ref(self):
        saved = self.pos
        the_tok = self._advance()
        if self._check(TokenType.WORD, "number") and not (
            self._peek(1) and self._peek(1).type == TokenType.WORD and self._peek(1).value == "of"
        ):
            self._advance()
            return CorefExpr("number", ["number"], the_tok.line, the_tok.column)
        if self._check(TokenType.WORD) and self._current().value in ROLE_FILLERS:
            role_words = [self._advance().value]
            while self._check(TokenType.WORD) and self._current().value not in PHRASE_STOP:
                role_words.append(self._advance().value)
                if self._check(TokenType.POSSESSIVE):
                    self._advance()
                    prop = self._expect(TokenType.WORD).value
                    obj = CorefExpr("role", role_words, the_tok.line, the_tok.column)
                    return OfPropertyExpr(prop, obj, the_tok.line, the_tok.column)
            return CorefExpr("role", role_words, the_tok.line, the_tok.column)
        words = []
        while self._check(TokenType.WORD) and self._current().value not in PHRASE_STOP:
            words.append(self._advance().value)
            if self._check(TokenType.POSSESSIVE):
                self._advance()
                prop = self._expect(TokenType.WORD).value
                obj = CorefExpr("phrase", words, the_tok.line, the_tok.column)
                return OfPropertyExpr(prop, obj, the_tok.line, the_tok.column)
        if not words:
            self.pos = saved
            return None
        if len(words) == 1 and self._check(TokenType.WORD, "of"):
            self._advance()
            obj = self._parse_primary()
            return OfPropertyExpr(words[0], obj, the_tok.line, the_tok.column)
        return CorefExpr("phrase", words, the_tok.line, the_tok.column)

    # -- statement parsers ------------------------------------------------------
    def _parse_numbered_item(self):
        if not self._check(TokenType.NUMBER):
            return None
        num_tok = self._advance()
        self._match(TokenType.PERIOD)
        while self._check(TokenType.BULLET):
            self._advance()
        if self._at_stmt_end() and not self._is_body_starter():
            return AST.LabelStmt(str(num_tok.value), num_tok.line, num_tok.column)
        inner = self.parse_statement()
        return SequenceStmt(
            [AST.LabelStmt(str(num_tok.value), num_tok.line, num_tok.column), inner],
            num_tok.line, num_tok.column,
        )

    def _parse_break_continue(self):
        br = self._match_kw("break")
        if br:
            self._expect_end()
            return AST.BreakStmt(br.line, br.column)
        c = self._match_kw("continue")
        if c:
            self._expect_end()
            return AST.ContinueStmt(c.line, c.column)
        return None

    def _parse_nop_end(self):
        tok = self._match_kw("end")
        if not tok:
            return None
        self._expect_end()
        return AST.NopStmt(tok.line, tok.column)

    def _parse_label(self):
        self._skip_noise()
        if not self._match_kw("label"):
            return None
        text_tok = self._expect(TokenType.TEXT)
        self._expect_end()
        return AST.LabelStmt(text_tok.value, text_tok.line, text_tok.column)

    def _parse_jump(self):
        self._skip_noise()
        jump_tok = self._match_kw("jump")
        if not jump_tok:
            return None
        self._skip_noise()
        while self._check(TokenType.WORD) and self._current().value != "label":
            self._advance()
        self._match(TokenType.WORD, "label")
        if self._check(TokenType.TEXT) or self._check(TokenType.NUMBER) or self._check(TokenType.WORD):
            name = str(self._advance().value)
        else:
            tok = self._current()
            raise SyntaxError(f"Expected label name, got {tok.type}", tok.line, tok.column)
        self._expect_end()
        return AST.JumpStmt(name, jump_tok.line, jump_tok.column)

    def _parse_bare_command(self):
        if not self._check(TokenType.COMMAND):
            return None
        tok = self._advance()
        self._expect_end()
        return AST.ShellStmt(LiteralExpr("text", tok.value, tok.line, tok.column), tok.line, tok.column)

    def _parse_verb_call(self):
        verb_tok = self._current()
        if verb_tok.type != TokenType.WORD:
            return None
        name = None
        signatures = None
        word_count = 1
        phrase = match_verb_phrase(self, self.command_phrases)
        if phrase:
            after = self._peek(len(phrase["words"]))
            if after and after.type == TokenType.LPAREN:
                return None
            signatures = self._get_verb_signatures(phrase["name"])
            if not signatures:
                return None
            name = phrase["name"]
            word_count = len(phrase["words"])
        else:
            if not is_verb_word(verb_tok.value):
                return None
            if self._peek(1) and self._peek(1).type == TokenType.LPAREN:
                return None
            signatures = self._get_verb_signatures(verb_tok.value)
            if not signatures:
                return None
            name = verb_tok.value
        for _ in range(word_count):
            self._advance()

        positional = []
        current_is_role = (
            self._check(TokenType.WORD) and self._current().value in ROLE_FILLERS
        )
        needs_first_arg = any(
            sig["slots"] and not sig["slots"][0]["role"] for sig in signatures
        )
        if needs_first_arg and not self._at_stmt_end() and not current_is_role:
            expr = self.parse_expression({"stopAtAt": True})
            if not expr:
                err = SyntaxError(f'Verb "{name}" expects an argument', verb_tok.line, verb_tok.column)
                err.committed = True
                raise err
            positional.append(expr)

        role_args = {}
        all_roles = set()
        for sig in signatures:
            for slot in sig["slots"][1:]:
                if slot["role"]:
                    all_roles.add(slot["role"])
        while self._check(TokenType.WORD) and self._current().value in ROLE_FILLERS:
            role_tok = self._advance()
            if role_tok.value not in all_roles:
                err = SyntaxError(
                    f'Verb "{name}" has no role "{role_tok.value}"', role_tok.line, role_tok.column
                )
                err.committed = True
                raise err
            if role_tok.value in role_args:
                err = SyntaxError(
                    f'Verb "{name}" role "{role_tok.value}" was supplied twice',
                    role_tok.line, role_tok.column,
                )
                err.committed = True
                raise err
            expr = self.parse_expression({"stopAtAt": True})
            if not expr:
                err = SyntaxError(
                    f'Verb "{name}" expects a value after "{role_tok.value}"', role_tok.line, role_tok.column
                )
                err.committed = True
                raise err
            role_args[role_tok.value] = expr

        supplied_role_names = list(role_args.keys())
        supplied_key = "\0".join(sorted(supplied_role_names))
        positional_count = len(positional)
        total_args = positional_count + len(supplied_role_names)
        structural = []
        for sig in signatures:
            slots = sig["slots"]
            if len(slots) != total_args:
                continue
            if not slots:
                if positional_count == 0 and not supplied_role_names:
                    structural.append(sig)
                continue
            if slots[0]["role"] is not None or positional_count == 0:
                continue
            role_key = "\0".join(sorted(slot["role"] for slot in slots[1:]))
            if role_key != supplied_key:
                continue
            structural.append(sig)

        if not structural:
            best = None
            for sig in signatures:
                slots = sig["slots"]
                role_names = [slot["role"] for slot in slots[1:]]
                if not all(role in role_names for role in supplied_role_names):
                    continue
                missing = []
                if slots and slots[0]["role"] is None and positional_count == 0:
                    missing.append("its first argument")
                for role in role_names:
                    if role not in role_args:
                        missing.append(f'role "{role}"')
                if not missing:
                    continue
                if best is None or len(missing) < len(best):
                    best = missing
            if best is not None:
                message = f'Verb "{name}" is missing {", ".join(best)}'
            else:
                message = f'Verb "{name}" has no signature matching the supplied arguments'
            err = SyntaxError(message, verb_tok.line, verb_tok.column)
            err.committed = True
            raise err

        role_order = "\0".join(slot["role"] for slot in structural[0]["slots"][1:])
        if any(
            "\0".join(slot["role"] for slot in sig["slots"][1:]) != role_order
            for sig in structural
        ):
            err = SyntaxError(
                f'Verb "{name}" has overloads with different role orders; use function-call syntax',
                verb_tok.line, verb_tok.column,
            )
            err.committed = True
            raise err

        slots_for_order = structural[0]["slots"]
        args = [None] * len(slots_for_order)
        if slots_for_order:
            args[0] = positional[0]
        for k in range(1, len(slots_for_order)):
            args[k] = role_args[slots_for_order[k]["role"]]

        expr = CallExpr(name, args, verb_tok.line, verb_tok.column)
        while self._is_then_op():
            self._advance()
            next_verb = self._take_verb_name()
            if not next_verb:
                break
            next_args = self._parse_verb_arg_list({"stopAtAt": True, "stopAtAnd": True, "stopAtThen": True})
            expr = ThenExpr(expr, next_verb, next_args, verb_tok.line, verb_tok.column)
        self._expect_end()
        if isinstance(expr, ThenExpr):
            return ExpressionStmt(expr, verb_tok.line, verb_tok.column)
        return AST.VerbCall(name, args, verb_tok.line, verb_tok.column)

    def _parse_verb_arg_list(self, options=None):
        options = options or {}
        args = []
        while self.pos < len(self.tokens):
            cur = self._current()
            if cur.type == TokenType.WORD and (cur.value in NOISE or cur.value in ROLE_FILLERS):
                self._advance()
                continue
            if self._at_stmt_end() or cur.type in (TokenType.DEDENT, TokenType.DOT) or self._is_then_op():
                break
            try:
                opts = {"stopAtAt": True, "stopAtAnd": True, "stopAtThen": True}
                opts.update(options)
                expr = self.parse_expression(opts)
                if expr:
                    args.append(expr)
                else:
                    break
            except SyntaxError:
                if self._current().type == TokenType.WORD:
                    self._advance()
                else:
                    break
        return args

    def _is_then_op(self):
        if self._check(TokenType.WORD, "then"):
            n = self._peek(1)
            return bool(n and n.type == TokenType.WORD and is_verb_word(n.value))
        if self._check(TokenType.OPERATOR, "|"):
            n = self._peek(1)
            return bool(n and n.type == TokenType.WORD and is_verb_word(n.value))
        return False

    def _take_verb_name(self):
        if not self._check(TokenType.WORD):
            return None
        if not is_verb_word(self._current().value):
            return None
        return self._advance().value

    def _parse_expression_stmt(self):
        tok = self._current()
        if tok.type in (TokenType.EOF, TokenType.NEWLINE, TokenType.DEDENT, TokenType.PERIOD):
            return None
        expr = self.parse_expression()
        if not expr:
            return None
        self._expect_end()
        return ExpressionStmt(expr, expr.line, expr.column)

    def _parse_if(self):
        if_tok = self._match_kw("if")
        if not if_tok:
            return None
        condition = self.parse_expression()
        then_block = self.consume_block()
        else_block = []
        else_ifs = []
        while True:
            saved = self.pos
            while self._check(TokenType.NEWLINE):
                self._advance()
            self._skip_noise()
            if not self._match_kw("otherwise"):
                self.pos = saved
                break
            self._skip_noise()
            if self._match_kw("if"):
                self._skip_noise()
                cond = self.parse_expression()
                body = self.consume_block()
                else_ifs.append({"condition": cond, "body": body})
            else:
                else_block = self.consume_block()
                break
        return IfStmt(condition, then_block, else_block, else_ifs, if_tok.line, if_tok.column)

    def _parse_while(self):
        while_tok = self._match_kw("while")
        if not while_tok:
            return None
        condition = self.parse_expression()
        body = self.consume_block()
        return AST.WhileStmt(condition, body, while_tok.line, while_tok.column)

    def _parse_for_every(self):
        self._skip_noise()
        if not self._match_kw("for"):
            return None
        self._skip_noise()
        if not self._match_kw("every"):
            return None
        var_tok = self._expect(TokenType.WORD)
        self._skip_noise()
        self._expect(TokenType.WORD, "in")
        coll_tok = self._expect(TokenType.WORD)
        self._assert_var_name(var_tok.value, var_tok)
        self._assert_var_name(coll_tok.value, coll_tok)
        body = self.consume_block()
        return AST.ForEveryStmt(var_tok.value, coll_tok.value, body, var_tok.line, var_tok.column)

    def _parse_range_for(self):
        self._skip_noise()
        for_tok = self._match_kw("for")
        if not for_tok:
            return None
        self._skip_noise()
        if not self._match_kw("every"):
            return None
        self._expect(TokenType.WORD)
        saved = self.pos
        self._skip_noise()
        if not self._match(TokenType.WORD, "from"):
            self.pos = saved
            return None
        from_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        to_expr = self.parse_expression()
        body = self.consume_block()
        return AST.RangeForStmt(from_expr, to_expr, body, for_tok.line, for_tok.column)

    def _parse_whenever(self):
        whenever_tok = self._match_kw("whenever")
        if not whenever_tok:
            return None
        entity_tok = self._expect(TokenType.WORD)
        self._assert_var_name(entity_tok.value, entity_tok)
        property_name = None
        if self._check(TokenType.POSSESSIVE):
            self._advance()
            property_name = self._expect(TokenType.WORD).value
        self._skip_noise()
        if self._check(TokenType.WORD, "changes"):
            self._advance()
        body = self.consume_block()
        return AST.WheneverStmt(entity_tok.value, property_name, body, whenever_tok.line, whenever_tok.column)

    def _parse_after(self):
        after_tok = self._match_kw("after")
        if not after_tok:
            return None
        sec_expr = self.parse_expression()
        self._skip_noise()
        self._match(TokenType.WORD, "second")
        self._match(TokenType.WORD, "seconds")
        body = self.consume_block()
        return AST.AfterStmt(sec_expr, body, after_tok.line, after_tok.column)

    def _parse_every(self):
        every_tok = self._match_kw("every")
        if not every_tok:
            return None
        sec_expr = self.parse_expression()
        self._skip_noise()
        self._match(TokenType.WORD, "second")
        self._match(TokenType.WORD, "seconds")
        body = self.consume_block()
        return AST.EveryStmt(sec_expr, body, every_tok.line, every_tok.column)

    def _parse_alias_call(self):
        call_tok = self._match_kw("call")
        if not call_tok:
            return None
        target_expr = self.parse_expression()
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        words = []
        while self._check(TokenType.WORD) and self._current().value not in PHRASE_STOP:
            words.append(self._advance().value)
        self._expect_end()
        if not words:
            return None
        return AST.AliasStmt(target_expr, words, call_tok.line, call_tok.column)

    def _parse_keep_stmt(self):
        keep_tok = self._match_kw("keep")
        if not keep_tok:
            return None
        source_expr = self._parse_primary()
        self._skip_noise()
        if not self._match(TokenType.WORD, "where"):
            raise SyntaxError('Expected "where" after keep source', keep_tok.line, keep_tok.column)
        condition = self.parse_expression({"stopAtThen": True})
        self._expect_end()
        return AST.KeepStmt(source_expr, condition, keep_tok.line, keep_tok.column)

    def _parse_with_stmt(self):
        with_tok = self._match_kw("with")
        if not with_tok:
            return None
        target_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "then")
        body = self.consume_block()
        return AST.WithStmt(target_expr, body, with_tok.line, with_tok.column)

    def _parse_using(self):
        self._skip_noise()
        using_tok = self._match_kw("using")
        if not using_tok:
            return None
        verb_tok = self._expect(TokenType.WORD)
        verb_name = verb_tok.value
        self._skip_noise()
        self._expect(TokenType.WORD, "parse")
        brace_tok = self._current()
        if brace_tok.type != TokenType.BRACEBLOCK:
            raise SyntaxError(
                f'Expected {{ ... }} block after "using {verb_name} parse", got {brace_tok.type}',
                brace_tok.line, brace_tok.column,
            )
        self._advance()
        return AST.UsingStmt(verb_name, brace_tok.value, using_tok.line, using_tok.column)

    def _parse_include(self):
        self._skip_noise()
        incl_tok = self._match_kw("include")
        if not incl_tok:
            return None
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.IncludeStmt(path_expr, incl_tok.line, incl_tok.column)

    def _parse_try(self):
        try_tok = self._match_kw("try")
        if not try_tok:
            return None
        try_block = self.consume_block()
        while self._check(TokenType.NEWLINE):
            self._advance()
        if (
            self._check(TokenType.WORD, "and")
            and self._peek(1) and self._peek(1).type == TokenType.WORD and self._peek(1).value == "catch"
        ):
            self._advance()
        catch_block = []
        error_var = None
        has_catch = False
        if self._match_kw("catch"):
            has_catch = True
            if self._match(TokenType.WORD, "the"):
                self._match(TokenType.WORD, "error")
                if self._match(TokenType.WORD, "into"):
                    err_tok = self._expect(TokenType.WORD)
                    self._assert_var_name(err_tok.value, err_tok)
                    error_var = err_tok.value
            catch_block = self.consume_block()
        while self._check(TokenType.NEWLINE):
            self._advance()
        finally_block = []
        if self._match_kw("finally"):
            finally_block = self.consume_block()
        if not has_catch and not finally_block:
            raise SyntaxError('Expected "catch" or "finally" after try block', try_tok.line, try_tok.column)
        return AST.TryStmt(try_block, catch_block, error_var, try_tok.line, try_tok.column, finally_block)

    def _parse_execute(self):
        self._skip_noise()
        if not self._match_kw("execute"):
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "text")
        self._match(TokenType.WORD, "inside")
        var_tok = self._expect(TokenType.WORD)
        self._assert_var_name(var_tok.value, var_tok)
        self._expect_end()
        return AST.ExecuteStmt(var_tok.value, var_tok.line, var_tok.column)

    def _parse_variable_decl(self):
        saved = self.pos
        if not self._match_kw("a"):
            self._match_kw("an")
        type_tok = self._current()
        if type_tok.type != TokenType.WORD:
            self.pos = saved
            return None
        self._advance()
        self._match(TokenType.WORD, "named")
        if not self._check(TokenType.WORD):
            self.pos = saved
            return None
        name_tok = self._advance()
        if not self._match(TokenType.WORD, "exists"):
            self.pos = saved
            return None
        if not is_type_name(type_tok.value):
            err = SyntaxError(
                f'"{type_tok.value}" is not a type. Write types in lowercase: a person named ada exists',
                type_tok.line, type_tok.column,
            )
            err.committed = True
            raise err
        self._assert_var_name(name_tok.value, name_tok)
        if self._check(TokenType.HEREDOC):
            heredoc_tok = self._advance()
            decl = AST.VariableDeclaration(type_tok.value, name_tok.value, type_tok.line, type_tok.column)
            decl.heredoc_value = LiteralExpr("heredoc", heredoc_tok.value, heredoc_tok.line, heredoc_tok.column)
            return decl
        self._expect_end()
        return AST.VariableDeclaration(type_tok.value, name_tok.value, type_tok.line, type_tok.column)

    def _parse_assign_target(self):
        saved = self.pos
        words = []

        def peek_is_binder():
            p = self._peek(1)
            if not p:
                return False
            if p.type == TokenType.POSSESSIVE:
                return True
            if p.type == TokenType.WORD and p.value in ("to", "by"):
                return True
            return False

        used_the = False
        if self._check(TokenType.WORD, "the") and not peek_is_binder():
            self._advance()
            used_the = True
        elif self._check(TokenType.WORD, "a") and not peek_is_binder():
            self._advance()
        elif self._check(TokenType.WORD, "an") and not peek_is_binder():
            self._advance()
        while self._check(TokenType.WORD):
            w = self._current().value
            if w in ("to", "by", "at"):
                break
            words.append(self._advance().value)
            if self._check(TokenType.POSSESSIVE):
                self._advance()
                prop = self._expect(TokenType.WORD).value
                return {"entity": " ".join(words), "target": prop, "index_expr": None, "used_the": used_the}
        if len(words) == 1 and self._check(TokenType.LBRACKET):
            self._advance()
            idx = self.parse_expression()
            self._expect(TokenType.RBRACKET)
            return {"entity": None, "target": words[0], "index_expr": idx, "used_the": False}
        if len(words) == 1 and self._check(TokenType.WORD, "at"):
            self._advance()
            idx = self._parse_unary()
            return {"entity": None, "target": words[0], "index_expr": idx, "used_the": False}
        if len(words) >= 1 and (
            self._check(TokenType.HEREDOC)
            or (self._check(TokenType.WORD) and self._current().value in ("to", "by"))
        ):
            return {"entity": None, "target": " ".join(words), "index_expr": None, "used_the": False}
        self.pos = saved
        return None

    def _parse_mutation(self):
        self._skip_noise()
        op_tok = self._current()
        if op_tok.type != TokenType.WORD:
            return None
        operation = {
            "increase": "increase",
            "lower": "decrease",
            "decrease": "decrease",
            "set": "set",
        }.get(op_tok.value)
        if not operation:
            return None
        self._advance()
        dest = self._parse_assign_target()
        if not dest:
            return None
        if dest["entity"]:
            if not dest["used_the"]:
                self._assert_var_name(dest["entity"], op_tok)
        else:
            self._assert_var_name(dest["target"], op_tok)
        self._skip_noise()
        if operation == "set":
            self._expect(TokenType.WORD, "to")
        else:
            self._expect(TokenType.WORD, "by")
        value = self.parse_expression()
        self._expect_end()
        return AST.MutationStmt(
            operation, dest["entity"], dest["target"], value, op_tok.line, op_tok.column, dest["index_expr"]
        )

    def _parse_print(self):
        self._skip_noise()
        print_tok = self._match_kw("print")
        if not print_tok:
            return None
        self._skip_noise()
        if self._at_stmt_end() or self._current().type == TokenType.DEDENT:
            self._expect_end()
            return AST.PrintStmt(CorefExpr("it", ["it"], print_tok.line, print_tok.column), print_tok.line, print_tok.column)
        parts = [self.parse_expression({"stopAtAnd": True})]
        pending_error = None
        while not self._at_stmt_end() and self._current().type != TokenType.DEDENT:
            comma = self._match(TokenType.COMMA)
            and_tok = self._match(TokenType.WORD, "and")
            if not comma and not and_tok:
                break
            self._skip_noise()
            if self._at_stmt_end() or self._current().type == TokenType.DEDENT:
                break
            saved = self.pos
            try:
                nxt = self.parse_expression({"stopAtAnd": True})
                if not nxt:
                    break
                space = LiteralExpr("text", " ", print_tok.line, print_tok.column)
                joined = BinaryOpExpr(parts[-1], "followed_by", space, print_tok.line, print_tok.column)
                parts[-1] = BinaryOpExpr(joined, "followed_by", nxt, print_tok.line, print_tok.column)
            except SyntaxError as exc:
                self.pos = saved
                exc.committed = True
                pending_error = exc
                break
        try:
            self._expect_end()
        except SyntaxError:
            if pending_error:
                raise pending_error
            raise
        return AST.PrintStmt(parts[0], print_tok.line, print_tok.column)

    def _parse_result(self):
        result_tok = self._match_kw("return")
        if not result_tok:
            return None
        value = self.parse_expression()
        self._expect_end()
        return AST.ResultStmt(value, result_tok.line, result_tok.column)

    def _parse_dictionary_set(self):
        self._skip_noise()
        if not self._match_kw("inside"):
            return None
        dict_tok = self._expect(TokenType.WORD)
        self._assert_var_name(dict_tok.value, dict_tok)
        self._match(TokenType.COMMA)
        key = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "maps")
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        value = self.parse_expression()
        self._expect_end()
        return AST.DictionarySetStmt(dict_tok.value, key, value, dict_tok.line, dict_tok.column)

    def _parse_list_add(self):
        self._skip_noise()
        list_tok = self._current()
        if list_tok.type != TokenType.WORD:
            return None
        peek_pos = self.pos + 1
        while peek_pos < len(self.tokens) and self.tokens[peek_pos].type == TokenType.WORD and self.tokens[peek_pos].value in NOISE:
            peek_pos += 1
        if peek_pos >= len(self.tokens) or self.tokens[peek_pos].value != "contains":
            return None
        self._advance()
        self._assert_var_name(list_tok.value, list_tok)
        self._skip_noise()
        self._expect(TokenType.WORD, "contains")
        items = [self.parse_expression()]
        while self._match(TokenType.COMMA):
            self._skip_noise()
            self._match(TokenType.WORD, "and")
            self._skip_noise()
            items.append(self.parse_expression())
        self._expect_end()
        return AST.ListAddStmt(list_tok.value, items, list_tok.line, list_tok.column)

    def _parse_query(self):
        self._skip_noise()
        if not self._match_kw("find"):
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "every")
        self._match_kw("every")
        type_tok = self._expect(TokenType.WORD)
        self._skip_noise()
        self._expect(TokenType.WORD, "in")
        coll_tok = self._expect(TokenType.WORD)
        self._assert_var_name(coll_tok.value, coll_tok)
        self._skip_noise()
        self._expect(TokenType.WORD, "whose")
        prop_name = self._expect(TokenType.WORD).value
        self._skip_noise()
        self._match(TokenType.WORD, "is")
        value = self.parse_expression()
        self._expect_end()
        return AST.QueryStmt(type_tok.value, coll_tok.value, prop_name, value, type_tok.line, type_tok.column)

    def _parse_read_file(self):
        self._skip_noise()
        read_tok = self._match_kw("read")
        if not read_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        path_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "into")
        var_tok = self._expect(TokenType.WORD)
        self._assert_var_name(var_tok.value, var_tok)
        self._expect_end()
        return AST.ReadFileStmt(path_expr, var_tok.value, read_tok.line, read_tok.column)

    def _parse_write_file(self):
        self._skip_noise()
        write_tok = self._match_kw("write")
        if not write_tok:
            return None
        value_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.WriteFileStmt(value_expr, path_expr, write_tok.line, write_tok.column)

    def _parse_delete_file(self):
        del_tok = self._match_kw("delete")
        if not del_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.DeleteFileStmt(path_expr, del_tok.line, del_tok.column)

    def _parse_mkdir(self):
        make_tok = self._match_kw("make")
        if not make_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        if not self._match(TokenType.WORD, "directory") and not self._match(TokenType.WORD, "dir"):
            return None
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.MkdirStmt(path_expr, make_tok.line, make_tok.column)

    def _parse_chdir(self):
        ch_tok = self._match_kw("change")
        if not ch_tok:
            return None
        self._skip_noise()
        if not self._match(TokenType.WORD, "directory") and not self._match(TokenType.WORD, "dir"):
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "to")
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.ChdirStmt(path_expr, ch_tok.line, ch_tok.column)

    def _parse_copy_file(self):
        copy_tok = self._match_kw("copy")
        if not copy_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        from_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        to_expr = self.parse_expression()
        self._expect_end()
        return AST.CopyFileStmt(from_expr, to_expr, copy_tok.line, copy_tok.column)

    def _parse_rename_file(self):
        ren_tok = self._match_kw("rename")
        if not ren_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        from_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        to_expr = self.parse_expression()
        self._expect_end()
        return AST.RenameFileStmt(from_expr, to_expr, ren_tok.line, ren_tok.column)

    def _parse_touch_file(self):
        t_tok = self._match_kw("touch")
        if not t_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "file")
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.TouchFileStmt(path_expr, t_tok.line, t_tok.column)

    def _parse_append_file(self):
        ap_tok = self._match_kw("append")
        if not ap_tok:
            return None
        value_expr = self.parse_expression()
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._expect(TokenType.WORD, "file")
        path_expr = self.parse_expression()
        self._expect_end()
        return AST.AppendFileStmt(value_expr, path_expr, ap_tok.line, ap_tok.column)

    def _parse_command_arg(self):
        if self._check(TokenType.COMMAND):
            tok = self._advance()
            return LiteralExpr("text", tok.value, tok.line, tok.column)
        return self.parse_expression()

    def _parse_shell_stmt(self):
        self._skip_noise()
        exec_tok = self._match_kw("execute")
        if not exec_tok:
            return None
        if not self._match(TokenType.WORD, "the"):
            return None
        self._match(TokenType.WORD, "shell")
        self._expect(TokenType.WORD, "command")
        cmd_expr = self._parse_command_arg()
        self._expect_end()
        return AST.ShellStmt(cmd_expr, exec_tok.line, exec_tok.column)

    def _parse_run_command(self):
        self._skip_noise()
        run_tok = self._match_kw("run")
        if not run_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "shell")
        if not self._match(TokenType.WORD, "command"):
            return None
        cmd_expr = self._parse_command_arg()
        self._expect_end()
        return AST.ShellStmt(cmd_expr, run_tok.line, run_tok.column)

    def _parse_pipe_shell(self):
        self._skip_noise()
        run_tok = self._match_kw("run")
        if not run_tok:
            return None
        self._skip_noise()
        self._match(TokenType.WORD, "the")
        self._match(TokenType.WORD, "shell")
        self._expect(TokenType.WORD, "command")
        cmd1 = self._parse_command_arg() if self._check(TokenType.COMMAND) else self._parse_primary()
        self._skip_noise()
        self._expect(TokenType.WORD, "and")
        self._skip_noise()
        self._match(TokenType.WORD, "pipe")
        self._skip_noise()
        self._match(TokenType.WORD, "to")
        cmd2 = self._parse_command_arg() if self._check(TokenType.COMMAND) else self._parse_primary()
        self._expect_end()
        return AST.PipeShellStmt(cmd1, cmd2, run_tok.line, run_tok.column)

    # -- verb definitions and concurrency forms ---------------------------------
    def _parse_verb_definition(self):
        self._skip_noise()
        to_tok = self._match_kw("to")
        if not to_tok:
            return None
        name_tok = self._current()
        verb_name = self._take_verb_name()
        if not verb_name:
            raise SyntaxError(
                "Verb names are lowercase single words (to greet ..., to is-divisible-by ...)",
                name_tok.line, name_tok.column,
            )
        if verb_name in RESERVED_VERB_NAMES:
            raise SyntaxError(f'"{verb_name}" is a keyword and cannot be used as a verb name', name_tok.line, name_tok.column)
        slots = self._parse_verb_slots()
        params = [s["type"] for s in slots]
        body = self.consume_block()
        return AST.VerbDefinition(verb_name, params, body, to_tok.line, to_tok.column, slots)

    def _parse_verb_slots(self):
        slots = []
        first = True
        seen_roles = set()
        while self.pos < len(self.tokens) and self._current().type == TokenType.WORD:
            w = self._current().value
            if self._is_body_starter() and w not in ROLE_FILLERS:
                break
            if w in ROLE_FILLERS:
                if first:
                    err = SyntaxError(
                        "The first slot is positional and cannot have a role label",
                        self._current().line, self._current().column,
                    )
                    err.committed = True
                    raise err
                role_tok = self._advance()
                if role_tok.value in seen_roles:
                    err = SyntaxError(f'Role "{role_tok.value}" was declared twice', role_tok.line, role_tok.column)
                    err.committed = True
                    raise err
                seen_roles.add(role_tok.value)
                self._match(TokenType.WORD, "a")
                self._match(TokenType.WORD, "an")
                self._match(TokenType.WORD, "the")
                if not self._check(TokenType.WORD):
                    err = SyntaxError(f'Role "{role_tok.value}" expects a type', role_tok.line, role_tok.column)
                    err.committed = True
                    raise err
                type_tok = self._advance()
                if not is_type_name(type_tok.value):
                    raise SyntaxError(
                        f'"{type_tok.value}" is not a type. Teach verbs with lowercase types: to greet a person',
                        type_tok.line, type_tok.column,
                    )
                slots.append({"role": role_tok.value, "type": type_tok.value})
                first = False
                continue
            if w in ("a", "an", "the"):
                self._advance()
                continue
            if first:
                type_tok = self._advance()
                if not is_type_name(type_tok.value):
                    raise SyntaxError(
                        f'"{type_tok.value}" is not a type. Use to greet a person and refer to the person in the body.',
                        type_tok.line, type_tok.column,
                    )
                slots.append({"role": None, "type": type_tok.value})
                first = False
                continue
            err = SyntaxError(
                "Every slot after the first needs a role label (using, with, from, to, ...)",
                self._current().line, self._current().column,
            )
            err.committed = True
            raise err
        return slots

    def _parse_given_expr(self):
        tok = self._match_kw("given")
        if not tok:
            return None
        slots = self._parse_verb_slots()
        body = self.consume_block()
        return ClosureExpr(slots, body, tok.line, tok.column)

    def _parse_on_main_thread_expr(self):
        tok = self._match_kw("on")
        if not tok:
            return None
        self._expect(TokenType.WORD, "main")
        self._expect(TokenType.WORD, "thread")
        body = self.consume_block()
        return AST.OnMainThreadExpr(body, tok.line, tok.column)

    def _parse_schedule_expr(self):
        tok = self._match_kw("schedule")
        if not tok:
            return None
        repeated = bool(self._match(TokenType.WORD, "every"))
        seconds_expr = self.parse_expression({"stopAtAnd": True})
        self._skip_noise()
        if not self._match(TokenType.WORD, "seconds") and not self._match(TokenType.WORD, "second"):
            bad = self._current()
            raise SyntaxError("schedule expects a duration in seconds: schedule 5 seconds", bad.line, bad.column)
        body = self.consume_block()
        return AST.ScheduleExpr(seconds_expr, repeated, body, tok.line, tok.column)

    def _parse_listen_expr(self):
        tok = self._match_kw("listen")
        if not tok:
            return None
        self._skip_noise()
        self._expect(TokenType.WORD, "to")
        parts = []
        if self._check(TokenType.TEXT):
            parts.append(str(self._advance().value))
        else:
            while True:
                cur = self._current()
                if cur.type == TokenType.POSSESSIVE:
                    self._advance()
                    continue
                if cur.type != TokenType.WORD:
                    break
                if cur.value == "given":
                    break
                if self._is_body_starter():
                    break
                parts.append(self._advance().value)
        if not parts:
            bad = self._current()
            raise SyntaxError("listen to expects an event name", bad.line, bad.column)
        event_name = " ".join(parts)
        slots = []
        if self._match_kw("given"):
            slots = self._parse_verb_slots()
        body = self.consume_block()
        return AST.ListenExpr(event_name, slots, body, tok.line, tok.column)

    def _parse_wait_stmt(self):
        self._skip_noise()
        tok = self._match_kw("wait")
        if not tok:
            return None
        seconds_expr = self.parse_expression({"stopAtAnd": True})
        self._skip_noise()
        if not self._match(TokenType.WORD, "seconds") and not self._match(TokenType.WORD, "second"):
            bad = self._current()
            raise SyntaxError("wait expects a duration in seconds: wait 2 seconds", bad.line, bad.column)
        self._expect_end()
        return AST.WaitStmt(seconds_expr, tok.line, tok.column)

    def _parse_together_stmt(self):
        self._skip_noise()
        tok = self._match_kw("together")
        if not tok:
            return None
        body = self.consume_block()
        return AST.TogetherStmt(body, tok.line, tok.column)

    def _parse_worker_definition(self):
        self._skip_noise()
        tok = self._match_kw("worker")
        if not tok:
            return None
        name_tok = self._current()
        verb_name = self._take_verb_name()
        if not verb_name:
            raise SyntaxError("Worker names are lowercase single words (worker hash-text ...)", name_tok.line, name_tok.column)
        if verb_name in RESERVED_VERB_NAMES:
            raise SyntaxError(f'"{verb_name}" is a keyword and cannot be used as a worker name', name_tok.line, name_tok.column)
        slots = self._parse_verb_slots()
        params = [s["type"] for s in slots]
        body = self.consume_block()
        return AST.VerbDefinition(verb_name, params, body, tok.line, tok.column, slots, True)
