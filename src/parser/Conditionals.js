/**
 * parser/Conditionals.js - `if` / `otherwise` / `while` headers and blocks.
 *
 * Extracted from Parser.js. Takes the parser so it can match keywords and
 * consume indented blocks.
 */

import { TokenType } from '../lexer/Token.js';
import { IfStmt, WhileStmt } from './AST.js';

/**
 * `if expr: [block] (otherwise: [block])? (otherwise if expr: [block])*`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseIf(parser) {
  const ifTok = parser._matchKw('if');
  if (!ifTok) return null;

  // Don't _skipNoise here - the condition may start with a variable named "a"
  const condition = parser.parseExpression();
  const thenBlock = parser.consumeBlock();

  let elseBlock = [];
  const elseIfs = [];

  // Check for "otherwise:" or "otherwise if:"
  while (true) {
    const savedPos = parser.pos;
    while (parser._check(TokenType.NEWLINE)) parser._advance();
    parser._skipNoise();

    if (parser._matchKw('otherwise-if')) {
      parser._skipNoise();
      const elifCond = parser.parseExpression();
      const elifBlock = parser.consumeBlock();
      elseIfs.push({ condition: elifCond, body: elifBlock });
      continue;
    }
    if (!parser._matchKw('otherwise')) {
      parser.pos = savedPos;
      break;
    }

    // Check if it's "otherwise if condition:"
    parser._skipNoise();
    if (parser._matchKw('if')) {
      parser._skipNoise();
      const elifCond = parser.parseExpression();
      const elifBlock = parser.consumeBlock();
      elseIfs.push({ condition: elifCond, body: elifBlock });
      // continue looking for more else-ifs or a final otherwise
    } else {
      // Plain "otherwise:" final else block
      elseBlock = parser.consumeBlock();
      break;
    }
  }

  return new IfStmt(condition, thenBlock, elseBlock, elseIfs, ifTok.line, ifTok.column);
}

/**
 * `while expr: [block]`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWhile(parser) {
  const whileTok = parser._matchKw('while');
  if (!whileTok) return null;
  const condition = parser.parseExpression();
  const body = parser.consumeBlock();

  return new WhileStmt(condition, body, whileTok.line, whileTok.column);
}
