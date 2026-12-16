/**
 * parser/Tokens.js - the token-stream primitives shared by every parser module.
 *
 * `Parser` extends `TokenStream`, so all statement and expression modules can
 * keep calling `parser._current()`, `parser._expect(...)`, and friends.
 */

import { TokenType, isSmallVariableName, smallVariableHint } from '../lexer/Token.js';
import { NOISE, BODY_STARTERS, ROLE_FILLERS } from '../core/Vocabulary.js';
import { SyntaxError } from '../core/Errors.js';
import { SequenceStmt } from './AST.js';

export class TokenStream {
  /** @returns {import('../lexer/Token.js').Token} */
  _current() {
    return this.pos < this.tokens.length
      ? this.tokens[this.pos]
      : this.tokens[this.tokens.length - 1];
  }

  _peek(offset = 0) {
    const idx = this.pos + offset;
    return idx < this.tokens.length ? this.tokens[idx] : null;
  }

  _advance() {
    const tok = this._current();
    if (this.pos < this.tokens.length) this.pos++;
    return tok;
  }

  /** Check if current token matches type and optional exact value */
  _check(type, value = null) {
    const tok = this._current();
    if (tok.type !== type) return false;
    if (value !== null && tok.value !== value) return false;
    return true;
  }

  /** Match and consume if current token matches; otherwise error */
  _expect(type, value = null) {
    if (!this._check(type, value)) {
      const tok = this._current();
      const expected = value ? `${type}("${value}")` : type;
      throw new SyntaxError(
        `Expected ${expected} but got ${tok.type}("${tok.value}")`,
        tok.line,
        tok.column
      );
    }
    return this._advance();
  }

  /** Match and consume if current token matches; otherwise return null */
  _match(type, value = null) {
    if (this._check(type, value)) {
      return this._advance();
    }
    return null;
  }

  /**
   * Variables must start with a lowercase letter (`score`, `myScore`, `my-score`).
   * Multi-word alias phrases (`current client`) are not variable identifiers.
   * Throws a committed SyntaxError so statement-pattern backtracking does not swallow it.
   */
  _assertVarName(name, tok) {
    if (!name || name.includes(' ')) return;
    if (ROLE_FILLERS.has(name)) {
      const roleErr = new SyntaxError(
        `"${name}" is a role word and cannot be used as a variable name`,
        tok.line,
        tok.column
      );
      roleErr.committed = true;
      throw roleErr;
    }
    if (isSmallVariableName(name)) return;
    const err = new SyntaxError(
      `Variable names start with a lowercase letter (use "${smallVariableHint(name)}")`,
      tok.line,
      tok.column
    );
    err.committed = true;
    throw err;
  }

  /**
   * Statement/clause keyword: exact lowercase match (`print`, never `Print`).
   * A capitalized spelling of a keyword gets a committed, helpful error.
   */
  _matchKw(canonical) {
    const tok = this._current();
    if (tok.type !== TokenType.WORD) return null;
    if (tok.value !== canonical) {
      if (tok.value.toLowerCase() === canonical) {
        const err = new SyntaxError(
          `Keywords are lowercase and case-sensitive (use "${canonical}")`,
          tok.line,
          tok.column
        );
        err.committed = true;
        throw err;
      }
      return null;
    }
    return this._advance();
  }

  /** Skip noise words and articles without consuming structural tokens */
  _skipNoise() {
    while (this._current().type === TokenType.WORD && NOISE.has(this._current().value)) {
      this._advance();
    }
  }

  _isBodyStarter() {
    if (!this._check(TokenType.WORD)) return false;
    return BODY_STARTERS.has(this._current().value);
  }

  /** `catch` or the same-line `and catch` ends a try body. */
  _isCatchBoundary() {
    if (this._check(TokenType.WORD, 'catch')) return true;
    if (this._check(TokenType.WORD, 'and')) {
      const next = this._peek(1);
      return !!(next && next.type === TokenType.WORD && next.value === 'catch');
    }
    return false;
  }

  _atStmtEnd() {
    return this._atLexicalEnd() || this._isBodyStarter() || this._isCatchBoundary();
  }

  _atLexicalEnd() {
    const t = this._current().type;
    return (
      t === TokenType.PERIOD ||
      t === TokenType.NEWLINE ||
      t === TokenType.DEDENT ||
      t === TokenType.EOF ||
      t === TokenType.RPAREN
    );
  }

  /** Sentence terminator: period, end of line / block, or the next statement. */
  _expectEnd() {
    if (this._check(TokenType.PERIOD)) {
      this._advance();
      return;
    }
    if (this.pos > 0 && this.tokens[this.pos - 1]?.type === TokenType.DEDENT) return;
    if (this._atStmtEnd()) return;
    const tok = this._current();
    throw new SyntaxError(`Expected "." but got ${tok.type}("${tok.value}")`, tok.line, tok.column);
  }

  _flattenStmt(stmt, out) {
    if (stmt instanceof SequenceStmt) {
      for (const s of stmt.statements) this._flattenStmt(s, out);
    } else if (stmt) {
      out.push(stmt);
    }
  }
}
