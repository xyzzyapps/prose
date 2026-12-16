/**
 * parser/StateForms.js - declarations, mixed set mutations, and assignment targets.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { isTypeName } from '../core/Vocabulary.js';
import { SyntaxError } from '../core/Errors.js';
import { VariableDeclaration, LiteralExpr, MutationStmt } from './AST.js';

/**
 * `a type named varName exists.` or `a text named x exists as follows until TERM`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseVariableDecl(parser) {
  const saved = parser.pos;
  parser._matchKw('a') || parser._matchKw('an');

  const typeTok = parser._current();
  if (typeTok.type !== TokenType.WORD) {
    parser.pos = saved;
    return null;
  }

  // Consume the type word
  parser._advance();
  // "named" is optional. Do not skipNoise here - a variable may be named `a`.
  parser._match(TokenType.WORD, 'named');
  if (!parser._check(TokenType.WORD)) {
    parser.pos = saved;
    return null;
  }
  const nameTok = parser._advance();
  if (!parser._match(TokenType.WORD, 'exists')) {
    parser.pos = saved;
    return null;
  }
  if (!isTypeName(typeTok.value)) {
    const err = new SyntaxError(
      `"${typeTok.value}" is not a type. Write types in lowercase: a person named ada exists`,
      typeTok.line,
      typeTok.column
    );
    err.committed = true;
    throw err;
  }
  parser._assertVarName(nameTok.value, nameTok);

  // Check for heredoc initializer
  if (parser._check(TokenType.HEREDOC)) {
    const heredocTok = parser._advance();
    const decl = new VariableDeclaration(
      typeTok.value,
      nameTok.value,
      typeTok.line,
      typeTok.column
    );
    decl._heredocValue = new LiteralExpr(
      'heredoc',
      heredocTok.value,
      heredocTok.line,
      heredocTok.column
    );
    return decl;
  }

  parser._expectEnd();
  return new VariableDeclaration(typeTok.value, nameTok.value, typeTok.line, typeTok.column);
}

/**
 * Parse `the current client's balance` or `x` or `alice's age`.
 * Leaves the stream at `is` / `to` / `by` on success.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseAssignTarget(parser) {
  const saved = parser.pos;
  const words = [];
  const peekIsBinder = () => {
    const p = parser._peek(1);
    if (!p) return false;
    if (p.type === TokenType.POSSESSIVE) return true;
    if (p.type === TokenType.WORD && ['to', 'by'].includes(p.value)) return true;
    return false;
  };
  let usedThe = false;
  if (parser._check(TokenType.WORD, 'the') && !peekIsBinder()) {
    parser._advance();
    usedThe = true;
  } else if (parser._check(TokenType.WORD, 'a') && !peekIsBinder()) parser._advance();
  else if (parser._check(TokenType.WORD, 'an') && !peekIsBinder()) parser._advance();

  while (parser._check(TokenType.WORD)) {
    const w = parser._current().value;
    if (w === 'to' || w === 'by' || w === 'at') break;
    words.push(parser._advance().value);
    if (parser._check(TokenType.POSSESSIVE)) {
      parser._advance();
      const prop = parser._expect(TokenType.WORD).value;
      return { entity: words.join(' '), target: prop, indexExpr: null, usedThe };
    }
  }

  if (words.length === 1 && parser._check(TokenType.LBRACKET)) {
    parser._advance();
    const idx = parser.parseExpression();
    parser._expect(TokenType.RBRACKET);
    return { entity: null, target: words[0], indexExpr: idx, usedThe: false };
  }
  if (words.length === 1 && parser._check(TokenType.WORD, 'at')) {
    parser._advance();
    const idx = parser._parseUnary();
    return { entity: null, target: words[0], indexExpr: idx, usedThe: false };
  }

  if (
    words.length >= 1 &&
    (parser._check(TokenType.HEREDOC) ||
      (parser._check(TokenType.WORD) && ['to', 'by'].includes(parser._current().value)))
  ) {
    return { entity: null, target: words.join(' '), indexExpr: null, usedThe: false };
  }

  parser.pos = saved;
  return null;
}

/**
 * `increase/lower/set target by/to expr.`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseMutation(parser) {
  parser._skipNoise();
  const opTok = parser._current();
  if (opTok.type !== TokenType.WORD) return null;

  const opLower = opTok.value;
  const operation =
    opLower === 'increase'
      ? 'increase'
      : opLower === 'lower' || opLower === 'decrease'
        ? 'decrease'
        : opLower === 'set'
          ? 'set'
          : null;
  if (!operation) return null;

  parser._advance(); // consume operation word

  const dest = parseAssignTarget(parser);
  if (!dest) return null;
  if (dest.entity) {
    if (!dest.usedThe) parser._assertVarName(dest.entity, opTok);
  } else {
    parser._assertVarName(dest.target, opTok);
  }
  const entity = dest.entity;
  const target = dest.target;

  parser._skipNoise();

  // "by" or "to" depending on operation
  if (operation === 'set') {
    parser._expect(TokenType.WORD, 'to');
  } else {
    parser._expect(TokenType.WORD, 'by');
  }

  const value = parser.parseExpression();
  parser._expectEnd();

  return new MutationStmt(
    operation,
    entity,
    target,
    value,
    opTok.line,
    opTok.column,
    dest.indexExpr || null
  );
}
