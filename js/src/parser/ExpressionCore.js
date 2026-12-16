/**
 * parser/ExpressionCore.js - expression parsing.
 *
 * The binary operator chain and all primary expression forms. Parser extends
 * this, which extends the statement loop, which extends the token stream.
 */

/**
 * parser/Parser.js - Recursive descent parser for the Prose language.
 *
 * Strategy: The parser uses a pattern-matching approach where each
 * sentence shape is tried against the token stream. Articles (a, an, the)
 * and certain noise words are skipped during matching. The parser handles
 * indentation-sensitive blocks via consumeBlock().
 */

import { TokenType } from '../lexer/Token.js';
import {
  ShellExpr,
  LogicalExpr,
  FilterExpr,
  CorefExpr,
  OfPropertyExpr,
  DictLiteralExpr,
  ThenExpr,
  InfixVerbExpr,
  IndexExpr,
  LiteralExpr,
  VariableExpr,
  PropertyAccessExpr,
  BinaryOpExpr,
  CallExpr,
} from './AST.js';
import { SyntaxError } from '../core/Errors.js';
import { ANAPHOR_WORDS } from '../core/Vocabulary.js';
import { parseTheReference } from './Phrases.js';
import { matchVerbPhrase } from './VerbCalls.js';
import {
  parseGivenExpr,
  parseOnMainThreadExpr,
  parseScheduleExpr,
  parseListenExpr,
} from './ConcurrencyForms.js';

import { parseParenExpr } from './Inline.js';

import { StatementLoop } from './StatementLoop.js';

export class ExpressionCore extends StatementLoop {
  parseExpression(options = {}) {
    return this._parseBinaryOp(options);
  }

  /**
   * Parse binary operations (lowest precedence).
   * Handles: "followed by", arithmetic (plus, minus, times, divided by),
   * `is` literal equality, declared `is-...` verb phrases used infix, and
   * logic (and, or).
   */
  _parseBinaryOp(options = {}) {
    let left = this._parseUnary(options);

    while (true) {
      this._skipNoise();
      if (this._isCatchBoundary()) break;

      // Point-free thread: `then verb` / `| verb`
      if (!options.stopAtThen && this._isThenOp()) {
        this._advance();
        const verbName = this._takeVerbName();
        if (!verbName) continue;
        let args;
        if (this._check(TokenType.LPAREN)) {
          this._advance();
          args = [];
          if (!this._check(TokenType.RPAREN)) {
            args.push(this.parseExpression());
            while (this._match(TokenType.COMMA)) args.push(this.parseExpression());
          }
          this._expect(TokenType.RPAREN);
        } else {
          args = this._parseVerbArgList({ stopAtAt: true, stopAtAnd: true, stopAtThen: true });
        }
        left = new ThenExpr(left, verbName, args, left.line, left.column);
        continue;
      }

      // Symbolic operators: + - * / > < >= <= == !=
      if (this._current().type === TokenType.OPERATOR) {
        const sym = this._advance().value;
        this._skipNoise();
        const right = this._parseUnary(options);
        const opMap = {
          '+': 'plus',
          '-': 'minus',
          '*': 'times',
          '/': 'divided_by',
          '%': 'modulo',
          '>': 'greater_than',
          '<': 'less_than',
          '>=': 'greater_equal',
          '<=': 'less_equal',
          '==': 'equal_to',
          '!=': 'not_equal_to',
        };
        if (sym === '=') {
          throw new SyntaxError(
            'Use "==" for equality and "set <target> to <value>" for assignment',
            left.line,
            left.column
          );
        }
        const op = opMap[sym];
        if (!op) break;
        left = new BinaryOpExpr(left, op, right, left.line, left.column);
        continue;
      }

      // "followed by" (string concatenation)
      if (this._check(TokenType.WORD, 'followed')) {
        this._advance();
        this._skipNoise();
        this._expect(TokenType.WORD, 'by');
        this._skipNoise();
        const right = this._parsePrimary();
        left = new BinaryOpExpr(left, 'followed_by', right, left.line, left.column);
        continue;
      }

      // Arithmetic: "plus", "minus", "times", "divided by"
      const arithWord = this._current();
      if (arithWord.type === TokenType.WORD) {
        const aw = arithWord.value;
        if (aw === 'plus' || aw === 'minus' || aw === 'times' || aw === 'modulo') {
          this._advance();
          const op =
            aw === 'plus' ? 'plus' : aw === 'minus' ? 'minus' : aw === 'times' ? 'times' : 'modulo';
          this._skipNoise();
          const right = this._parsePrimary();
          left = new BinaryOpExpr(left, op, right, left.line, left.column);
          continue;
        }
        if (aw === 'divided') {
          this._advance();
          this._skipNoise();
          this._expect(TokenType.WORD, 'by');
          this._skipNoise();
          const right = this._parsePrimary();
          left = new BinaryOpExpr(left, 'divided_by', right, left.line, left.column);
          continue;
        }
      }

      // Logical operators: "and", "or"
      // print treats coordinating `and` as joining items (`print a and b`).
      if (!options.stopAtAnd && this._check(TokenType.WORD)) {
        const logicWord = this._current().value;
        if (logicWord === 'and' || logicWord === 'or') {
          this._advance();
          this._skipNoise();
          const right = this._parseBinaryOp(options);
          left = new LogicalExpr(left, logicWord, right, left.line, left.column);
          continue;
        }
      }

      // `is`: literal equality, or a declared hyphenated comparator verb phrase.
      if (this._check(TokenType.WORD, 'is')) {
        const savedPos = this.pos;
        const isTok = this._current();
        const nextTok = this._peek(1);
        // `if x is 5` / `if name is "Ada"`: plain equality with a literal.
        if (
          nextTok &&
          (nextTok.type === TokenType.NUMBER ||
            nextTok.type === TokenType.TEXT ||
            nextTok.type === TokenType.COMMAND ||
            nextTok.type === TokenType.LPAREN)
        ) {
          this._advance();
          this._skipNoise();
          const right = this._parsePrimary();
          left = new BinaryOpExpr(left, 'equal_to', right, left.line, left.column);
          continue;
        }
        const phrase = matchVerbPhrase(this, this.infixPhrases || []);
        if (phrase) {
          for (let i = 0; i < phrase.words.length; i++) this._advance();
          this._skipNoise();
          const right = this._parsePrimary();
          left = new InfixVerbExpr(left, phrase.name, right, left.line, left.column);
          continue;
        }
        if (nextTok && nextTok.type === TokenType.WORD) {
          const err = new SyntaxError(
            `Unknown comparator phrase "is ${nextTok.value} ...". ` +
              `Define a verb such as "to is-${nextTok.value} ..." or use "is equal to".`,
            isTok.line,
            isTok.column
          );
          err.committed = true;
          throw err;
        }
        this.pos = savedPos;
        break;
      }

      break;
    }

    return left;
  }

  /**
   * Primary expressions: literals, variables, calls, grouping, references,
   * property access, indexing, and the dictionary literal.
   */
  _parsePrimary() {
    const tok = this._current();

    if (tok.type === TokenType.LPAREN) {
      return this._parseParenExpr();
    }

    if (tok.type === TokenType.NUMBER) {
      this._advance();
      return new LiteralExpr('number', tok.value, tok.line, tok.column);
    }

    if (tok.type === TokenType.WORD && (tok.value === 'true' || tok.value === 'false')) {
      this._advance();
      return new LiteralExpr('number', tok.value === 'true' ? '1' : '0', tok.line, tok.column);
    }

    if (tok.type === TokenType.TEXT) {
      this._advance();
      return new LiteralExpr('text', tok.value, tok.line, tok.column);
    }

    if (tok.type === TokenType.COMMAND) {
      this._advance();
      const lit = new LiteralExpr('text', tok.value, tok.line, tok.column);
      return new ShellExpr(lit, tok.line, tok.column);
    }

    if (tok.type === TokenType.HEREDOC) {
      this._advance();
      return new LiteralExpr('heredoc', tok.value, tok.line, tok.column);
    }

    if (tok.type === TokenType.BRACEBLOCK) {
      this._advance();
      return new LiteralExpr('braceblock', tok.value, tok.line, tok.column);
    }

    if (tok.type === TokenType.INTERPOLATED) {
      this._advance();
      return new LiteralExpr('interpolated', tok.value, tok.line, tok.column);
    }

    if (tok.type !== TokenType.WORD) {
      throw new SyntaxError(
        `Expected expression but got ${tok.type}("${tok.value}")`,
        tok.line,
        tok.column
      );
    }

    if (ANAPHOR_WORDS.has(tok.value)) {
      const anaphorTok = this._advance();
      if (this._check(TokenType.POSSESSIVE)) {
        this._advance();
        const prop = this._expect(TokenType.WORD).value;
        return new OfPropertyExpr(
          prop,
          new CorefExpr(anaphorTok.value, [anaphorTok.value], anaphorTok.line, anaphorTok.column),
          anaphorTok.line,
          anaphorTok.column
        );
      }
      return new CorefExpr(
        anaphorTok.value,
        [anaphorTok.value],
        anaphorTok.line,
        anaphorTok.column
      );
    }

    if (tok.value === 'the') {
      const ref = this._tryParseTheRef();
      if (ref) return ref;
      throw new SyntaxError('Expected a reference phrase after "the"', tok.line, tok.column);
    }

    if (tok.value === 'given') {
      return parseGivenExpr(this);
    }

    if (
      tok.value === 'on' &&
      this._peek(1)?.type === TokenType.WORD &&
      this._peek(1).value === 'main' &&
      this._peek(2)?.type === TokenType.WORD &&
      this._peek(2).value === 'thread'
    ) {
      return parseOnMainThreadExpr(this);
    }

    if (tok.value === 'schedule') {
      return parseScheduleExpr(this);
    }

    if (tok.value === 'listen') {
      return parseListenExpr(this);
    }

    if (tok.value === 'item') {
      const saved = this.pos;
      this._advance();
      try {
        const idx = this._parseUnary();
        this._expect(TokenType.WORD, 'of');
        const obj = this._parsePrimary();
        return new IndexExpr(obj, idx, tok.line, tok.column);
      } catch {
        this.pos = saved;
      }
    }

    if (tok.value === 'dictionary') {
      this._advance();
      this._match(TokenType.WORD, 'of');
      const pairs = [];
      while (this._check(TokenType.WORD)) {
        const key = this._advance().value;
        if (!this._match(TokenType.WORD, 'is')) break;
        const val = this._parsePrimary();
        pairs.push({ key, value: val });
        if (!this._match(TokenType.WORD, 'and')) break;
      }
      return new DictLiteralExpr(pairs, tok.line, tok.column);
    }

    // Function/verb call: `name(arg1, arg2, ...)` using the canonical verb name.
    if (this._peek(1)?.type === TokenType.LPAREN) {
      return this._parseCallPrimary();
    }

    const wordTok = this._advance();

    if (this._check(TokenType.POSSESSIVE)) {
      this._advance();
      const propTok = this._expect(TokenType.WORD);
      this._assertVarName(wordTok.value, wordTok);
      return new PropertyAccessExpr(wordTok.value, propTok.value, wordTok.line, wordTok.column);
    }

    if (this._check(TokenType.WORD, 'of')) {
      this._advance();
      const obj = this._parsePrimary();
      return new OfPropertyExpr(wordTok.value, obj, wordTok.line, wordTok.column);
    }

    this._assertVarName(wordTok.value, wordTok);
    return new VariableExpr(wordTok.value, wordTok.line, wordTok.column);
  }

  /** Parse `name(arg1, arg2, ...)`; `filter` keeps its condition unevaluated. */
  _parseCallPrimary() {
    const nameTok = this._advance();
    this._expect(TokenType.LPAREN);
    const args = [];
    if (!this._check(TokenType.RPAREN)) {
      args.push(this.parseExpression());
      while (this._match(TokenType.COMMA)) {
        args.push(this.parseExpression());
      }
    }
    this._expect(TokenType.RPAREN);
    if (nameTok.value === 'filter') {
      if (args.length !== 2) {
        throw new SyntaxError(
          'filter expects two arguments: filter(list, condition)',
          nameTok.line,
          nameTok.column
        );
      }
      return new FilterExpr(args[0], args[1], nameTok.line, nameTok.column);
    }
    return new CallExpr(nameTok.value, args, nameTok.line, nameTok.column);
  }

  /**
   * Parse a parenthesized expression for grouping.
   */
  _parseParenExpr() {
    return parseParenExpr(this);
  }

  /**
   * `the number`, `the active admin`, `the name of X`,
   * `the client's name`. Returns null if this `the` belongs to another form
   * (output of, parsed json, ...).
   */
  _tryParseTheRef() {
    return parseTheReference(this);
  }
}
