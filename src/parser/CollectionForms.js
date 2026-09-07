/**
 * parser/CollectionForms.js - dictionary and list update statements.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { NOISE } from '../core/Vocabulary.js';
import { DictionarySetStmt, ListAddStmt, QueryStmt } from './AST.js';

/**
 * `inside dictName, "key" maps to expr.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseDictionarySet(parser) {
  parser._skipNoise();
  if (!parser._matchKw('inside')) return null;

  const dictTok = parser._expect(TokenType.WORD);
  parser._assertVarName(dictTok.value, dictTok);
  parser._match(TokenType.COMMA); // optional comma

  // key can be TEXT or expression
  const key = parser.parseExpression();

  parser._skipNoise();
  parser._expect(TokenType.WORD, 'maps');
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');

  const value = parser.parseExpression();
  parser._expectEnd();

  return new DictionarySetStmt(dictTok.value, key, value, dictTok.line, dictTok.column);
}

/**
 * `listName contains item1, item2, and item3.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseListAdd(parser) {
  parser._skipNoise();
  const listTok = parser._current();
  if (listTok.type !== TokenType.WORD) return null;

  // Peek ahead for "contains"
  let peekPos = parser.pos + 1;
  while (
    peekPos < parser.tokens.length &&
    parser.tokens[peekPos].type === TokenType.WORD &&
    NOISE.has(parser.tokens[peekPos].value)
  ) {
    peekPos++;
  }
  if (peekPos >= parser.tokens.length || parser.tokens[peekPos].value !== 'contains') {
    return null;
  }

  parser._advance(); // consume list name
  parser._assertVarName(listTok.value, listTok);
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'contains');

  // read comma-separated items
  const items = [];
  items.push(parser.parseExpression());

  while (parser._match(TokenType.COMMA)) {
    parser._skipNoise();
    // The last item may be prefixed with "and"
    parser._match(TokenType.WORD, 'and');
    parser._skipNoise();
    items.push(parser.parseExpression());
  }

  parser._expectEnd();

  return new ListAddStmt(listTok.value, items, listTok.line, listTok.column);
}

/**
 * `find every Type in collection whose property is expr.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseQuery(parser) {
  parser._skipNoise();
  if (parser._matchKw('find-every')) {
    /* kebab */
  } else if (!parser._matchKw('find')) return null;

  parser._skipNoise();
  parser._match(TokenType.WORD, 'every');
  parser._matchKw('every');
  const typeTok = parser._expect(TokenType.WORD);
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'in');
  const collTok = parser._expect(TokenType.WORD);
  parser._assertVarName(collTok.value, collTok);
  parser._skipNoise();

  let propName;
  const cur = parser._current();
  if (cur.type === TokenType.WORD && cur.value.startsWith('with-')) {
    propName = cur.value.slice(5);
    parser._advance();
  } else {
    while (parser._current().type === TokenType.WORD && parser._current().value !== 'whose') {
      parser._advance();
    }
    parser._expect(TokenType.WORD, 'whose');
    propName = parser._expect(TokenType.WORD).value;
    parser._skipNoise();
    parser._match(TokenType.WORD, 'is');
  }

  const value = parser.parseExpression();
  parser._expectEnd();

  return new QueryStmt(typeTok.value, collTok.value, propName, value, typeTok.line, typeTok.column);
}
