/**
 * interpreter/Calls.js - function-call expression evaluation.
 */

import { FunctionValue } from '../core/Value.js';
import { TypeError as ProseTypeError } from '../core/Errors.js';
import { invokeFunctionValue } from './Verbs.js';

/**
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').CallExpr} expr
 */
export function evalCallExpr(interp, expr) {
  const local = interp.env.lookup(expr.verbName);
  if (local instanceof FunctionValue) {
    const args = expr.args.map((e) => interp.evaluate(e));
    return invokeFunctionValue(interp, local, args, expr.line, expr.column);
  }
  if (local !== null && local !== undefined) {
    throw new ProseTypeError(`"${expr.verbName}" is not a function`, expr.line, expr.column);
  }
  return interp._callVerb(expr.verbName, expr.args, expr.line, expr.column);
}
