/**
 * interpreter/AsyncRuntime.js - JS event-loop task runtime support.
 *
 * Provides TaskContext propagation via AsyncLocalStorage, cooperative
 * cancellation, timers, event subscriptions, and async-AST detection.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { FunctionValue, TaskValue, TimerValue, SubscriptionValue } from '../core/Value.js';
import { CancelledError, RuntimeError, ThreadAffinityError } from '../core/Errors.js';
import { VerbDefinition } from '../core/Environment.js';
import { Logger } from '../core/Logger.js';
import { ReturnSignal } from './Signals.js';
import {
  AwaitExpr,
  StartExpr,
  ScheduleExpr,
  ListenExpr,
  OnMainThreadExpr,
  WaitStmt,
  TogetherStmt,
} from '../parser/AST.js';

const logger = new Logger('async');

export const taskStorage = new AsyncLocalStorage();

const ASYNC_NODE_CLASSES = new Set([
  AwaitExpr,
  StartExpr,
  ScheduleExpr,
  ListenExpr,
  OnMainThreadExpr,
  WaitStmt,
  TogetherStmt,
]);

const asyncCache = new WeakMap();

/**
 * Does an AST node contain any async/task construct?
 * @param {any} node
 * @returns {boolean}
 */
export function containsAsync(node) {
  if (!node || typeof node !== 'object') return false;
  if (asyncCache.has(node)) return asyncCache.get(node);
  if (ASYNC_NODE_CLASSES.has(node.constructor) || node.isWorker === true) {
    asyncCache.set(node, true);
    return true;
  }
  let result = false;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (containsAsync(item)) {
        result = true;
        break;
      }
    }
  } else {
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith('_')) continue;
      if (value && typeof value === 'object') {
        if (containsAsync(value)) {
          result = true;
          break;
        }
      }
    }
  }
  asyncCache.set(node, result);
  return result;
}

/**
 * Runtime state shared by one root environment.
 * @param {import('../core/Environment.js').Environment} env
 */
export function getRuntime(env) {
  const root = env.root();
  if (!root.runtime) {
    root.runtime = {
      events: new Map(),
      mainContext: null,
      isWorker: false,
    };
  }
  return root.runtime;
}

export class TaskContext {
  /**
   * @param {object} runtime
   * @param {TaskContext|null} parent
   * @param {string} label
   */
  constructor(runtime, parent, label = 'task') {
    this.runtime = runtime;
    this.parent = parent;
    this.label = label;
    this.cancelled = false;
    this.children = new Set();
    this.scope = parent ? parent.scope : null;
    this.abortController = new AbortController();
    this.cancelSignal = new Promise((_, reject) => {
      this._rejectCancel = reject;
    });
    this.cancelSignal.catch(() => {});
    if (parent) parent.children.add(this);
  }

  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    this._rejectCancel(new CancelledError(`${this.label} was cancelled`));
    this.abortController.abort();
    for (const child of [...this.children]) child.cancel();
  }

  finish() {
    if (this.parent) this.parent.children.delete(this);
  }
}

export function currentTaskContext() {
  return taskStorage.getStore() || null;
}

export function createRootContext(interp) {
  const runtime = getRuntime(interp.env);
  const ctx = new TaskContext(runtime, null, 'main');
  runtime.mainContext = ctx;
  return ctx;
}

export function createScope(parentScope = null) {
  return { pending: new Set(), settled: [], parent: parentScope };
}

/**
 * create and start a task in the current runtime.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {(ctx: TaskContext) => Promise<any>} executor
 * @param {string} [label]
 * @param {{ parent?: TaskContext|null, scope?: object|null }} [options]
 */
export function createTask(interp, executor, label = 'task', options = {}) {
  const runtime = getRuntime(interp.env);
  let parent = options.parent;
  if (parent === undefined) parent = currentTaskContext();
  if (parent && parent.runtime !== runtime) parent = null;
  const ctx = new TaskContext(runtime, parent, label);
  if (options.scope !== undefined) ctx.scope = options.scope;
  const promise = taskStorage.run(ctx, async () => {
    try {
      if (ctx.cancelled) throw new CancelledError(`${label} was cancelled`);
      return await executor(ctx);
    } finally {
      ctx.finish();
    }
  });
  const task = new TaskValue(promise, () => ctx.cancel());
  task.context = ctx;
  const scope = ctx.scope;
  if (scope) {
    scope.pending.add(task);
    task.promise
      .finally(() => {
        scope.pending.delete(task);
        scope.settled.push(task);
      })
      .catch(() => {});
  }
  return task;
}

/**
 * Run with an established root task context.
 */
export function runInRootContext(ctx, fn) {
  return taskStorage.run(ctx, fn);
}

/**
 * Cooperative cancellation check.
 */
export function throwIfCancelled(ctx = currentTaskContext()) {
  if (ctx && ctx.cancelled) throw new CancelledError('Task was cancelled');
}

/**
 * Race a promise with the current task's cancellation signal.
 * @param {Promise<any>} promise
 * @param {TaskContext|null} ctx
 */
function raceCancellation(promise, ctx) {
  if (!ctx) return promise;
  return Promise.race([promise, ctx.cancelSignal]);
}

/**
 * Await a TaskValue or Promise from Prose code. A cancelled task is allowed
 * to settle first so its finally cleanup runs before CancelledError surfaces.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {any} value
 */
export async function awaitValue(interp, value) {
  const ctx = currentTaskContext();
  throwIfCancelled(ctx);
  if (value instanceof TaskValue) {
    value.handled = true;
    let result;
    try {
      result = await raceCancellation(value.promise, ctx);
    } catch (e) {
      if (value.state === 'cancelled' && !(e instanceof CancelledError)) {
        throw new CancelledError('Task was cancelled');
      }
      throw e;
    }
    if (value.state === 'cancelled' || value.context?.cancelled) {
      throw new CancelledError('Task was cancelled');
    }
    if (value.state === 'failed' && value.error) throw value.error;
    return result;
  }
  if (value && typeof value.then === 'function') {
    return await raceCancellation(Promise.resolve(value), ctx);
  }
  return value;
}

/**
 * Non-blocking delay cooperative with cancellation.
 * @param {number} seconds
 */
export function delay(seconds) {
  const ctx = currentTaskContext();
  throwIfCancelled(ctx);
  const ms = Math.max(0, Math.round(Number(seconds) * 1000));
  if (ms === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const signal = ctx?.abortController.signal;
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError('Task was cancelled'));
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (!signal) return;
    if (signal.aborted) {
      clearTimeout(timer);
      reject(new CancelledError('Task was cancelled'));
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Create a one-shot or repeating timer returning a cancellable TimerValue.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {number} seconds
 * @param {boolean} repeated
 * @param {() => Promise<any>} callback
 */
export function createTimer(interp, seconds, repeated, callback) {
  const ms = Math.max(0, Math.round(Number(seconds) * 1000));
  let stopped = false;
  let handle = null;
  const timer = new TimerValue(() => {
    stopped = true;
    if (handle) clearTimeout(handle);
    handle = null;
  });

  const scheduleNext = () => {
    if (stopped) return;
    handle = setTimeout(fire, ms);
  };

  const fire = async () => {
    handle = null;
    if (stopped) return;
    const task = createTask(interp, async () => await callback(), 'timer', { parent: null });
    task.promise.catch((e) => {
      if (!(e instanceof CancelledError) && !(e instanceof ReturnSignal)) {
        logger.warn(`Timer callback failed: ${e.message}`);
      }
    });
    await task.promise.catch(() => {});
    if (stopped) return;
    if (repeated) scheduleNext();
    else timer.active = false;
  };

  scheduleNext();
  return timer;
}

export function normalizeEventName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Register a handler definition for a host event.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} eventName
 * @param {VerbDefinition} def
 */
export function subscribeEvent(interp, eventName, def) {
  const runtime = getRuntime(interp.env);
  const key = normalizeEventName(eventName);
  let listeners = runtime.events.get(key);
  if (!listeners) {
    listeners = new Set();
    runtime.events.set(key, listeners);
  }
  const record = { def, active: true };
  listeners.add(record);
  return new SubscriptionValue(() => {
    record.active = false;
    listeners.delete(record);
    if (listeners.size === 0) runtime.events.delete(key);
  });
}

/**
 * Return active listener records for an event name.
 * @param {import('../core/Environment.js').Environment} env
 * @param {string} eventName
 */
export function getEventListeners(env, eventName) {
  const runtime = getRuntime(env);
  const listeners = runtime.events.get(normalizeEventName(eventName));
  if (!listeners) return [];
  return [...listeners].filter((r) => r.active);
}

/**
 * Build a closure FunctionValue from a parser ClosureExpr.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ClosureExpr} expr
 */
export function createClosureValue(interp, expr) {
  const params = expr.slots.map((s) => s.type);
  const def = new VerbDefinition('given', params, expr.body, interp.env);
  def.slots = expr.slots;
  def.async = containsAsync(expr.body);
  return new FunctionValue('given', def);
}

/**
 * Cancel any Task/Timer/Subscription-like handle.
 * @param {any} value
 */
export function cancelHandle(value) {
  if (!value || typeof value.cancel !== 'function') return false;
  if (value instanceof TaskValue) {
    if (value.state !== 'running') return false;
    value.cancel();
    return true;
  }
  if (value instanceof TimerValue || value instanceof SubscriptionValue) {
    if (!value.active) return false;
    value.cancel();
    return true;
  }
  value.cancel();
  return true;
}

/**
 * Throw when an operation that is only valid on the main runtime is used
 * from a worker thread.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} action
 * @param {number} [line]
 * @param {number} [column]
 */
export function assertMainThread(interp, action, line = 0, column = 0) {
  const runtime = getRuntime(interp.env);
  if (runtime.isWorker) {
    throw new ThreadAffinityError(
      `${action} is only available on the main thread; use "on main thread"`,
      line,
      column
    );
  }
}

export function asyncRuntimeError(message) {
  return new RuntimeError(message);
}
