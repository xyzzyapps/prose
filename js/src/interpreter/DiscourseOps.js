/**
 * interpreter/DiscourseOps.js - statements that shape the discourse state.
 *
 * Extracted from Interpreter.js: keep, call (alias), and with.
 */

import { runKeep } from './Collections.js';

/**
 * `keep scores where each > 5` - fills `those` and `others`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').KeepStmt} stmt
 */
export function execKeep(interp, stmt) {
  return runKeep(interp, stmt.sourceExpr, stmt.condition, stmt.line, stmt.column);
}

/**
 * `call u1 the current client` - register an alias for an entity.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').AliasStmt} stmt
 */
export function execAlias(interp, stmt) {
  const target = interp.evaluate(stmt.targetExpr);
  const phrase = stmt.aliasWords.join(' ');
  interp.env.getDiscourse().registerEntity(target);
  interp.env.getDiscourse().alias(phrase, target);
  interp.env.define(phrase, target);
  interp.env.getDiscourse().it = target;
  return target;
}

/**
 * `with "notes.txt" then ...` - sets `there` (and `it`) for a block.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').WithStmt} stmt
 */
export function execWith(interp, stmt) {
  const target = interp.evaluate(stmt.targetExpr);
  const d = interp.env.getDiscourse();
  d.mentionPath(interp.stringify(target));
  d.it = target;
  interp._executeBlock(stmt.body);
  return target;
}
