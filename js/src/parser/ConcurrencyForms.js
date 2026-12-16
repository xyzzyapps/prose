/**
 * parser/ConcurrencyForms.js - closures, async/task forms, timers, events,
 * and worker definitions.
 */

import { TokenType } from '../lexer/Token.js';
import { SyntaxError } from '../core/Errors.js';
import {
  ClosureExpr,
  ScheduleExpr,
  ListenExpr,
  OnMainThreadExpr,
  WaitStmt,
  TogetherStmt,
  VerbDefinition,
} from './AST.js';
import { parseVerbSlots, RESERVED_VERB_NAMES } from './VerbDefinitions.js';

/**
 * `given [slots]` followed by a body block. Anonymous closure/function value.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseGivenExpr(parser) {
  const tok = parser._matchKw('given');
  if (!tok) return null;
  const slots = parseVerbSlots(parser);
  const body = parser.consumeBlock();
  return new ClosureExpr(slots, body, tok.line, tok.column);
}

/**
 * `on main thread` followed by a body block.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseOnMainThreadExpr(parser) {
  const tok = parser._matchKw('on');
  if (!tok) return null;
  parser._expect(TokenType.WORD, 'main');
  parser._expect(TokenType.WORD, 'thread');
  const body = parser.consumeBlock();
  return new OnMainThreadExpr(body, tok.line, tok.column);
}

/**
 * `schedule [every] DURATION second[s]` followed by a callback block.
 * Returns a Timer handle.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseScheduleExpr(parser) {
  const tok = parser._matchKw('schedule');
  if (!tok) return null;
  const repeated = !!parser._match(TokenType.WORD, 'every');
  const secondsExpr = parser.parseExpression({ stopAtAnd: true });
  parser._skipNoise();
  if (!parser._match(TokenType.WORD, 'seconds') && !parser._match(TokenType.WORD, 'second')) {
    const bad = parser._current();
    throw new SyntaxError(
      'schedule expects a duration in seconds: schedule 5 seconds',
      bad.line,
      bad.column
    );
  }
  const body = parser.consumeBlock();
  return new ScheduleExpr(secondsExpr, repeated, body, tok.line, tok.column);
}

/**
 * `listen to EVENT [given slots]` followed by a handler block.
 * EVENT may be text or a possessive phrase like `button's click`.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseListenExpr(parser) {
  const tok = parser._matchKw('listen');
  if (!tok) return null;
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');

  const parts = [];
  if (parser._check(TokenType.TEXT)) {
    parts.push(String(parser._advance().value));
  } else {
    while (true) {
      const cur = parser._current();
      if (cur.type === TokenType.POSSESSIVE) {
        parser._advance();
        continue;
      }
      if (cur.type !== TokenType.WORD) break;
      if (cur.value === 'given') break;
      if (parser._isBodyStarter()) break;
      parts.push(parser._advance().value);
    }
  }
  if (parts.length === 0) {
    const bad = parser._current();
    throw new SyntaxError('listen to expects an event name', bad.line, bad.column);
  }
  const eventName = parts.join(' ');

  let slots = [];
  if (parser._matchKw('given')) {
    slots = parseVerbSlots(parser);
  }
  const body = parser.consumeBlock();
  return new ListenExpr(eventName, slots, body, tok.line, tok.column);
}

/**
 * `wait N second[s].`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWaitStmt(parser) {
  parser._skipNoise();
  const tok = parser._matchKw('wait');
  if (!tok) return null;
  const secondsExpr = parser.parseExpression({ stopAtAnd: true });
  parser._skipNoise();
  if (!parser._match(TokenType.WORD, 'seconds') && !parser._match(TokenType.WORD, 'second')) {
    const bad = parser._current();
    throw new SyntaxError(
      'wait expects a duration in seconds: wait 2 seconds',
      bad.line,
      bad.column
    );
  }
  parser._expectEnd();
  return new WaitStmt(secondsExpr, tok.line, tok.column);
}

/**
 * `together` followed by a block; structured child task scope.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseTogetherStmt(parser) {
  parser._skipNoise();
  const tok = parser._matchKw('together');
  if (!tok) return null;
  const body = parser.consumeBlock();
  return new TogetherStmt(body, tok.line, tok.column);
}

/**
 * `worker VERB [slots]` followed by a body block.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWorkerDefinition(parser) {
  parser._skipNoise();
  const tok = parser._matchKw('worker');
  if (!tok) return null;

  const nameTok = parser._current();
  const verbName = parser._takeVerbName();
  if (!verbName) {
    throw new SyntaxError(
      'Worker names are lowercase single words (worker hash-text ...)',
      nameTok.line,
      nameTok.column
    );
  }
  if (RESERVED_VERB_NAMES.has(verbName)) {
    throw new SyntaxError(
      `"${verbName}" is a keyword and cannot be used as a worker name`,
      nameTok.line,
      nameTok.column
    );
  }

  const slots = parseVerbSlots(parser);
  const params = slots.map((s) => s.type);
  const body = parser.consumeBlock();
  return new VerbDefinition(verbName, params, body, tok.line, tok.column, slots, true);
}
