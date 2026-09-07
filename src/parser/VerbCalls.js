/**
 * parser/VerbCalls.js - verb call statements, verb names, and argument lists.
 *
 * Extracted from Parser.js. Each function takes the parser so it can consume
 * tokens and build AST nodes.
 */

import { TokenType, isSmallVariableName } from '../lexer/Token.js';
import {
  NOISE,
  ROLE_FILLERS,
  BODY_STARTERS,
  BUILTIN_HYPHEN_VERB_SIGNATURES,
} from '../core/Vocabulary.js';
import { SyntaxError } from '../core/Errors.js';
import { CallExpr, ThenExpr, VerbCall, ExpressionStmt } from './AST.js';

/** Words that cannot be a verb name (grammar glue or articles). */
const VERB_CALL_STOP_WORDS = new Set([
  ...NOISE,
  ...ROLE_FILLERS,
  'the',
  'named',
  'exists',
  'maps',
  'followed',
  'and',
  'or',
  'not',
  'true',
  'false',
  'then',
  'where',
  'whose',
  'of',
  'is',
  'in',
  'every',
]);

/**
 * true when a word can be a taught/builtin verb name in lowercase prose.
 * Multi-word verb names are hyphenated (`is-divisible-by`).
 */
export function isVerbWord(value) {
  return isSmallVariableName(value) && !VERB_CALL_STOP_WORDS.has(value);
}

/**
 * A verb name is one lowercase word (hyphenated for multi-word names).
 * @param {import('./Parser.js').Parser} parser
 */
export function takeVerbName(parser) {
  if (!parser._check(TokenType.WORD)) return null;
  if (!isVerbWord(parser._current().value)) return null;
  return parser._advance().value;
}

/**
 * Collect verb signatures from a token stream before parsing. This supports
 * forward references and gives command-style verb calls their arity/roles.
 * @param {import('../lexer/Token.js').Token[]} tokens
 * @returns {Map<string, {name: string, slots: {role: string|null, type: string}[]}>}
 */
export function collectVerbSignatures(tokens) {
  const signatures = new Map();
  const boundary = new Set([
    TokenType.NEWLINE,
    TokenType.INDENT,
    TokenType.DEDENT,
    TokenType.PERIOD,
    TokenType.EOF,
  ]);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== TokenType.WORD || t.value !== 'to') continue;
    const prev = tokens[i - 1];
    if (prev && !boundary.has(prev.type)) continue;
    const nameTok = tokens[i + 1];
    if (!nameTok || nameTok.type !== TokenType.WORD || !isVerbWord(nameTok.value)) continue;

    const slots = [];
    let j = i + 2;
    let ok = true;
    while (j < tokens.length) {
      const tk = tokens[j];
      if (boundary.has(tk.type)) break;
      if (tk.type !== TokenType.WORD) {
        ok = false;
        break;
      }
      if (tk.value === 'a' || tk.value === 'an' || tk.value === 'the') {
        j++;
        continue;
      }
      if (ROLE_FILLERS.has(tk.value)) {
        const role = tk.value;
        j++;
        while (
          j < tokens.length &&
          tokens[j].type === TokenType.WORD &&
          ['a', 'an', 'the'].includes(tokens[j].value)
        ) {
          j++;
        }
        const typeTok = tokens[j];
        if (!typeTok || typeTok.type !== TokenType.WORD) {
          ok = false;
          break;
        }
        slots.push({ role, type: typeTok.value });
        j++;
        continue;
      }
      if (BODY_STARTERS.has(tk.value)) break;
      slots.push({ role: null, type: tk.value });
      j++;
    }
    if (ok) signatures.set(nameTok.value, { name: nameTok.value, slots });
  }
  return signatures;
}

/**
 * Split a hyphenated verb name into its spaced phrase words.
 * @param {string} name
 * @returns {string[]}
 */
export function verbPhraseWords(name) {
  return String(name).split('-').filter(Boolean);
}

/**
 * Collect hyphenated verb names as spaced phrase candidates. Built-in
 * hyphenated functions are included with their arity; user-defined verbs
 * replace or extend them using their declared slot count. Longer phrases sort
 * first so matching is greedy and deterministic.
 * @param {Map<string, {name: string, slots: {role: string|null, type: string}[]}>} signatures
 * @returns {{name: string, words: string[], arity: number, builtin: boolean}[]}
 */
export function collectVerbPhrases(signatures) {
  const byName = new Map();
  for (const [name, meta] of Object.entries(BUILTIN_HYPHEN_VERB_SIGNATURES)) {
    byName.set(name, {
      name,
      words: verbPhraseWords(name),
      arity: meta.arity,
      builtin: true,
    });
  }
  for (const [name, sig] of signatures) {
    if (!name.includes('-')) continue;
    byName.set(name, {
      name,
      words: verbPhraseWords(name),
      arity: sig.slots ? sig.slots.length : 0,
      builtin: false,
    });
  }
  return [...byName.values()]
    .filter((p) => p.words.length > 1)
    .sort((a, b) => b.words.length - a.words.length || b.name.length - a.name.length);
}

/**
 * Match a spaced verb phrase at the current token position without consuming
 * tokens. Returns the longest candidate that matches.
 * @param {import('./Parser.js').Parser} parser
 * @param {{name: string, words: string[]}[]} phrases
 * @param {{requireLParen?: boolean}} [options]
 * @returns {{name: string, words: string[]}|null}
 */
export function matchVerbPhrase(parser, phrases, options = {}) {
  for (const phrase of phrases || []) {
    let matches = true;
    for (let i = 0; i < phrase.words.length; i++) {
      const tok = parser.tokens[parser.pos + i];
      if (!tok || tok.type !== TokenType.WORD || tok.value !== phrase.words[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    if (options.requireLParen) {
      const after = parser.tokens[parser.pos + phrase.words.length];
      if (!after || after.type !== TokenType.LPAREN) continue;
    }
    return phrase;
  }
  return null;
}

/**
 * `verbName arg1 role arg2 ... .` using the declared verb signature.
 * Spaced expansions of hyphenated user-defined verb names are accepted too
 * (`transfer money 5 from 1 to 2.`). Function-call syntax
 * `verbName(arg1, arg2)` is parsed by the expression parser instead and
 * returned through parseVerbCall as an ExpressionStmt.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseVerbCall(parser) {
  const verbTok = parser._current();
  if (verbTok.type !== TokenType.WORD) return null;

  let name;
  let sig;
  let wordCount = 1;
  const phrase = matchVerbPhrase(parser, parser.commandPhrases || []);
  if (phrase) {
    const after = parser.tokens[parser.pos + phrase.words.length];
    if (after && after.type === TokenType.LPAREN) return null;
    sig = parser._getVerbSignature?.(phrase.name) || null;
    if (!sig) return null;
    name = phrase.name;
    wordCount = phrase.words.length;
  } else {
    if (!isVerbWord(verbTok.value)) return null;
    if (parser._peek(1)?.type === TokenType.LPAREN) return null;
    sig = parser._getVerbSignature?.(verbTok.value);
    if (!sig) return null;
    name = verbTok.value;
  }
  for (let i = 0; i < wordCount; i++) parser._advance();
  const slots = sig.slots;
  const args = new Array(slots.length);

  // Optional positional first argument (no role).
  if (slots.length > 0 && !slots[0].role) {
    const expr = parser.parseExpression({ stopAtAt: true });
    if (!expr) {
      const err = new SyntaxError(
        `Verb "${name}" expects an argument`,
        verbTok.line,
        verbTok.column
      );
      err.committed = true;
      throw err;
    }
    args[0] = expr;
  }

  // Remaining arguments are introduced by their declared role words.
  let supplied = slots.length > 0 && !slots[0].role ? 1 : 0;
  while (parser._check(TokenType.WORD) && ROLE_FILLERS.has(parser._current().value)) {
    const roleTok = parser._advance();
    const idx = slots.findIndex((s, k) => k >= 1 && s.role === roleTok.value);
    if (idx === -1) {
      const err = new SyntaxError(
        `Verb "${name}" has no role "${roleTok.value}"`,
        roleTok.line,
        roleTok.column
      );
      err.committed = true;
      throw err;
    }
    if (args[idx] !== undefined) {
      const err = new SyntaxError(
        `Verb "${name}" role "${roleTok.value}" was supplied twice`,
        roleTok.line,
        roleTok.column
      );
      err.committed = true;
      throw err;
    }
    const expr = parser.parseExpression({ stopAtAt: true });
    if (!expr) {
      const err = new SyntaxError(
        `Verb "${name}" expects a value after "${roleTok.value}"`,
        roleTok.line,
        roleTok.column
      );
      err.committed = true;
      throw err;
    }
    args[idx] = expr;
    supplied++;
  }

  if (supplied < slots.length) {
    const missing = slots.filter((s, k) => args[k] === undefined);
    const err = new SyntaxError(
      `Verb "${name}" is missing ${missing
        .map((s) => (s.role ? `role "${s.role}"` : 'its first argument'))
        .join(', ')}`,
      verbTok.line,
      verbTok.column
    );
    err.committed = true;
    throw err;
  }

  let expr = new CallExpr(name, args, verbTok.line, verbTok.column);
  while (parser._isThenOp()) {
    parser._advance();
    const nextVerb = takeVerbName(parser);
    if (!nextVerb) break;
    const nextArgs = parseVerbArgList(parser, {
      stopAtAt: true,
      stopAtAnd: true,
      stopAtThen: true,
    });
    expr = new ThenExpr(expr, nextVerb, nextArgs, verbTok.line, verbTok.column);
  }

  parser._expectEnd();
  if (expr instanceof ThenExpr) return new ExpressionStmt(expr, verbTok.line, verbTok.column);
  return new VerbCall(name, args, verbTok.line, verbTok.column);
}

/**
 * Parse verb arguments until a statement end.
 * @param {import('./Parser.js').Parser} parser
 * @param {object} [options]
 */
export function parseVerbArgList(parser, options = {}) {
  const args = [];
  while (parser.pos < parser.tokens.length) {
    const cur = parser._current();
    if (cur.type === TokenType.WORD && (NOISE.has(cur.value) || ROLE_FILLERS.has(cur.value))) {
      parser._advance();
      continue;
    }
    if (
      parser._atStmtEnd() ||
      cur.type === TokenType.DEDENT ||
      cur.type === TokenType.DOT ||
      parser._isThenOp()
    ) {
      break;
    }
    try {
      const expr = parser.parseExpression({
        stopAtAt: true,
        stopAtAnd: true,
        stopAtThen: true,
        ...options,
      });
      if (expr) args.push(expr);
      else break;
    } catch {
      if (parser._current().type === TokenType.WORD) parser._advance();
      else break;
    }
  }
  return args;
}
