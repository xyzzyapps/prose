/**
 * interpreter/Operators.js - operator semantics for Prose expressions.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate operands and convert values.
 */

import { NumberValue, TextValue } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';

/**
 * Binary operators: concatenation, arithmetic, comparison, divisibility.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').BinaryOpExpr} expr
 */
export function evalBinaryOp(interp, expr) {
  const left = interp.evaluate(expr.left);
  const right = interp.evaluate(expr.right);
  return applyBinaryValues(interp, expr.op, left, right, expr.line, expr.column);
}

/**
 * Apply a binary operator to already-evaluated values.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} op
 * @param {any} left
 * @param {any} right
 * @param {number} [line]
 * @param {number} [column]
 */
export function applyBinaryValues(interp, op, left, right, line = 0, column = 0) {
  switch (op) {
    case 'followed_by':
      return new TextValue(interp.stringify(left) + interp.stringify(right));

    case 'greater_than':
      return new NumberValue(interp.toNumber(left) > interp.toNumber(right) ? 1 : 0);

    case 'less_than':
      return new NumberValue(interp.toNumber(left) < interp.toNumber(right) ? 1 : 0);

    case 'greater_equal':
      return new NumberValue(interp.toNumber(left) >= interp.toNumber(right) ? 1 : 0);

    case 'less_equal':
      return new NumberValue(interp.toNumber(left) <= interp.toNumber(right) ? 1 : 0);

    case 'equal_to':
      return new NumberValue(interp.stringify(left) === interp.stringify(right) ? 1 : 0);

    case 'not_equal_to':
      return new NumberValue(interp.stringify(left) !== interp.stringify(right) ? 1 : 0);

    case 'plus':
      if (left instanceof NumberValue && right instanceof NumberValue) {
        return new NumberValue(left.value + right.value);
      }
      return new TextValue(interp.stringify(left) + interp.stringify(right));

    case 'modulo':
      return new NumberValue(interp.toNumber(left) % interp.toNumber(right));

    case 'minus':
      return new NumberValue(interp.toNumber(left) - interp.toNumber(right));

    case 'times':
      return new NumberValue(interp.toNumber(left) * interp.toNumber(right));

    case 'divided_by': {
      const den = interp.toNumber(right);
      if (den === 0) {
        throw new RuntimeError('Division by zero', line, column);
      }
      return new NumberValue(interp.toNumber(left) / den);
    }

    default:
      throw new RuntimeError(`Unknown binary operator: ${op}`, line, column);
  }
}

/**
 * Short-circuit `and` / `or`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').LogicalExpr} expr
 */
export function evalLogical(interp, expr) {
  const left = interp.evaluate(expr.left);
  const leftTruthy = interp.isTruthy(left);

  if (expr.op === 'and') {
    if (!leftTruthy) return new NumberValue(0);
    const right = interp.evaluate(expr.right);
    return new NumberValue(interp.isTruthy(right) ? 1 : 0);
  }
  // 'or'
  if (leftTruthy) return new NumberValue(1);
  const right = interp.evaluate(expr.right);
  return new NumberValue(interp.isTruthy(right) ? 1 : 0);
}

/**
 * Prefix `not` / `!`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').UnaryExpr} expr
 */
export function evalUnary(interp, expr) {
  const v = interp.evaluate(expr.operand);
  return applyUnaryValue(interp, expr.op, v, expr.line, expr.column);
}

/**
 * Apply a unary operator to an already-evaluated value.
 */
export function applyUnaryValue(interp, op, v, line = 0, column = 0) {
  if (op === 'not') {
    return new NumberValue(interp.isTruthy(v) ? 0 : 1);
  }
  throw new RuntimeError(`Unknown unary op ${op}`, line, column);
}
