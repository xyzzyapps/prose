/**
 * core/Vocabulary.js - Words shared by the lexer, parser, and interpreter.
 *
 * Prose is the single language surface. Hyphenated verb names are compounds of
 * ordinary lowercase words; their spaced spelling is matched through the
 * parse-time signature table.
 */

/** Fixed role words that label verb arguments. */
export const ROLE_FILLERS = new Set([
  'using',
  'with',
  'into',
  'from',
  'by',
  'as',
  'to',
  'at',
  'on',
]);

/** Bare anaphor words resolved by Discourse. */
export const ANAPHOR_WORDS = new Set(['it', 'there', 'here', 'those', 'others', '_']);

/** Articles are handled only in declarations and slot headers, not skipped globally. */
export const NOISE = new Set();

/** Words that continue a binary expression; a noun phrase stops before them. */
export const OPERATOR_WORDS = new Set([
  'is',
  'to',
  'by',
  'of',
  'then',
  'where',
  'and',
  'or',
  'followed',
  'plus',
  'minus',
  'times',
  'divided',
  'modulo',
  'greater',
  'less',
  'equal',
  'divisible',
]);

/** Words that end a `the ...` noun phrase. */
export const PHRASE_STOP = new Set([
  ...OPERATOR_WORDS,
  ...ROLE_FILLERS,
  'named',
  'exists',
  'maps',
  'contains',
  'print',
  'if',
  'while',
  'for',
  'call',
  'set',
  'keep',
  'end',
  'the',
  'a',
  'an',
]);

export const BUILTIN_TYPES = new Set(['number', 'text', 'list', 'dictionary', 'account', 'system']);

/**
 * Types are lowercase words: builtins (`number`, `text`, ...) or custom
 * lowercase names (`person`, `client`). A single-letter dummy is rejected.
 */
export function isTypeName(name) {
  if (!name) return false;
  if (BUILTIN_TYPES.has(name)) return true;
  return name.length >= 2 && name[0] === name[0].toLowerCase() && name[0] !== name[0].toUpperCase();
}

/** lowercase words that open a statement, so a header can omit `:`. */
export const BODY_STARTERS = new Set([
  'print',
  'if',
  'otherwise',
  'otherwise-if',
  'while',
  'for',
  'for-every',
  'to',
  'return',
  'set',
  'increase',
  'lower',
  'decrease',
  'label',
  'jump',
  'try',
  'catch',
  'keep',
  'call',
  'using',
  'include',
  'whenever',
  'after',
  'every',
  'read',
  'write',
  'delete',
  'make',
  'change',
  'copy',
  'rename',
  'touch',
  'append',
  'run',
  'execute',
  'break',
  'continue',
  'find',
  'find-every',
  'inside',
  'with',
  'end',
]);

/**
 * Built-in hyphenated verbs and their arity. Their hyphen-to-space expansions
 * are alternate call phrases, e.g. `parse json(text)` and `is divisible by y`.
 * User-defined `to is-...` verbs can override or add to these signatures.
 */
export const BUILTIN_HYPHEN_VERB_SIGNATURES = {
  'parse-json': { arity: 1 },
  'list-files': { arity: 1 },
  'dict-get': { arity: 2 },
  'is-greater-than': { arity: 2 },
  'is-less-than': { arity: 2 },
  'is-greater-than-or-equal-to': { arity: 2 },
  'is-less-than-or-equal-to': { arity: 2 },
  'is-equal-to': { arity: 2 },
  'is-not-equal-to': { arity: 2 },
  'is-divisible-by': { arity: 2 },
};
