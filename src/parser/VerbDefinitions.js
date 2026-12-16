/**
 * parser/VerbDefinitions.js - `to greet a person` verb headers.
 *
 * Extracted from Parser.js. Slots are types, not parameter names.
 */

import { TokenType } from '../lexer/Token.js';
import { ROLE_FILLERS, BODY_STARTERS, NOISE, isTypeName } from '../core/Vocabulary.js';
import { SyntaxError } from '../core/Errors.js';
import { VerbDefinition } from './AST.js';

/** Grammar words that cannot be used as taught verb names. */
export const RESERVED_VERB_NAMES = new Set([
  ...BODY_STARTERS,
  ...NOISE,
  ...ROLE_FILLERS,
  'is',
  'and',
  'or',
  'not',
  'true',
  'false',
  'then',
  'where',
  'given',
  'await',
  'start',
  'schedule',
  'listen',
  'finally',
]);

/**
 * `to greet a person` / `to charge a client using an amount`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseVerbDefinition(parser) {
  parser._skipNoise();
  const toTok = parser._matchKw('to');
  if (!toTok) return null;

  const verbNameTok = parser._current();
  const verbName = parser._takeVerbName();
  if (!verbName) {
    throw new SyntaxError(
      'Verb names are lowercase single words (to greet ..., to is-divisible-by ...)',
      verbNameTok.line,
      verbNameTok.column
    );
  }
  if (RESERVED_VERB_NAMES.has(verbName)) {
    throw new SyntaxError(
      `"${verbName}" is a keyword and cannot be used as a verb name`,
      verbNameTok.line,
      verbNameTok.column
    );
  }

  const slots = parseVerbSlots(parser);
  const params = slots.map((s) => s.type);
  const body = parser.consumeBlock();

  return new VerbDefinition(verbName, params, body, toTok.line, toTok.column, slots);
}

/**
 * Parse verb/closure slot declarations: first positional type, then distinct
 * role labels with types. Stops at a newline, block opener, or body keyword.
 * @param {import('./Parser.js').Parser} parser
 * @returns {{ role: string|null, type: string }[]}
 */
export function parseVerbSlots(parser) {
  const slots = [];
  let first = true;
  const seenRoles = new Set();
  while (parser.pos < parser.tokens.length && parser._current().type === TokenType.WORD) {
    const w = parser._current().value;
    if (parser._isBodyStarter() && !ROLE_FILLERS.has(w)) break;

    if (ROLE_FILLERS.has(w)) {
      if (first) {
        const err = new SyntaxError(
          'The first slot is positional and cannot have a role label',
          parser._current().line,
          parser._current().column
        );
        err.committed = true;
        throw err;
      }
      const roleTok = parser._advance();
      if (seenRoles.has(roleTok.value)) {
        const err = new SyntaxError(
          `Role "${roleTok.value}" was declared twice`,
          roleTok.line,
          roleTok.column
        );
        err.committed = true;
        throw err;
      }
      seenRoles.add(roleTok.value);
      parser._match(TokenType.WORD, 'a');
      parser._match(TokenType.WORD, 'an');
      parser._match(TokenType.WORD, 'the');
      if (!parser._check(TokenType.WORD)) {
        const err = new SyntaxError(
          `Role "${roleTok.value}" expects a type`,
          roleTok.line,
          roleTok.column
        );
        err.committed = true;
        throw err;
      }
      const typeTok = parser._advance();
      if (!isTypeName(typeTok.value)) {
        throw new SyntaxError(
          `"${typeTok.value}" is not a type. Teach verbs with lowercase types: to greet a person`,
          typeTok.line,
          typeTok.column
        );
      }
      slots.push({ role: roleTok.value, type: typeTok.value });
      first = false;
      continue;
    }

    if (w === 'a' || w === 'an' || w === 'the') {
      parser._advance();
      continue;
    }
    if (first) {
      const typeTok = parser._advance();
      if (!isTypeName(typeTok.value)) {
        throw new SyntaxError(
          `"${typeTok.value}" is not a type. Use to greet a person and refer to the person in the body.`,
          typeTok.line,
          typeTok.column
        );
      }
      slots.push({ role: null, type: typeTok.value });
      first = false;
      continue;
    }
    const err = new SyntaxError(
      'Every slot after the first needs a role label (using, with, from, to, ...)',
      parser._current().line,
      parser._current().column
    );
    err.committed = true;
    throw err;
  }
  return slots;
}
