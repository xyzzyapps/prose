/**
 * parser/Phrases.js - `the ...` noun-phrase coreference parsing.
 *
 * Extracted from Parser.js. Takes the parser so it can consume tokens and
 * build AST nodes.
 */

import { TokenType } from '../lexer/Token.js';
import { ROLE_FILLERS, PHRASE_STOP } from '../core/Vocabulary.js';
import { CorefExpr, OfPropertyExpr } from './AST.js';

/**
 * `the number`, `the nearest number`, `the active admin`, `the name of X`,
 * `the client's name`. Returns null if this `the` belongs to another form
 * (output of, parsed json, ...).
 * @param {import('./Parser.js').Parser} parser
 */
export function parseTheReference(parser) {
  const saved = parser.pos;
  const theTok = parser._advance(); // consume "the"

  // the nearest number / the number. `the number` is also the type slot in a
  // taught verb; scope resolution decides if a local slot exists.
  if (parser._check(TokenType.WORD, 'nearest')) {
    parser._advance();
    parser._match(TokenType.WORD, 'number');
    return new CorefExpr('number', ['nearest', 'number'], theTok.line, theTok.column);
  }
  if (
    parser._check(TokenType.WORD, 'number') &&
    !(parser._peek(1)?.type === TokenType.WORD && parser._peek(1).value === 'of')
  ) {
    parser._advance();
    return new CorefExpr('number', ['number'], theTok.line, theTok.column);
  }

  // `the using amount` / `the from account` - role + type slot reference.
  if (parser._check(TokenType.WORD) && ROLE_FILLERS.has(parser._current().value)) {
    const roleWords = [parser._advance().value];
    while (parser._check(TokenType.WORD) && !PHRASE_STOP.has(parser._current().value)) {
      roleWords.push(parser._advance().value);
      if (parser._check(TokenType.POSSESSIVE)) {
        parser._advance();
        const prop = parser._expect(TokenType.WORD).value;
        const obj = new CorefExpr('role', roleWords, theTok.line, theTok.column);
        return new OfPropertyExpr(prop, obj, theTok.line, theTok.column);
      }
    }
    return new CorefExpr('role', roleWords, theTok.line, theTok.column);
  }

  const words = [];
  while (parser._check(TokenType.WORD) && !PHRASE_STOP.has(parser._current().value)) {
    words.push(parser._advance().value);
    if (parser._check(TokenType.POSSESSIVE)) {
      parser._advance();
      const prop = parser._expect(TokenType.WORD).value;
      const obj = new CorefExpr('phrase', words, theTok.line, theTok.column);
      return new OfPropertyExpr(prop, obj, theTok.line, theTok.column);
    }
  }

  if (words.length === 0) {
    parser.pos = saved;
    return null;
  }

  // `the name of X` - property access with a leading article
  if (words.length === 1 && parser._check(TokenType.WORD, 'of')) {
    parser._advance();
    const obj = parser._parsePrimary();
    return new OfPropertyExpr(words[0], obj, theTok.line, theTok.column);
  }

  return new CorefExpr('phrase', words, theTok.line, theTok.column);
}
