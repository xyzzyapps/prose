/**
 * core/Vocabulary.js - Words shared by the lexer, parser, and interpreter.
 *
 * Prose is the single language surface. Declared user hyphenated verb names
 * can be written as spaced command phrases, and two-slot `is-...` verbs form
 * infix comparators. Function calls keep canonical hyphenated names.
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

/** Bare anaphor words resolved by Discourse. `each` is a contextual variable. */
export const ANAPHOR_WORDS = new Set(['it', 'there', 'here', 'those', 'others']);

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
  'given',
  'await',
  'start',
  'schedule',
  'listen',
  'wait',
  'together',
  'worker',
  'finally',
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
  'while',
  'for',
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
  'inside',
  'with',
  'end',
  'wait',
  'together',
  'worker',
  'finally',
]);

/**
 * Built-in hyphenated comparator verbs and their arity. Their spaced infix
 * forms are recognized at parse time (`is divisible by`). User-defined
 * `to is-...` verbs can override or add to these signatures.
 */
export const BUILTIN_COMPARATOR_SIGNATURES = {
  'is-greater-than': { arity: 2, compare: 'greater_than' },
  'is-less-than': { arity: 2, compare: 'less_than' },
  'is-greater-than-or-equal-to': { arity: 2, compare: 'greater_equal' },
  'is-less-than-or-equal-to': { arity: 2, compare: 'less_equal' },
  'is-equal-to': { arity: 2, compare: 'equal_to' },
  'is-not-equal-to': { arity: 2, compare: 'not_equal_to' },
  'is-divisible-by': { arity: 2, compare: 'divisible_by' },
};
