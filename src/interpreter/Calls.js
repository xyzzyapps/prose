/**
 * interpreter/Calls.js - inline verb/function calls.
 *
 * Extracted from Interpreter.js. Parentheses are grouping only in the new
 * grammar; the legacy `__paren__` branch is kept harmlessly.
 */

import { TextValue } from '../core/Value.js';
import { ExpressionStmt } from '../parser/AST.js';

/**
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').CallExpr} expr
 */
export function evalCallExpr(interp, expr) {
  if (expr.verbName === '__paren__') {
    // This is a parenthesized side-note
    // The first "argument" is actually a statement to evaluate
    const innerStmt = expr.args[0];
    if (!innerStmt) return new TextValue('');

    // execute the inner statement/expression
    let result;
    if (innerStmt instanceof ExpressionStmt) {
      result = interp.evaluate(innerStmt.expression);
    } else {
      result = interp.execute(innerStmt);
    }

    if (!result) return new TextValue('');
    return result;
  }

  // Regular inline verb call
  return interp._callVerb(expr.verbName, expr.args, expr.line, expr.column);
}
