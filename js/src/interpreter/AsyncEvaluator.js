/**
 * interpreter/AsyncEvaluator.js - async/await, tasks, timers, events, and
 * structured task scopes layered over the existing synchronous evaluator.
 *
 * Sync subtrees are delegated to Interpreter.evaluate/execute; async subtrees
 * use JS async functions so the event loop can interleave tasks.
 */

import {
  NULL,
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
  FunctionValue,
} from '../core/Value.js';
import {
  ProseError,
  RuntimeError,
  NameError,
  CancelledError,
  TypeError as ProseTypeError,
  ThreadAffinityError,
} from '../core/Errors.js';
import { Environment } from '../core/Environment.js';
import { VerbDefinition } from '../core/Environment.js';
import { getProperty, setProperty } from '../core/Discourse.js';
import {
  applyVerb,
  argMatchesType,
  finishVerbResult,
  impliedValue,
  noOverloadError,
  selectOverload,
  shouldMapOverList,
  trySelectOverload,
} from './Verbs.js';
import { applyBinaryValues, applyUnaryValue } from './Operators.js';
import { BreakSignal, ContinueSignal, ReturnSignal, GotoSignal } from './Signals.js';
import {
  assertMainThread,
  awaitValue,
  cancelHandle,
  containsAsync,
  createClosureValue,
  createScope,
  createTask,
  createTimer,
  currentTaskContext,
  delay,
  getEventListeners,
  getRuntime,
  subscribeEvent,
  throwIfCancelled,
} from './AsyncRuntime.js';
import {
  IfStmt,
  WhileStmt,
  ForEveryStmt,
  RangeForStmt,
  SequenceStmt,
  PrintStmt,
  ResultStmt,
  ExpressionStmt,
  VerbCall,
  VerbDefinition as VerbDefinitionStmt,
  MutationStmt,
  TryStmt,
  KeepStmt,
  WithStmt,
  AliasStmt,
  DictionarySetStmt,
  ListAddStmt,
  QueryStmt,
  UsingStmt,
  TogetherStmt,
  WaitStmt,
  AwaitExpr,
  StartExpr,
  ClosureExpr,
  ScheduleExpr,
  ListenExpr,
  OnMainThreadExpr,
  CallExpr,
  BinaryOpExpr,
  LogicalExpr,
  UnaryExpr,
  FilterExpr,
  ThenExpr,
  InfixVerbExpr,
  IndexExpr,
  FieldAccessExpr,
  PropertyAccessExpr,
  OfPropertyExpr,
  DictLiteralExpr,
  LiteralExpr,
} from '../parser/AST.js';

function isControlSignal(e) {
  return (
    e instanceof ReturnSignal ||
    e instanceof BreakSignal ||
    e instanceof ContinueSignal ||
    e instanceof GotoSignal
  );
}

function resolveCalleeDefs(interp, verbName, line, column) {
  const local = interp.env.lookup(verbName);
  if (local instanceof FunctionValue) {
    if (local.defs && local.defs.length > 1) {
      return { name: local.name, defs: local.defs };
    }
    if (local.def) return { name: local.name, defs: [local.def] };
    const localDefs = interp.env.lookupVerbDefs(local.name);
    if (localDefs && localDefs.length > 0) return { name: local.name, defs: localDefs };
    throw new NameError(`Verb "${local.name}" is not defined`, line, column);
  }
  if (local !== null && local !== undefined) {
    throw new ProseTypeError(`"${verbName}" is not a function`, line, column);
  }
  const defs = interp.env.lookupVerbDefs(verbName);
  if (!defs || defs.length === 0) {
    throw new NameError(`Verb "${verbName}" is not defined`, line, column);
  }
  return { name: verbName, defs };
}

/**
 * Evaluate an expression in async mode.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {any} expr
 */
export async function evalAsync(interp, expr) {
  if (!expr) return NULL;
  if (!containsAsync(expr)) return interp.evaluate(expr);
  interp._tick(expr);

  switch (expr.constructor) {
    case AwaitExpr: {
      const value = await evalAsync(interp, expr.expression);
      return await awaitValue(interp, value);
    }
    case StartExpr: {
      return createTask(
        interp,
        async () => {
          const value = await evalAsync(interp, expr.expression);
          return await awaitValue(interp, value);
        },
        'start'
      );
    }
    case ClosureExpr: {
      return createClosureValue(interp, expr);
    }
    case ScheduleExpr: {
      const secondsVal = await evalAsync(interp, expr.secondsExpr);
      const seconds = interp.toNumber(secondsVal);
      return createTimer(interp, seconds, expr.repeated, async () => {
        const timerInterp = interp._child(interp.env);
        timerInterp.outputBuffer = interp.outputBuffer;
        try {
          await execBlockAsync(timerInterp, expr.body);
        } catch (e) {
          if (e instanceof ReturnSignal) return e.value;
          throw e;
        }
      });
    }
    case ListenExpr: {
      assertMainThread(interp, 'listen', expr.line, expr.column);
      const params = expr.slots.map((s) => s.type);
      const def = new VerbDefinition('given', params, expr.body, interp.env);
      def.slots = expr.slots;
      def.looseSlots = true;
      def.async = containsAsync(expr.body);
      return subscribeEvent(interp, expr.eventName, def);
    }
    case OnMainThreadExpr: {
      const runtime = getRuntime(interp.env);
      if (runtime.isWorker) {
        if (typeof runtime.onMainThread !== 'function') {
          throw new ThreadAffinityError(
            'on main thread requires a host main-thread bridge',
            expr.line,
            expr.column
          );
        }
        return await runtime.onMainThread(expr.body, expr.line, expr.column, interp.env);
      }
      try {
        return await execBlockAsync(interp, expr.body);
      } catch (e) {
        if (e instanceof ReturnSignal) return e.value;
        throw e;
      }
    }
    case CallExpr: {
      const args = [];
      for (const arg of expr.args) args.push(await evalAsync(interp, arg));
      return invokeCalleeAsync(interp, expr.verbName, args, expr.line, expr.column);
    }
    case BinaryOpExpr: {
      const left = await evalAsync(interp, expr.left);
      const right = await evalAsync(interp, expr.right);
      return applyBinaryValues(interp, expr.op, left, right, expr.line, expr.column);
    }
    case LogicalExpr: {
      const left = await evalAsync(interp, expr.left);
      const leftTruthy = interp.isTruthy(left);
      if (expr.op === 'and') {
        if (!leftTruthy) return new NumberValue(0);
        const right = await evalAsync(interp, expr.right);
        return new NumberValue(interp.isTruthy(right) ? 1 : 0);
      }
      if (leftTruthy) return new NumberValue(1);
      const right = await evalAsync(interp, expr.right);
      return new NumberValue(interp.isTruthy(right) ? 1 : 0);
    }
    case UnaryExpr: {
      const value = await evalAsync(interp, expr.operand);
      return applyUnaryValue(interp, expr.op, value, expr.line, expr.column);
    }
    case FilterExpr: {
      const source = await evalAsync(interp, expr.sourceExpr);
      if (!(source instanceof ListValue)) {
        throw new RuntimeError('Filter requires a List', expr.line, expr.column);
      }
      const result = new ListValue();
      const d = interp.env.getDiscourse();
      for (const item of source.items) {
        interp.env.define('each', item);
        d.loopItem = item;
        const cond = await evalAsync(interp, expr.condition);
        if (interp.isTruthy(cond)) result.push(item);
      }
      return result;
    }
    case ThenExpr: {
      const left = await evalAsync(interp, expr.left);
      const args = [left];
      for (const arg of expr.args) args.push(await evalAsync(interp, arg));
      return invokeCalleeAsync(interp, expr.verbName, args, expr.line, expr.column);
    }
    case InfixVerbExpr: {
      const left = await evalAsync(interp, expr.left);
      const right = await evalAsync(interp, expr.right);
      return invokeCalleeAsync(interp, expr.verbName, [left, right], expr.line, expr.column);
    }
    case IndexExpr: {
      const obj = await evalAsync(interp, expr.objectExpr);
      const idxVal = await evalAsync(interp, expr.indexExpr);
      if (obj instanceof ListValue) {
        let i = Math.trunc(interp.toNumber(idxVal));
        if (i < 0) i = obj.items.length + i;
        if (i < 0 || i >= obj.items.length) {
          throw new RuntimeError(
            `Index ${interp.stringify(idxVal)} out of range`,
            expr.line,
            expr.column
          );
        }
        return obj.items[i];
      }
      if (obj instanceof TextValue) {
        let i = Math.trunc(interp.toNumber(idxVal));
        if (i < 0) i = obj.value.length + i;
        if (i < 0 || i >= obj.value.length) {
          throw new RuntimeError('Index out of range', expr.line, expr.column);
        }
        return new TextValue(obj.value[i]);
      }
      if (obj instanceof DictionaryValue) {
        const v = obj.get(interp.stringify(idxVal));
        return v ?? new TextValue('');
      }
      throw new ProseTypeError('Cannot index this value', expr.line, expr.column);
    }
    case FieldAccessExpr: {
      const obj = await evalAsync(interp, expr.objectExpr);
      const val = getProperty(obj, expr.field);
      if (val === null || val === undefined) {
        throw new NameError(`No field "${expr.field}"`, expr.line, expr.column);
      }
      interp._mentionValue(val);
      return val;
    }
    case OfPropertyExpr: {
      const obj = await evalAsync(interp, expr.objectExpr);
      const val = getProperty(obj, expr.property);
      if (val === null || val === undefined) {
        throw new NameError(`Property "${expr.property}" does not exist`, expr.line, expr.column);
      }
      interp._mentionValue(val);
      return val;
    }
    case PropertyAccessExpr: {
      const entity = interp._resolveName(expr.entity, expr.line, expr.column);
      const val = getProperty(entity, expr.property);
      if (val === null || val === undefined) {
        throw new NameError(
          `Property "${expr.property}" does not exist on ${expr.entity}`,
          expr.line,
          expr.column
        );
      }
      interp._mentionValue(val);
      return val;
    }
    case DictLiteralExpr: {
      const dict = new DictionaryValue();
      for (const pair of expr.pairs) {
        dict.set(pair.key, await evalAsync(interp, pair.value));
      }
      interp.env.getDiscourse().registerEntity(dict);
      interp._mentionValue(dict);
      return dict;
    }
    default:
      return interp.evaluate(expr);
  }
}

/**
 * Evaluate a list of argument expressions in async mode.
 */
async function evalArgsAsync(interp, argExprs) {
  const out = [];
  for (const arg of argExprs) out.push(await evalAsync(interp, arg));
  return out;
}

/**
 * Call a verb/function with already-evaluated arguments.
 */
export async function invokeResolvedAsync(interp, name, def, args, line, column) {
  throwIfCancelled();
  if (def.worker) {
    if (typeof interp._startWorkerTask === 'function') {
      return interp._startWorkerTask(name, def, args, line, column);
    }
    throw new RuntimeError(`Worker "${name}" is not available`, line, column);
  }
  if (def.native) {
    return applyVerb(interp, name, def, args, line, column);
  }
  if (def.async || containsAsync(def.body)) {
    return createTask(
      interp,
      async () => await applyVerbBodyAsync(interp, name, def, args, line, column),
      name
    );
  }
  return applyVerb(interp, name, def, args, line, column);
}

/**
 * Invoke an overload set asynchronously. Single definitions preserve the
 * existing resolved invocation path; overloaded verbs dispatch by types and
 * map over lists item-by-item when no overload accepts a list directly.
 */
export async function invokeVerbDefsAsync(interp, name, defs, args, line, column) {
  if (defs.length === 1) {
    return await invokeResolvedAsync(interp, name, defs[0], args, line, column);
  }
  const def = trySelectOverload(interp, name, defs, args, line, column);
  if (def) return await invokeResolvedAsync(interp, name, def, args, line, column);
  if (args.length > 0 && args[0] instanceof ListValue) {
    const rest = args.slice(1);
    const out = new ListValue();
    for (const item of args[0].items) {
      const itemArgs = [item, ...rest];
      const itemDef = selectOverload(interp, name, defs, itemArgs, line, column);
      out.push(await invokeResolvedAsync(interp, name, itemDef, itemArgs, line, column));
    }
    finishVerbResult(interp, name, out);
    return out;
  }
  throw noOverloadError(name, defs, args, line, column);
}

export async function invokeCalleeAsync(interp, verbName, args, line, column) {
  const { name, defs } = resolveCalleeDefs(interp, verbName, line, column);
  return await invokeVerbDefsAsync(interp, name, defs, args, line, column);
}

/**
 * Execute a user-defined verb/closure body asynchronously.
 */
export async function applyVerbBodyAsync(interp, verbName, def, args, line, column, options = {}) {
  if (options.noMap !== true && shouldMapOverList(def, args)) {
    const rest = args.slice(1);
    const out = new ListValue();
    for (const item of args[0].items) {
      out.push(
        await applyVerbBodyAsync(interp, verbName, def, [item, ...rest], line, column, options)
      );
    }
    finishVerbResult(interp, verbName, out);
    return out;
  }

  const verbEnv = new Environment(def.closure);
  const slots =
    def.slots && def.slots.length ? def.slots : def.params.map((p) => ({ type: p, role: null }));
  if (slots.length === 0) {
    if (args.length > 0) interp._mentionValue(args[0]);
  } else if (args.length < slots.length) {
    throw new ProseTypeError(
      `Verb "${verbName}" expects ${slots.map((s) => s.type).join(', ')}`,
      line,
      column
    );
  }
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const arg = args[i];
    if (!options.looseSlots && !argMatchesType(interp, arg, slot.type)) {
      throw new ProseTypeError(
        `Verb "${verbName}" expected a ${slot.type}, got ${arg ? arg.typeName() : 'nothing'}`,
        line,
        column
      );
    }
    if (!verbEnv.variables.has(slot.type)) verbEnv.define(slot.type, arg);
    if (slot.role) {
      verbEnv.define(slot.role, arg);
      verbEnv.define(`${slot.role} ${slot.type}`, arg);
    }
    interp.env.getDiscourse().registerEntity(arg, slot.type);
  }

  const verbInterp = interp._child(verbEnv);
  verbInterp.outputBuffer = interp.outputBuffer;
  try {
    await execBlockAsync(verbInterp, def.body);
  } catch (e) {
    if (e instanceof ReturnSignal) {
      finishVerbResult(interp, verbName, e.value);
      return e.value;
    }
    throw e;
  }
  if (slots.length === 0) {
    const last = impliedValue(interp);
    if (last) {
      finishVerbResult(interp, verbName, last);
      return last;
    }
  }
  return NULL;
}

/**
 * Call a verb with argument expressions in async mode.
 */
export async function callVerbAsync(interp, verbName, argExprs, line, column, implied = null) {
  let args = await evalArgsAsync(interp, argExprs);
  if (implied != null) {
    args = [implied, ...args];
  } else if (args.length === 0) {
    const last = impliedValue(interp);
    if (last) args = [last];
  }
  return invokeCalleeAsync(interp, verbName, args, line, column);
}

/**
 * Emit a host event; returns a TaskValue completed when listeners finish.
 */
export function emitEventAsync(interp, eventName, payload, line, column) {
  return createTask(
    interp,
    async () => {
      const listeners = getEventListeners(interp.env, eventName);
      let count = 0;
      for (const rec of listeners) {
        if (!rec.active) continue;
        count++;
        let args = [];
        if (rec.def.slots && rec.def.slots.length > 0) {
          if (rec.def.slots.length === 1) {
            args = [payload ?? NULL];
          } else if (payload instanceof ListValue) {
            args = payload.items.slice(0, rec.def.slots.length);
          } else {
            args = [payload ?? NULL];
            while (args.length < rec.def.slots.length) args.push(NULL);
          }
        }
        const handlerTask = createTask(
          interp,
          async () =>
            await applyVerbBodyAsync(interp, 'listen-handler', rec.def, args, line, column, {
              looseSlots: true,
              noMap: true,
            }),
          'listen-handler'
        );
        await awaitValue(interp, handlerTask);
      }
      return new NumberValue(count);
    },
    'emit-event'
  );
}

/**
 * Execute a statement asynchronously.
 */
export async function execAsync(interp, stmt) {
  if (!stmt) return NULL;
  if (!containsAsync(stmt)) return interp.execute(stmt);
  interp._tick(stmt);
  if (interp.debug) interp._trace(stmt);

  switch (stmt.constructor) {
    case WaitStmt: {
      const secondsVal = await evalAsync(interp, stmt.secondsExpr);
      await delay(interp.toNumber(secondsVal));
      return NULL;
    }
    case TogetherStmt: {
      const ctx = currentTaskContext();
      const prevScope = ctx ? ctx.scope : null;
      const scope = createScope(prevScope);
      if (ctx) ctx.scope = scope;
      let result;
      let error = null;
      try {
        result = await execBlockAsync(interp, stmt.body);
      } catch (e) {
        error = e;
      }
      if (error || (ctx && ctx.cancelled)) {
        for (const task of [...scope.pending]) task.cancel();
      }
      try {
        while (scope.pending.size > 0) {
          const pending = [...scope.pending];
          const outcome = await Promise.race(
            pending.map((task) =>
              task.promise.then(
                () => ({ task, error: null }),
                (error) => ({ task, error })
              )
            )
          );
          if (!error && outcome.error) {
            const task = outcome.task;
            if (task.state === 'failed' && !task.handled && !task.reported) {
              task.reported = true;
              error = outcome.error;
              for (const other of [...scope.pending]) other.cancel();
            }
          }
        }
        if (!error && ctx && ctx.cancelled) {
          error = new CancelledError('Task was cancelled');
        }
      } finally {
        if (ctx) ctx.scope = prevScope;
      }
      if (error) throw error;
      return result ?? NULL;
    }
    case PrintStmt: {
      assertMainThread(interp, 'print', stmt.line, stmt.column);
      const value = await evalAsync(interp, stmt.expression);
      const text = interp.stringify(value);
      interp._output(text);
      return new TextValue(text);
    }
    case ResultStmt: {
      const value = await evalAsync(interp, stmt.value);
      throw new ReturnSignal(value);
    }
    case ExpressionStmt: {
      return await evalAsync(interp, stmt.expression);
    }
    case VerbCall: {
      return await callVerbAsync(interp, stmt.verbName, stmt.args, stmt.line, stmt.column);
    }
    case MutationStmt: {
      return await execMutationAsync(interp, stmt);
    }
    case IfStmt: {
      if (interp.isTruthy(await evalAsync(interp, stmt.condition))) {
        await execBlockAsync(interp, stmt.thenBlock);
        return NULL;
      }
      if (stmt.elseIfs) {
        for (const elif of stmt.elseIfs) {
          if (interp.isTruthy(await evalAsync(interp, elif.condition))) {
            await execBlockAsync(interp, elif.body);
            return NULL;
          }
        }
      }
      if (stmt.elseBlock && stmt.elseBlock.length > 0) {
        await execBlockAsync(interp, stmt.elseBlock);
      }
      return NULL;
    }
    case WhileStmt: {
      let iterations = 0;
      while (interp.isTruthy(await evalAsync(interp, stmt.condition))) {
        if (++iterations > 10000) {
          throw new RuntimeError('While loop exceeded maximum iterations', stmt.line, stmt.column);
        }
        try {
          await execBlockAsync(interp, stmt.body);
        } catch (e) {
          if (e instanceof ContinueSignal) continue;
          if (e instanceof BreakSignal) break;
          throw e;
        }
      }
      return NULL;
    }
    case ForEveryStmt: {
      const collection = interp.env.lookup(stmt.collectionName);
      if (!collection || !(collection instanceof ListValue)) {
        throw new ProseTypeError(`"${stmt.collectionName}" is not a List`, stmt.line, stmt.column);
      }
      const d = interp.env.getDiscourse();
      d.mentionCollection(collection);
      for (const item of collection.items) {
        interp.env.define(stmt.iteratorVar, item);
        interp.env.define('each', item);
        d.loopItem = item;
        d.it = item;
        try {
          await execBlockAsync(interp, stmt.body);
        } catch (e) {
          if (e instanceof ContinueSignal) continue;
          if (e instanceof BreakSignal) break;
          throw e;
        }
      }
      d.loopItem = null;
      return NULL;
    }
    case RangeForStmt: {
      const from = interp.toNumber(await evalAsync(interp, stmt.fromExpr));
      const to = interp.toNumber(await evalAsync(interp, stmt.toExpr));
      for (let i = from; i <= to; i++) {
        interp.env.define('each', new NumberValue(i));
        try {
          await execBlockAsync(interp, stmt.body);
        } catch (e) {
          if (e instanceof ContinueSignal) continue;
          if (e instanceof BreakSignal) break;
          throw e;
        }
      }
      return NULL;
    }
    case TryStmt: {
      let result;
      let error = null;
      try {
        result = await execBlockAsync(interp, stmt.tryBlock);
      } catch (e) {
        if (isControlSignal(e)) {
          error = e;
        } else {
          if (stmt.errorVar) {
            const errMsg = e instanceof ProseError ? e.toString() : e.message;
            interp.env.define(stmt.errorVar, new TextValue(errMsg));
          }
          const catchEnv = interp.env.pushScope();
          if (stmt.errorVar) {
            const errMsg = e instanceof ProseError ? e.toString() : e.message;
            catchEnv.define(stmt.errorVar, new TextValue(errMsg));
          }
          const catchInterp = interp._child(catchEnv);
          catchInterp.outputBuffer = interp.outputBuffer;
          try {
            await execBlockAsync(catchInterp, stmt.catchBlock);
          } catch (ce) {
            error = ce;
          }
        }
      }
      if (stmt.finallyBlock && stmt.finallyBlock.length > 0) {
        try {
          await execBlockAsync(interp, stmt.finallyBlock);
        } catch (fe) {
          error = fe;
        }
      }
      if (error) throw error;
      return result ?? NULL;
    }
    case SequenceStmt: {
      return await execBlockAsync(interp, stmt.statements);
    }
    case VerbDefinitionStmt: {
      return interp.execute(stmt);
    }
    case KeepStmt: {
      const source = await evalAsync(interp, stmt.sourceExpr);
      if (!(source instanceof ListValue)) {
        throw new RuntimeError('keep requires a List', stmt.line, stmt.column);
      }
      const kept = new ListValue();
      const dropped = new ListValue();
      const d = interp.env.getDiscourse();
      for (const item of source.items) {
        interp.env.define('each', item);
        d.loopItem = item;
        const cond = await evalAsync(interp, stmt.condition);
        if (interp.isTruthy(cond)) kept.push(item);
        else dropped.push(item);
      }
      d.loopItem = null;
      d.those = kept;
      d.others = dropped;
      d.mentionCollection(kept);
      return kept;
    }
    case WithStmt: {
      const target = await evalAsync(interp, stmt.targetExpr);
      const d = interp.env.getDiscourse();
      d.mentionPath(interp.stringify(target));
      d.it = target;
      await execBlockAsync(interp, stmt.body);
      return target;
    }
    case AliasStmt: {
      const target = await evalAsync(interp, stmt.targetExpr);
      const phrase = stmt.aliasWords.join(' ');
      interp.env.getDiscourse().registerEntity(target);
      interp.env.getDiscourse().alias(phrase, target);
      interp.env.define(phrase, target);
      interp.env.getDiscourse().it = target;
      return target;
    }
    case DictionarySetStmt: {
      const dict = interp.env.lookup(stmt.dictName);
      if (!dict || !(dict instanceof DictionaryValue)) {
        throw new NameError(`Dictionary "${stmt.dictName}" does not exist`, stmt.line, stmt.column);
      }
      const key = interp.stringify(await evalAsync(interp, stmt.key));
      const value = await evalAsync(interp, stmt.value);
      const previous = dict.get(key);
      dict.set(key, value);
      if (!interp._valuesEqual(previous, value)) {
        interp.env.fireWatchers(stmt.dictName, key, dict, value, interp);
      }
      return value;
    }
    case ListAddStmt: {
      let list = interp.env.lookup(stmt.listName);
      if (!list) {
        list = new ListValue();
        interp.env.define(stmt.listName, list);
      }
      if (!(list instanceof ListValue)) {
        throw new ProseTypeError(`"${stmt.listName}" is not a List`, stmt.line, stmt.column);
      }
      for (const itemExpr of stmt.items) list.push(await evalAsync(interp, itemExpr));
      interp.env.getDiscourse().nameCollection(stmt.listName, list);
      return list;
    }
    case QueryStmt: {
      const collection = interp.env.lookup(stmt.collection);
      if (!collection || !(collection instanceof ListValue)) {
        throw new ProseTypeError(`"${stmt.collection}" is not a List`, stmt.line, stmt.column);
      }
      const targetValue = interp.stringify(await evalAsync(interp, stmt.value));
      const results = new ListValue();
      for (const item of collection.items) {
        if (item instanceof EntityValue && item.blueprint === stmt.typeName) {
          const propVal = item.get(stmt.property);
          if (propVal && interp.stringify(propVal) === targetValue) results.push(item);
        }
      }
      interp.env.define(`query_result_${stmt.typeName}`, results);
      return results;
    }
    case UsingStmt: {
      const lit = new LiteralExpr('text', stmt.dslText, stmt.line, stmt.column);
      return await callVerbAsync(interp, stmt.verbName, [lit], stmt.line, stmt.column);
    }
    default:
      return interp.execute(stmt);
  }
}

export async function execBlockAsync(interp, statements) {
  let result = NULL;
  for (const stmt of statements || []) {
    if (!stmt) continue;
    result = await execAsync(interp, stmt);
  }
  return result;
}

async function execMutationAsync(interp, stmt) {
  const operand = await evalAsync(interp, stmt.value);

  if (stmt.operation === 'set') {
    interp._mentionValue(operand);
    if (stmt.indexExpr) {
      const list = interp.env.lookup(stmt.target);
      if (!(list instanceof ListValue)) {
        throw new ProseTypeError(`"${stmt.target}" is not a List`, stmt.line, stmt.column);
      }
      const idxVal = await evalAsync(interp, stmt.indexExpr);
      const i = Math.trunc(interp.toNumber(idxVal));
      const idx = i < 0 ? list.items.length + i : i;
      if (idx < 0 || idx >= list.items.length) {
        throw new RuntimeError(`Index ${i} out of range`, stmt.line, stmt.column);
      }
      const previous = list.items[idx];
      list.items[idx] = operand;
      if (!interp._valuesEqual(previous, operand)) {
        interp.env.fireVarWatchers(stmt.target, list, interp);
      }
      return operand;
    }
    if (operand instanceof DictionaryValue || operand instanceof EntityValue) {
      interp.env.getDiscourse().registerEntity(operand, stmt.entity ? null : stmt.target);
    }
    if (stmt.entity) {
      const entity = interp._resolveName(stmt.entity, stmt.line, stmt.column);
      const previous = getProperty(entity, stmt.target);
      if (!setProperty(entity, stmt.target, operand)) {
        throw new ProseTypeError(`"${stmt.entity}" is not an entity`, stmt.line, stmt.column);
      }
      interp.env.getDiscourse().registerEntity(entity);
      if (!interp._valuesEqual(previous, operand)) {
        interp.env.fireWatchers(stmt.entity, stmt.target, entity, operand, interp);
      }
    } else {
      const existing = interp.env.lookup(stmt.target);
      if (!existing) interp.env.define(stmt.target, operand);
      else interp.env.set(stmt.target, operand);
      if (!interp._valuesEqual(existing, operand)) {
        interp.env.fireVarWatchers(stmt.target, operand, interp);
      }
    }
    return operand;
  }

  let currentVal;
  let entity = null;
  if (stmt.entity) {
    entity = interp._resolveName(stmt.entity, stmt.line, stmt.column);
    currentVal = getProperty(entity, stmt.target);
    if (!currentVal) {
      throw new NameError(
        `Property "${stmt.target}" not found on ${stmt.entity}`,
        stmt.line,
        stmt.column
      );
    }
  } else {
    currentVal = interp.env.lookup(stmt.target);
    if (!currentVal) {
      throw new NameError(`"${stmt.target}" does not exist`, stmt.line, stmt.column);
    }
  }
  const currentNum = interp.toNumber(currentVal);
  const operandNum = interp.toNumber(operand);
  const newNum = stmt.operation === 'increase' ? currentNum + operandNum : currentNum - operandNum;
  const newVal = new NumberValue(newNum);
  interp.env.getDiscourse().mentionScalar(newVal);
  if (stmt.entity) {
    setProperty(entity, stmt.target, newVal);
    if (currentNum !== newNum) {
      interp.env.fireWatchers(stmt.entity, stmt.target, entity, newVal, interp);
    }
  } else {
    interp.env.set(stmt.target, newVal);
    if (currentNum !== newNum) {
      interp.env.fireVarWatchers(stmt.target, newVal, interp);
    }
  }
  return newVal;
}

export { cancelHandle };
