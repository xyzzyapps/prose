/**
 * interpreter/Access.js - property, field, index, and dictionary access.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate sub-expressions and update the discourse (last value).
 */

import { TextValue, ListValue, DictionaryValue } from '../core/Value.js';
import { RuntimeError, NameError, TypeError } from '../core/Errors.js';
import { getProperty } from '../core/Discourse.js';

/**
 * `alice's age` / `the name of alice`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').PropertyAccessExpr} expr
 */
export function evalPropertyAccess(interp, expr) {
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

/**
 * Legacy dictionary access node evaluation.
 * New code uses the `dict-get` builtin.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').DictionaryAccessExpr} expr
 */
export function evalDictionaryAccess(interp, expr) {
  const dict = interp.env.lookup(expr.dictName);
  if (!dict || !(dict instanceof DictionaryValue)) {
    throw new NameError(`Dictionary "${expr.dictName}" does not exist`, expr.line, expr.column);
  }
  const key = interp.evaluate(expr.key);
  const keyStr = interp.stringify(key);
  const val = dict.get(keyStr);
  if (val === null) {
    // Return empty text instead of error for graceful handling
    return new TextValue('');
  }
  return val;
}

/**
 * `xs[0]` / `xs at 0`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').IndexExpr} expr
 */
export function evalIndex(interp, expr) {
  const obj = interp.evaluate(expr.objectExpr);
  const idxVal = interp.evaluate(expr.indexExpr);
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
      throw new RuntimeError(`Index out of range`, expr.line, expr.column);
    }
    return new TextValue(obj.value[i]);
  }
  if (obj instanceof DictionaryValue) {
    const v = obj.get(interp.stringify(idxVal));
    return v ?? new TextValue('');
  }
  throw new TypeError('Cannot index this value', expr.line, expr.column);
}

/**
 * `ada.age` - field access, never a method call.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').FieldAccessExpr} expr
 */
export function evalField(interp, expr) {
  const obj = interp.evaluate(expr.objectExpr);
  const val = getProperty(obj, expr.field);
  if (val === null || val === undefined) {
    throw new NameError(`No field "${expr.field}"`, expr.line, expr.column);
  }
  interp._mentionValue(val);
  return val;
}

/**
 * `name of X`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').OfPropertyExpr} expr
 */
export function evalOfProperty(interp, expr) {
  const obj = interp.evaluate(expr.objectExpr);
  const val = getProperty(obj, expr.property);
  if (val === null || val === undefined) {
    throw new NameError(`Property "${expr.property}" does not exist`, expr.line, expr.column);
  }
  interp._mentionValue(val);
  return val;
}

/**
 * `dictionary of type is "user" and name is "Ada"`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').DictLiteralExpr} expr
 */
export function evalDictLiteral(interp, expr) {
  const dict = new DictionaryValue();
  for (const pair of expr.pairs) {
    dict.set(pair.key, interp.evaluate(pair.value));
  }
  interp.env.getDiscourse().registerEntity(dict);
  interp._mentionValue(dict);
  return dict;
}
