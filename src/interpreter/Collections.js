/**
 * interpreter/Collections.js - filter and keep over lists.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate the source list and the condition in the current scope.
 */

import { ListValue } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';

/**
 * `filter(L, condition)`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').FilterExpr} expr
 */
export function evalFilter(interp, expr) {
  const source = interp.evaluate(expr.sourceExpr);
  if (!(source instanceof ListValue))
    throw new RuntimeError('Filter requires a List', expr.line, expr.column);
  const result = new ListValue();
  const d = interp.env.getDiscourse();
  for (const item of source.items) {
    interp.env.define('each', item);
    d.loopItem = item;
    const cond = interp.evaluate(expr.condition);
    if (interp.isTruthy(cond)) result.push(item);
  }
  return result;
}

/**
 * split a list into `those` (kept) and `others` (dropped).
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').Expr} sourceExpr
 * @param {import('../parser/AST.js').Expr} condition
 * @param {number} line
 * @param {number} column
 */
export function runKeep(interp, sourceExpr, condition, line, column) {
  const source = interp.evaluate(sourceExpr);
  if (!(source instanceof ListValue)) throw new RuntimeError('keep requires a List', line, column);
  const kept = new ListValue();
  const dropped = new ListValue();
  const d = interp.env.getDiscourse();
  for (const item of source.items) {
    interp.env.define('each', item);
    d.loopItem = item;
    const cond = interp.evaluate(condition);
    if (interp.isTruthy(cond)) kept.push(item);
    else dropped.push(item);
  }
  d.loopItem = null;
  d.those = kept;
  d.others = dropped;
  d.mentionCollection(kept);
  return kept;
}
