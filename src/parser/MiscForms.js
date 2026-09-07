/**
 * parser/MiscForms.js - alias, keep, with, using, include, try, and execute.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { PHRASE_STOP } from '../core/Vocabulary.js';
import { SyntaxError } from '../core/Errors.js';
import {
  AliasStmt,
  KeepStmt,
  WithStmt,
  UsingStmt,
  IncludeStmt,
  TryStmt,
  ExecuteStmt,
} from './AST.js';

/**
 * `call TARGET the Alias Phrase`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseAliasCall(parser) {
  const callTok = parser._matchKw('call');
  if (!callTok) return null;
  const targetExpr = parser.parseExpression();
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  const words = [];
  while (parser._check(TokenType.WORD) && !PHRASE_STOP.has(parser._current().value)) {
    words.push(parser._advance().value);
  }
  parser._expectEnd();
  if (words.length === 0) return null;
  return new AliasStmt(targetExpr, words, callTok.line, callTok.column);
}

/**
 * `keep SOURCE where CONDITION.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseKeepStmt(parser) {
  const keepTok = parser._matchKw('keep');
  if (!keepTok) return null;
  const sourceExpr = parser._parsePrimary();
  parser._skipNoise();
  if (!parser._match(TokenType.WORD, 'filtered-by') && !parser._match(TokenType.WORD, 'where')) {
    throw new SyntaxError('Expected filtered-by', keepTok.line, keepTok.column);
  }
  const condition = parser.parseExpression({ stopAtThen: true });
  parser._expectEnd();
  return new KeepStmt(sourceExpr, condition, keepTok.line, keepTok.column);
}

/**
 * `with TARGET then: ...`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWithStmt(parser) {
  const withTok = parser._matchKw('with');
  if (!withTok) return null;
  const targetExpr = parser.parseExpression();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'then');
  const body = parser.consumeBlock();
  return new WithStmt(targetExpr, body, withTok.line, withTok.column);
}

/**
 * `using [verbName] parse { dslContent }`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseUsing(parser) {
  parser._skipNoise();
  const usingTok = parser._matchKw('using');
  if (!usingTok) return null;

  const verbTok = parser._expect(TokenType.WORD);
  const verbName = verbTok.value;

  // Skip "parse" or "process" or "handle" etc.
  parser._skipNoise();
  if (parser._check(TokenType.WORD)) {
    const actionWord = parser._current().value;
    if (
      actionWord === 'parse' ||
      actionWord === 'process' ||
      actionWord === 'handle' ||
      actionWord === 'with'
    ) {
      parser._advance();
    }
  }

  // Expect brace block
  const braceTok = parser._current();
  if (braceTok.type !== TokenType.BRACEBLOCK) {
    throw new SyntaxError(
      `Expected { ... } block after "using ${verbName}", got ${braceTok.type}`,
      braceTok.line,
      braceTok.column
    );
  }
  parser._advance(); // consume BRACEBLOCK

  return new UsingStmt(verbName, braceTok.value, usingTok.line, usingTok.column);
}

/**
 * `include "file.prose".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseInclude(parser) {
  parser._skipNoise();
  const inclTok = parser._matchKw('include');
  if (!inclTok) return null;
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new IncludeStmt(pathExpr, inclTok.line, inclTok.column);
}

/**
 * `try: ... catch: ...` or `try: ... catch the error: ...`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseTry(parser) {
  const tryTok = parser._matchKw('try');
  if (!tryTok) return null;

  const tryBlock = parser.consumeBlock();

  // Skip NEWLINEs before catch
  while (parser._check(TokenType.NEWLINE)) parser._advance();

  // Same-line form: `try stmt and catch ... stmt.` (the conjunction is optional).
  if (
    parser._check(TokenType.WORD, 'and') &&
    parser._peek(1)?.type === TokenType.WORD &&
    parser._peek(1).value === 'catch'
  ) {
    parser._advance();
  }

  if (!parser._matchKw('catch')) {
    throw new SyntaxError('Expected "catch" after try block', tryTok.line, tryTok.column);
  }

  // Optional: "the error" or "the error into err"
  // Don't _skipNoise here - "the" could be the next word
  let errorVar = null;
  if (parser._match(TokenType.WORD, 'the')) {
    parser._match(TokenType.WORD, 'error');
    if (parser._match(TokenType.WORD, 'into')) {
      const errTok = parser._expect(TokenType.WORD);
      parser._assertVarName(errTok.value, errTok);
      errorVar = errTok.value;
    }
  }

  const catchBlock = parser.consumeBlock();

  return new TryStmt(tryBlock, catchBlock, errorVar, tryTok.line, tryTok.column);
}

/**
 * `execute the text inside varName.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseExecute(parser) {
  parser._skipNoise();
  if (!parser._matchKw('execute')) return null;
  parser._skipNoise(); // skip articles like "the"
  // Explicitly consume "the", "text", "inside" if present
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'text');
  parser._match(TokenType.WORD, 'inside');
  const varTok = parser._expect(TokenType.WORD);
  parser._assertVarName(varTok.value, varTok);
  parser._expectEnd();
  return new ExecuteStmt(varTok.value, varTok.line, varTok.column);
}
