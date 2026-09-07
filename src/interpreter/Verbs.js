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
 * Map a verb over a list when the verb wants a scalar (text/number).
 * @param {object} def
 * @param {import('../core/Value.js').Value[]} args
 */
export function shouldMapOverList(def, args) {
  if (!args.length || !(args[0] instanceof ListValue)) return false;
  if (def.native) {
    const p = String(def.params[0] || '');
    return p === 'text' || p === 'n' || p === 'user';
  }
  const slot = (def.slots && def.slots[0]) || (def.params[0] ? { type: def.params[0] } : null);
  if (!slot) return false;
  const t = String(slot.type);
  return t === 'text' || t === 'number';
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
      verbEnv.define(`${slot.role} number`, arg);
      verbEnv.define(`${slot.role} ${slot.type}`, arg);
      verbEnv.define(`the ${slot.role} number`, arg);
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
 * A taught verb used infix: `3 is ready for 3`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').InfixVerbExpr} expr
 */
export function evalInfixVerb(interp, expr) {
  const names = [];
  const raw = expr.verbName;
  names.push(raw);
  if (String(raw).startsWith('is ')) names.push(raw.slice(3).trim());
  else names.push('is ' + raw);
  let lastErr = null;
  for (const n of names) {
    if (!interp.env.lookupVerb(n)) continue;
    try {
      return callVerb(interp, n, [expr.left, expr.right], expr.line, expr.column);
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) throw lastErr;
  throw new NameError(`Verb "${raw}" is not defined`, expr.line, expr.column);
}
