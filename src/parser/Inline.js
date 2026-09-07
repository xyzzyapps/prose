/**
 * parser/Inline.js - expression statements, grouping, and `then`/`|` helpers.
 *
 * Parentheses are grouping only; they are no longer statement side-notes.
 */

import { TokenType } from '../lexer/Token.js';
import { ExpressionStmt } from './AST.js';
import { isVerbWord } from './VerbCalls.js';

/**
 * Bare expression used as a statement (`greet(ada).`).
 * @param {import('./Parser.js').Parser} parser
 */
export function parseExpressionStmt(parser) {
  const tok = parser._current();
  if (
    tok.type === TokenType.EOF ||
    tok.type === TokenType.NEWLINE ||
    tok.type === TokenType.DEDENT ||
    tok.type === TokenType.PERIOD
  ) {
    return null;
  }
  const expr = parser.parseExpression();
  if (!expr) return null;
  parser._expectEnd();
  return new ExpressionStmt(expr, expr.line, expr.column);
}

/**
 * Is the current token `then` or `|` followed by a verb word?
 * @param {import('./Parser.js').Parser} parser
 */
export function isThenOp(parser) {
  if (parser._check(TokenType.WORD, 'then')) {
    const n = parser._peek(1);
    return !!(n && n.type === TokenType.WORD && isVerbWord(n.value));
  }
  if (parser._check(TokenType.OPERATOR, '|')) {
    const n = parser._peek(1);
    return !!(n && n.type === TokenType.WORD && isVerbWord(n.value));
  }
  return false;
}

/**
 * Parse a parenthesized expression for grouping.
 * @param {import('./Parser.js').Parser} parser
 * @returns {import('./AST.js').Expr}
 */
export function parseParenExpr(parser) {
  parser._expect(TokenType.LPAREN);
  const expr = parser.parseExpression();
  parser._expect(TokenType.RPAREN);
  return expr;
}
