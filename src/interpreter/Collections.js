/**
 * interpreter/Collections.js - map, filter, sum, and keep over lists.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate the source list and the condition in the current scope.
 */

import { NumberValue, ListValue } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';
import { VariableExpr } from '../parser/AST.js';

/**
 * Legacy map expression evaluation. New code uses the `map` builtin.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').MapExpr} expr
 */
export function evalMap(interp, expr) {
  const source = interp.evaluate(expr.sourceExpr);
  if (!(source instanceof ListValue))
    throw new RuntimeError('Map requires a List', expr.line, expr.column);
  const result = new ListValue();
  for (const item of source.items) {
    interp.env.define('_map_item', item);
    const mapped = interp._callVerb(
      expr.verbName,
      [new VariableExpr('_map_item', expr.line, expr.column)],
      expr.line,
      expr.column
    );
    result.push(mapped);
  }
  return result;
}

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
    interp.env.define('_', item);
    interp.env.define('_item', item);
    d.loopItem = item;
    const cond = interp.evaluate(expr.condition);
    if (interp.isTruthy(cond)) result.push(item);
  }
  return result;
}

/**
 * Legacy sum expression evaluation. New code uses the `sum` builtin.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').SumExpr} expr
 */
export function evalSum(interp, expr) {
  const source = interp.evaluate(expr.sourceExpr);
  if (!(source instanceof ListValue))
    throw new RuntimeError('Sum requires a List', expr.line, expr.column);
  let total = 0;
  for (const item of source.items) total += interp.toNumber(item);
  return new NumberValue(total);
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
    interp.env.define('_', item);
    interp.env.define('_item', item);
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

/**
 * `keep L where condition` as an expression.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').KeepExpr} expr
 */
export function evalKeep(interp, expr) {
  return runKeep(interp, expr.sourceExpr, expr.condition, expr.line, expr.column);
}
