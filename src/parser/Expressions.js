/**
 * parser/Expressions.js - unary and postfix expression parsing.
 *
 * Extracted from Parser.js. The binary operator chain and primary parser
 * still live on Parser.
 */

import { TokenType } from '../lexer/Token.js';
import {
  UnaryExpr,
  BinaryOpExpr,
  LiteralExpr,
  IndexExpr,
  FieldAccessExpr,
  AwaitExpr,
  StartExpr,
} from './AST.js';

/**
 * Prefix `not` / `!` / unary minus, then postfix.
 * @param {import('./Parser.js').Parser} parser
 * @param {object} [options]
 */
export function parseUnary(parser, options = {}) {
  if (parser._current().type === TokenType.OPERATOR && parser._current().value === '!') {
    const tok = parser._advance();
    return new UnaryExpr('not', parseUnary(parser, options), tok.line, tok.column);
  }
  if (parser._check(TokenType.WORD, 'not')) {
    const tok = parser._advance();
    return new UnaryExpr('not', parseUnary(parser, options), tok.line, tok.column);
  }
  if (parser._check(TokenType.WORD, 'await')) {
    const tok = parser._advance();
    return new AwaitExpr(parseUnary(parser, options), tok.line, tok.column);
  }
  if (parser._check(TokenType.WORD, 'start')) {
    const tok = parser._advance();
    return new StartExpr(parseUnary(parser, options), tok.line, tok.column);
  }
  if (parser._current().type === TokenType.OPERATOR && parser._current().value === '-') {
    const tok = parser._advance();
    const inner = parseUnary(parser, options);
    return new BinaryOpExpr(
      new LiteralExpr('number', '0', tok.line, tok.column),
      'minus',
      inner,
      tok.line,
      tok.column
    );
  }
  return parsePostfix(parser, options);
}

/**
 * Field, index, and `at` suffixes after a primary expression.
 * @param {import('./Parser.js').Parser} parser
 * @param {object} [options]
 */
export function parsePostfix(parser, options = {}) {
  let left = parser._parsePrimary();
  while (true) {
    if (parser._check(TokenType.LBRACKET)) {
      parser._advance();
      const idx = parser.parseExpression();
      parser._expect(TokenType.RBRACKET);
      left = new IndexExpr(left, idx, left.line, left.column);
      continue;
    }
    if (parser._check(TokenType.DOT)) {
      parser._advance();
      const field = parser._expect(TokenType.WORD);
      left = new FieldAccessExpr(left, field.value, left.line, left.column);
      continue;
    }
    // Verb-call args stop before filler `at` (`split "a/b" at "/"`).
    if (!options.stopAtAt && parser._check(TokenType.WORD, 'at')) {
      parser._advance();
      const idx = parseUnary(parser, options);
      left = new IndexExpr(left, idx, left.line, left.column);
      continue;
    }
    break;
  }
  return left;
}
