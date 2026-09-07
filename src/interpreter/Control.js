/**
 * interpreter/Control.js - conditionals and loops.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate conditions and execute blocks in the current scope.
 */

import { NumberValue, ListValue, NULL } from '../core/Value.js';
import { RuntimeError, TypeError } from '../core/Errors.js';
import { BreakSignal, ContinueSignal } from './Signals.js';

/**
 * `if ... otherwise if ... otherwise`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').IfStmt} stmt
 */
export function execIf(interp, stmt) {
  const condition = interp.evaluate(stmt.condition);
  if (interp.isTruthy(condition)) {
    interp._executeBlock(stmt.thenBlock);
    return NULL;
  }

  // Check else-if chains
  if (stmt.elseIfs) {
    for (const elif of stmt.elseIfs) {
      if (interp.isTruthy(interp.evaluate(elif.condition))) {
        interp._executeBlock(elif.body);
        return NULL;
      }
    }
  }

  if (stmt.elseBlock && stmt.elseBlock.length > 0) {
    interp._executeBlock(stmt.elseBlock);
  }
  return NULL;
}

/**
 * `while condition ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').WhileStmt} stmt
 */
export function execWhile(interp, stmt) {
  let iterations = 0;
  const maxIterations = 10000;
  while (interp.isTruthy(interp.evaluate(stmt.condition))) {
    if (++iterations > maxIterations) {
      throw new RuntimeError('While loop exceeded maximum iterations', stmt.line, stmt.column);
    }
    try {
      interp._executeBlock(stmt.body);
    } catch (e) {
      if (e instanceof ContinueSignal) continue;
      if (e instanceof BreakSignal) break;
      throw e;
    }
  }
  return NULL;
}

/**
 * `for every x in collection ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ForEveryStmt} stmt
 */
export function execForEvery(interp, stmt) {
  const collection = interp.env.lookup(stmt.collectionName);
  if (!collection || !(collection instanceof ListValue)) {
    throw new TypeError(`"${stmt.collectionName}" is not a List`, stmt.line, stmt.column);
  }

  const d = interp.env.getDiscourse();
  d.mentionCollection(collection);
  for (const item of collection.items) {
    interp.env.define(stmt.iteratorVar, item);
    interp.env.define('_', item);
    d.loopItem = item;
    d.it = item;
    try {
      interp._executeBlock(stmt.body);
    } catch (e) {
      if (e instanceof ContinueSignal) continue;
      if (e instanceof BreakSignal) break;
      throw e;
    }
  }
  d.loopItem = null;
  return NULL;
}

/**
 * `for every number from X to Y ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').RangeForStmt} stmt
 */
export function execRangeFor(interp, stmt) {
  const fromVal = interp.evaluate(stmt.fromExpr);
  const toVal = interp.evaluate(stmt.toExpr);
  const from = interp.toNumber(fromVal);
  const to = interp.toNumber(toVal);

  for (let i = from; i <= to; i++) {
    interp.env.define('_index', new NumberValue(i));
    interp.env.define('_', new NumberValue(i));
    try {
      interp._executeBlock(stmt.body);
    } catch (e) {
      if (e instanceof ContinueSignal) continue;
      if (e instanceof BreakSignal) break;
      throw e;
    }
  }
  return NULL;
}
