/**
 * parser/Output.js - print and result statements.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { SyntaxError } from '../core/Errors.js';
import { PrintStmt, ResultStmt, CorefExpr, LiteralExpr, BinaryOpExpr } from './AST.js';

/**
 * `print expr.` or `print expr followed by expr.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parsePrint(parser) {
  parser._skipNoise();
  const printTok = parser._matchKw('print');
  if (!printTok) return null;

  parser._skipNoise();
  if (parser._atStmtEnd() || parser._current().type === TokenType.DEDENT) {
    parser._expectEnd();
    return new PrintStmt(
      new CorefExpr('it', ['it'], printTok.line, printTok.column),
      printTok.line,
      printTok.column
    );
  }
  const parts = [parser.parseExpression({ stopAtAnd: true })];
  let pendingError = null;
  while (!parser._atStmtEnd() && parser._current().type !== TokenType.DEDENT) {
    const comma = parser._match(TokenType.COMMA);
    const and = parser._match(TokenType.WORD, 'and');
    if (!comma && !and) break;
    parser._skipNoise();
    if (parser._atStmtEnd() || parser._current().type === TokenType.DEDENT) break;
    const saved = parser.pos;
    try {
      const next = parser.parseExpression({ stopAtAnd: true });
      if (!next) break;
      const space = new LiteralExpr('text', ' ', printTok.line, printTok.column);
      const joined = new BinaryOpExpr(
        parts[parts.length - 1],
        'followed_by',
        space,
        printTok.line,
        printTok.column
      );
      parts[parts.length - 1] = new BinaryOpExpr(
        joined,
        'followed_by',
        next,
        printTok.line,
        printTok.column
      );
    } catch (e) {
      parser.pos = saved;
      if (e instanceof SyntaxError) e.committed = true;
      pendingError = e;
      break;
    }
  }
  try {
    parser._expectEnd();
  } catch (e) {
    // Report the real parse error rather than a generic leftover token.
    if (pendingError) throw pendingError;
    throw e;
  }

  return new PrintStmt(parts[0], printTok.line, printTok.column);
}

/**
 * `return expr.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseResult(parser) {
  const resultTok = parser._matchKw('return');
  if (!resultTok) return null;
  const value = parser.parseExpression();
  parser._expectEnd();
  return new ResultStmt(value, resultTok.line, resultTok.column);
}
