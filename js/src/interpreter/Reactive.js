/**
 * interpreter/Reactive.js - watchers and timed blocks.
 *
 * Extracted from Interpreter.js. Watchers are registered on the root
 * environment and run in a child scope; timed blocks sleep synchronously.
 */

import { NULL, ReactiveWatcher } from '../core/Value.js';
import { Logger } from '../core/Logger.js';
import { BreakSignal, ContinueSignal } from './Signals.js';

const logger = new Logger('reactive');

/**
 * Blocking sleep without spawning an OS process (works when stdin is a pipe).
 * @param {number} seconds
 */
export function sleepSeconds(seconds) {
  const ms = Math.max(0, Math.round(Number(seconds) * 1000));
  if (ms === 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * `whenever x changes ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').WheneverStmt} stmt
 */
export function execWhenever(interp, stmt) {
  const watcher = new ReactiveWatcher(stmt.entityName, stmt.propertyName, (_entity, _interp) => {
    if (interp.watcherDepth >= interp.maxWatcherDepth) {
      logger.warn(`Watcher recursion limit reached for ${stmt.entityName}`);
      return;
    }
    interp.watcherDepth++;
    try {
      // Create a child interpreter for watcher execution
      const watcherEnv = interp.env.pushScope();
      const watcherInterp = interp._child(watcherEnv);
      watcherInterp._executeBlock(stmt.body);
      // copy output
      for (const line of watcherInterp.outputBuffer) {
        interp._output(line);
      }
    } finally {
      interp.watcherDepth--;
    }
  });
  interp.env.root().addWatcher(watcher);
  logger.debug(
    `Registered Whenever watcher for ${stmt.entityName}${stmt.propertyName ? '.' + stmt.propertyName : ''}`
  );
  return NULL;
}

/**
 * `after N seconds ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').AfterStmt} stmt
 */
export function execAfter(interp, stmt) {
  const secs = interp.toNumber(interp.evaluate(stmt.secondsExpr));
  sleepSeconds(secs);
  interp._executeBlock(stmt.body);
  return NULL;
}

/**
 * `every N seconds ...` (up to 100 iterations, break leaves)
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').EveryStmt} stmt
 */
export function execEvery(interp, stmt) {
  const secs = interp.toNumber(interp.evaluate(stmt.secondsExpr));
  // run up to 100 iterations
  for (let i = 0; i < 100; i++) {
    sleepSeconds(secs);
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
