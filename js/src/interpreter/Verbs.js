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
 * Type-match strength for overload specificity: 3 exact builtin/blueprint,
 * 2 dictionary type property or exact alias, 1 alias suffix match, 0 no match.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../core/Value.js').Value} arg
 * @param {string} typeName
 */
export function matchTypeStrength(interp, arg, typeName) {
  if (!arg) return 0;
  if (typeName === 'number') return arg instanceof NumberValue ? 3 : 0;
  if (typeName === 'text') return arg instanceof TextValue ? 3 : 0;
  if (typeName === 'list') return arg instanceof ListValue ? 3 : 0;
  if (typeName === 'dictionary') return arg instanceof DictionaryValue ? 3 : 0;
  if (arg instanceof EntityValue && arg.blueprint === typeName) return 3;
  let best = 0;
  if (arg instanceof DictionaryValue) {
    const ty = arg.get('type');
    if (ty && interp.stringify(ty) === typeName) best = Math.max(best, 2);
  }
  const rec = interp.env.getDiscourse().entityFor(arg);
  if (rec) {
    if (rec.aliases.has(typeName)) best = Math.max(best, 2);
    for (const alias of rec.aliases) {
      const parts = alias.split(/\s+/);
      if (parts[parts.length - 1] === typeName) best = Math.max(best, 1);
    }
  }
  return best;
}

/** Format evaluated argument types for overload errors. */
function describeArgTypes(args) {
  return `(${args
    .map((arg) => (arg && typeof arg.typeName === 'function' ? arg.typeName() : 'nothing'))
    .join(', ')})`;
}

/** Format a verb definition signature for overload errors. */
function describeVerbSignature(def) {
  if (Array.isArray(def.slots)) return `(${def.slots.map((slot) => slot.type).join(', ')})`;
  if (Array.isArray(def.params)) return `(${def.params.join(', ')})`;
  return '(...)';
}

/** Build the error raised when no overload matches evaluated arguments. */
export function noOverloadError(verbName, defs, args, line, column) {
  const expected = defs.map(describeVerbSignature).join(' or ');
  return new TypeError(
    `Verb "${verbName}" has no matching overload for ${describeArgTypes(args)}; expected ${expected}`,
    line,
    column
  );
}

/** Build the error raised when multiple overloads match equally well. */
function ambiguousOverloadError(verbName, matches, args, line, column) {
  const options = matches.map((match) => describeVerbSignature(match.def)).join(' or ');
  return new TypeError(
    `Verb "${verbName}" is ambiguous for ${describeArgTypes(args)}; matches ${options}`,
    line,
    column
  );
}

/** Find overloads whose arity and slot types match the evaluated arguments. */
function matchOverloadCandidates(interp, defs, args) {
  const matches = [];
  for (const def of defs) {
    if (def.native) {
      matches.push({ def, strengths: args.map(() => 0) });
      continue;
    }
    const slots = Array.isArray(def.slots)
      ? def.slots
      : (def.params || []).map((param) => ({ type: param, role: null }));
    if (slots.length !== args.length) continue;
    const strengths = [];
    let ok = true;
    for (let i = 0; i < slots.length; i++) {
      const strength = matchTypeStrength(interp, args[i], slots[i].type);
      if (strength === 0) {
        ok = false;
        break;
      }
      strengths.push(strength);
    }
    if (ok) matches.push({ def, strengths });
  }
  return matches;
}

/** Pick the unique candidate that dominates every other match, or null. */
function pickMostSpecificOverload(matches) {
  for (const candidate of matches) {
    let dominatesAll = true;
    for (const other of matches) {
      if (other === candidate) continue;
      let strictly = false;
      let ok = true;
      for (let i = 0; i < candidate.strengths.length; i++) {
        if (candidate.strengths[i] < other.strengths[i]) {
          ok = false;
          break;
        }
        if (candidate.strengths[i] > other.strengths[i]) strictly = true;
      }
      if (!ok || !strictly) {
        dominatesAll = false;
        break;
      }
    }
    if (dominatesAll) return candidate.def;
  }
  return null;
}

/**
 * Select an overload for evaluated arguments. A single definition is returned
 * directly so existing type-error behavior and list mapping stay unchanged.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {object[]} defs
 * @param {import('../core/Value.js').Value[]} args
 * @param {number} line
 * @param {number} column
 */
export function selectOverload(interp, verbName, defs, args, line, column) {
  if (defs.length === 1) return defs[0];
  const matches = matchOverloadCandidates(interp, defs, args);
  if (matches.length === 0) throw noOverloadError(verbName, defs, args, line, column);
  if (matches.length === 1) return matches[0].def;
  const best = pickMostSpecificOverload(matches);
  if (best) return best;
  throw ambiguousOverloadError(verbName, matches, args, line, column);
}

/**
 * Like `selectOverload`, but returns null instead of throwing when nothing
 * matches. Ambiguity still throws because it is not a missing-overload case.
 */
export function trySelectOverload(interp, verbName, defs, args, line, column) {
  if (defs.length === 1) return defs[0];
  const matches = matchOverloadCandidates(interp, defs, args);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0].def;
  const best = pickMostSpecificOverload(matches);
  if (best) return best;
  throw ambiguousOverloadError(verbName, matches, args, line, column);
}

/**
 * Invoke a resolved overload set with already-evaluated arguments. When no
 * overload accepts a list as its first argument, map the list element-wise and
 * dispatch each item independently.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {object[]} defs
 * @param {import('../core/Value.js').Value[]} args
 * @param {number} line
 * @param {number} column
 */
export function invokeVerbDefs(interp, verbName, defs, args, line, column) {
  if (defs.length === 1) return applyVerb(interp, verbName, defs[0], args, line, column);
  const def = trySelectOverload(interp, verbName, defs, args, line, column);
  if (def) return applyVerb(interp, verbName, def, args, line, column);
  if (args.length > 0 && args[0] instanceof ListValue) {
    const rest = args.slice(1);
    const out = new ListValue();
    for (const item of args[0].items) {
      const itemArgs = [item, ...rest];
      const itemDef = selectOverload(interp, verbName, defs, itemArgs, line, column);
      out.push(applyVerb(interp, verbName, itemDef, itemArgs, line, column));
    }
    finishVerbResult(interp, verbName, out);
    return out;
  }
  throw noOverloadError(verbName, defs, args, line, column);
}

/**
 * Call a named verb with already-evaluated arguments.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} verbName
 * @param {import('../core/Value.js').Value[]} args
 * @param {number} line
 * @param {number} column
 */
export function invokeVerb(interp, verbName, args, line, column) {
  const defs = interp.env.lookupVerbDefs(verbName);
  if (!defs || defs.length === 0) {
    throw new NameError(`Verb "${verbName}" is not defined`, line, column);
  }
  return invokeVerbDefs(interp, verbName, defs, args, line, column);
}

/**
 * Invoke a first-class function value (closure or named overloaded verb).
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../core/Value.js').FunctionValue} fn
 * @param {import('../core/Value.js').Value[]} args
 * @param {number} line
 * @param {number} column
 */
export function invokeFunctionValue(interp, fn, args, line, column) {
  if (fn.defs && fn.defs.length > 1) {
    return invokeVerbDefs(interp, fn.name, fn.defs, args, line, column);
  }
  if (fn.def) return applyVerb(interp, fn.name, fn.def, args, line, column);
  const defs = interp.env.lookupVerbDefs(fn.name);
  if (defs && defs.length > 0) {
    return invokeVerbDefs(interp, fn.name, defs, args, line, column);
  }
  throw new NameError(`Verb "${fn.name}" is not defined`, line, column);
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
  return invokeVerb(interp, verbName, args, line, column);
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
