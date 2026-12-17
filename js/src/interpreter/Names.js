/**
 * interpreter/Names.js - variable and coreference resolution.
 *
 * Extracted from Interpreter.js. A name resolves through the scope chain
 * first, then through the discourse/entity graph.
 */

import { ANAPHOR_WORDS } from '../core/Vocabulary.js';
import { NameError, CoreferenceError } from '../core/Errors.js';
import { FunctionValue } from '../core/Value.js';

/**
 * A plain variable reference, an anaphor (`it`, `there`), or a phrase.
 * Variables and functions share one namespace: a variable binding wins,
 * otherwise a verb name resolves to a FunctionValue.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').VariableExpr} expr
 */
export function evalVariable(interp, expr) {
  if (ANAPHOR_WORDS.has(expr.name.toLowerCase())) {
    return interp.env
      .getDiscourse()
      .resolveAnaphor(expr.name, expr.line, expr.column, interp.env.getCwd());
  }
  const val = interp.env.lookup(expr.name);
  if (val === null) {
    const defs = interp.env.lookupVerbDefs(expr.name);
    if (defs && defs.length > 0) {
      return new FunctionValue(
        expr.name,
        defs.length === 1 ? defs[0] : null,
        defs.length > 1 ? defs : null
      );
    }
    try {
      return interp.env
        .getDiscourse()
        .resolvePhrase(expr.name.split(/\s+/), expr.line, expr.column);
    } catch (e) {
      if (e instanceof CoreferenceError) {
        throw new NameError(`Variable "${expr.name}" does not exist`, expr.line, expr.column);
      }
      throw e;
    }
  }
  interp._mentionValue(val);
  return val;
}

/**
 * `it`, `the active admin`, `the using number`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').CorefExpr} expr
 */
export function evalCoref(interp, expr) {
  const d = interp.env.getDiscourse();
  if (expr.kind === 'phrase') {
    // A name in scope (verb slot or alias) wins over the entity graph.
    const local = interp.env.lookup(expr.words.join(' '));
    if (local) return local;
    const v = d.resolvePhrase(expr.words, expr.line, expr.column);
    interp._mentionValue(v);
    return v;
  }
  if (expr.kind === 'role') {
    const joined = expr.words.join(' ');
    let v = interp.env.lookup(joined) || interp.env.lookup(expr.words[0]);
    if (!v) {
      v = d.resolvePhrase(expr.words, expr.line, expr.column);
    }
    return v;
  }
  if (expr.kind === 'number' && expr.words.length === 1 && expr.words[0] === 'number') {
    // In a taught verb, `the number` refers to the number slot.
    const slot = interp.env.lookup('number');
    if (slot) return slot;
  }
  return d.resolveAnaphor(expr.kind, expr.line, expr.column, interp.env.getCwd());
}
