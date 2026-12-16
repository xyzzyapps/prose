/**
 * interpreter/Verbs.js - calling and applying verbs.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate arguments, look up the verb, and run the body in a child scope.
 */

import {
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
  NULL,
} from '../core/Value.js';
import { Environment } from '../core/Environment.js';
import { ProseError, RuntimeError, TypeError, NameError } from '../core/Errors.js';
import { ReturnSignal } from './Signals.js';

/**
 * The value a bare verb call takes: the loop item, then the last value.
 * @param {import('./Interpreter.js').Interpreter} interp
 */
export function impliedValue(interp) {
  const d = interp.env.getDiscourse();
  if (d.loopItem) return d.loopItem;
  if (d.last) return d.last;
  if (d.it) return d.it;
  if (d.those) return d.those;
  return null;
}

/**
 * Map a verb over a list when its first input expects a non-list value.
 * Native verbs declare this explicitly with `mapsOverList` metadata.
 * @param {object} def
 * @param {import('../core/Value.js').Value[]} args
 */
export function shouldMapOverList(def, args) {
  if (!args.length || !(args[0] instanceof ListValue)) return false;
  if (def.native) return def.mapsOverList === true;
  const slots = def.slots && def.slots.length ? def.slots : def.params.map((p) => ({ type: p }));
  if (!slots.length) return false;
  return slots[0].type !== 'list' && slots[0].type !== 'dictionary';
}

/**
 * call a verb by name with argument expressions.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {import('../parser/AST.js').Expr[]} argExprs
 * @param {number} line
 * @param {number} column
 * @param {import('../core/Value.js').Value|null} implied
 */
export function callVerb(interp, verbName, argExprs, line, column, implied = null) {
  // Evaluate arguments
  let args = argExprs.map((e) => interp.evaluate(e));
  if (implied != null) {
    args = [implied, ...args];
  } else if (args.length === 0) {
    const last = impliedValue(interp);
    if (last) args = [last];
  }

  const def = interp.env.lookupVerb(verbName);
  if (!def) {
    throw new NameError(`Verb "${verbName}" is not defined`, line, column);
  }

  return applyVerb(interp, verbName, def, args, line, column);
}

/**
 * Apply a resolved verb definition to evaluated arguments.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {object} def
 * @param {import('../core/Value.js').Value[]} args
 * @param {number} line
 * @param {number} column
 */
export function applyVerb(interp, verbName, def, args, line, column) {
  if (!def.native && def.worker && typeof interp._startWorkerTask === 'function') {
    return interp._startWorkerTask(verbName, def, args, line, column);
  }
  if (!def.native && def.async && typeof interp._startVerbTask === 'function') {
    return interp._startVerbTask(verbName, def, args, line, column);
  }
  if (shouldMapOverList(def, args)) {
    const rest = args.slice(1);
    const out = new ListValue();
    for (const item of args[0].items) {
      out.push(applyVerb(interp, verbName, def, [item, ...rest], line, column));
    }
    finishVerbResult(interp, verbName, out);
    return out;
  }

  if (def.native) {
    let result;
    try {
      result = def.execute(args, interp.env, interp);
    } catch (e) {
      if (e instanceof ProseError) throw e;
      throw new RuntimeError(e.message, line, column);
    }
    finishVerbResult(interp, verbName, result);
    return result;
  }

  // user-defined verb
  const verbEnv = new Environment(def.closure);

  const slots =
    def.slots && def.slots.length ? def.slots : def.params.map((p) => ({ type: p, role: null }));
  if (slots.length === 0) {
    if (args.length > 0) interp._mentionValue(args[0]);
  } else if (args.length < slots.length) {
    throw new TypeError(
      `Verb "${verbName}" expects ${slots.map((s) => s.type).join(', ')}`,
      line,
      column
    );
  }
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const arg = args[i];
    if (!argMatchesType(interp, arg, slot.type)) {
      throw new TypeError(
        `Verb "${verbName}" expected a ${slot.type}, got ${arg ? arg.typeName() : 'nothing'}`,
        line,
        column
      );
    }
    // Body refers by type: `the person`, `person's name`, `${person}`
    // The first slot of a type wins, so `the number` is the first number
    // even when a later role slot is also a number.
    if (!verbEnv.variables.has(slot.type)) {
      verbEnv.define(slot.type, arg);
    }
    if (slot.role) {
      verbEnv.define(slot.role, arg);
      verbEnv.define(`${slot.role} ${slot.type}`, arg);
    }
    interp.env.getDiscourse().registerEntity(arg, slot.type);
  }

  // execute the verb body
  const verbInterp = interp._child(verbEnv);
  verbInterp.outputBuffer = interp.outputBuffer; // Share output buffer

  try {
    verbInterp._executeBlock(def.body);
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
 * Record a verb's result for anaphora (`the split`, `the splitted value`).
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {import('../core/Value.js').Value} result
 */
export function finishVerbResult(interp, verbName, result) {
  interp._mentionValue(result);
  interp.env.getDiscourse().rememberVerbResult(verbName, result);
  return result;
}

/**
 * Does an argument satisfy a verb slot type?
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../core/Value.js').Value} arg
 * @param {string} typeName
 */
export function argMatchesType(interp, arg, typeName) {
  if (!arg) return false;
  const t = typeName;
  if (t === 'number') return arg instanceof NumberValue;
  if (t === 'text') return arg instanceof TextValue;
  if (t === 'list') return arg instanceof ListValue;
  if (t === 'dictionary') return arg instanceof DictionaryValue;
  if (arg instanceof EntityValue && arg.blueprint === t) return true;
  if (arg instanceof DictionaryValue) {
    const ty = arg.get('type');
    if (ty && interp.stringify(ty) === t) return true;
  }
  const rec = interp.env.getDiscourse().entityFor(arg);
  if (rec) {
    if (rec.aliases.has(t)) return true;
    for (const a of rec.aliases) {
      const parts = a.split(/\s+/);
      if (parts[parts.length - 1] === t) return true;
    }
  }
  return false;
}

/**
 * `left then Verb args` / `left | Verb args`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ThenExpr} expr
 */
export function evalThen(interp, expr) {
  const left = interp.evaluate(expr.left);
  return callVerb(interp, expr.verbName, expr.args, expr.line, expr.column, left);
}

/**
 * A comparator verb used infix: `x is divisible by y`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').InfixVerbExpr} expr
 */
export function evalInfixVerb(interp, expr) {
  return callVerb(interp, expr.verbName, [expr.left, expr.right], expr.line, expr.column);
}
