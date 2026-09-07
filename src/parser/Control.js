/**
 * parser/Control.js - loops, watchers, and timed block headers.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { ForEveryStmt, RangeForStmt, WheneverStmt, AfterStmt, EveryStmt } from './AST.js';

/**
 * `for every var in collection: [block]`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseForEvery(parser) {
  parser._skipNoise();
  if (parser._matchKw('for-every')) {
    /* kebab */
  } else {
    if (!parser._matchKw('for')) return null;
    parser._skipNoise();
    if (!parser._matchKw('every')) return null;
  }
  const varTok = parser._expect(TokenType.WORD);
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'in');
  const collTok = parser._expect(TokenType.WORD);
  parser._assertVarName(varTok.value, varTok);
  parser._assertVarName(collTok.value, collTok);
  const body = parser.consumeBlock();

  return new ForEveryStmt(varTok.value, collTok.value, body, varTok.line, varTok.column);
}

/**
 * `for every number from X to Y:`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseRangeFor(parser) {
  parser._skipNoise();
  let forTok = parser._matchKw('for-every');
  if (!forTok) {
    forTok = parser._matchKw('for');
    if (!forTok) return null;
    parser._skipNoise();
    if (!parser._matchKw('every')) return null;
  }

  parser._expect(TokenType.WORD); // type name (number)
  const savedPos = parser.pos;
  parser._skipNoise();
  if (!parser._match(TokenType.WORD, 'from')) {
    parser.pos = savedPos;
    return null; // not a range for, might be a regular "for every x in y"
  }
  const fromExpr = parser.parseExpression();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');
  const toExpr = parser.parseExpression();
  const body = parser.consumeBlock();

  // Use a variable name like "index" or the type name
  return new RangeForStmt('_index', fromExpr, toExpr, body, forTok.line, forTok.column);
}

/**
 * `whenever entity's prop changes: [block]`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWhenever(parser) {
  const wheneverTok = parser._matchKw('whenever');
  if (!wheneverTok) return null;

  const entityTok = parser._expect(TokenType.WORD);
  parser._assertVarName(entityTok.value, entityTok);
  let propertyName = null;

  if (parser._check(TokenType.POSSESSIVE)) {
    parser._advance(); // consume 's
    propertyName = parser._expect(TokenType.WORD).value;
  }
  // else: plain variable watch - propertyName stays null

  parser._skipNoise();
  if (parser._check(TokenType.WORD, 'changes')) {
    parser._advance();
  }

  const body = parser.consumeBlock();

  return new WheneverStmt(
    entityTok.value,
    propertyName,
    body,
    wheneverTok.line,
    wheneverTok.column
  );
}

/**
 * `after N seconds: ...`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseAfter(parser) {
  const afterTok = parser._matchKw('after');
  if (!afterTok) return null;
  const secExpr = parser.parseExpression();
  parser._skipNoise();
  parser._match(TokenType.WORD, 'second');
  parser._match(TokenType.WORD, 'seconds');
  const body = parser.consumeBlock();
  return new AfterStmt(secExpr, body, afterTok.line, afterTok.column);
}

/**
 * `every N seconds: ...`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseEvery(parser) {
  const everyTok = parser._matchKw('every');
  if (!everyTok) return null;
  const secExpr = parser.parseExpression();
  parser._skipNoise();
  parser._match(TokenType.WORD, 'second');
  parser._match(TokenType.WORD, 'seconds');
  const body = parser.consumeBlock();
  return new EveryStmt(secExpr, body, everyTok.line, everyTok.column);
}
