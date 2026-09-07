/**
 * parser/SimpleStatements.js - small, self-contained statement forms.
 *
 * Extracted from Parser.js: numbered items, break/continue, optional `end`,
 * labels, jumps, and bare shell commands.
 */

import { TokenType } from '../lexer/Token.js';
import { SyntaxError } from '../core/Errors.js';
import {
  LabelStmt,
  JumpStmt,
  BreakStmt,
  ContinueStmt,
  NopStmt,
  SequenceStmt,
  ShellStmt,
  LiteralExpr,
} from './AST.js';

/**
 * `1. print "hello"` - the number becomes a goto label.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseNumberedItem(parser) {
  if (!parser._check(TokenType.NUMBER)) return null;
  const numTok = parser._advance();
  parser._match(TokenType.PERIOD);
  while (parser._check(TokenType.BULLET)) parser._advance();
  if (parser._atStmtEnd() && !parser._isBodyStarter()) {
    return new LabelStmt(String(numTok.value), numTok.line, numTok.column);
  }
  const inner = parser.parseStatement();
  return new SequenceStmt(
    [new LabelStmt(String(numTok.value), numTok.line, numTok.column), inner],
    numTok.line,
    numTok.column
  );
}

/**
 * `break` / `continue`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseBreakContinue(parser) {
  const br = parser._matchKw('break');
  if (br) {
    parser._expectEnd();
    return new BreakStmt(br.line, br.column);
  }
  const c = parser._matchKw('continue');
  if (c) {
    parser._expectEnd();
    return new ContinueStmt(c.line, c.column);
  }
  return null;
}

/**
 * Optional `end` after a block.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseNopEnd(parser) {
  const tok = parser._matchKw('end');
  if (!tok) return null;
  parser._expectEnd();
  return new NopStmt(tok.line, tok.column);
}

/**
 * `label "name".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseLabel(parser) {
  parser._skipNoise();
  if (!parser._matchKw('label')) return null;
  const textTok = parser._expect(TokenType.TEXT);
  parser._expectEnd();
  return new LabelStmt(textTok.value, textTok.line, textTok.column);
}

/**
 * `jump to the label "name".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseJump(parser) {
  parser._skipNoise();
  const jumpTok = parser._matchKw('jump');
  if (!jumpTok) return null;
  parser._skipNoise(); // skip "to the"
  while (parser._check(TokenType.WORD) && parser._current().value !== 'label') {
    parser._advance(); // skip noise words
  }
  parser._match(TokenType.WORD, 'label'); // consume "label"
  let name;
  if (parser._check(TokenType.TEXT)) name = parser._advance().value;
  else if (parser._check(TokenType.NUMBER)) name = String(parser._advance().value);
  else if (parser._check(TokenType.WORD)) name = parser._advance().value;
  else {
    const tok = parser._current();
    throw new SyntaxError(`Expected label name, got ${tok.type}`, tok.line, tok.column);
  }
  parser._expectEnd();
  return new JumpStmt(name, jumpTok.line, jumpTok.column);
}

/**
 * Standalone backtick command: run and print.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseBareCommand(parser) {
  if (!parser._check(TokenType.COMMAND)) return null;
  const tok = parser._advance();
  parser._expectEnd();
  return new ShellStmt(
    new LiteralExpr('text', tok.value, tok.line, tok.column),
    tok.line,
    tok.column
  );
}
