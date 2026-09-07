/**
 * interpreter/Literals.js - literal and interpolated-string evaluation.
 *
 * Extracted from Interpreter.js. Interpolation resolves `${name}` segments
 * against the current scope and anaphora at evaluation time.
 */

import { NumberValue, TextValue } from '../core/Value.js';
import { ANAPHORS } from '../core/Discourse.js';

/**
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').LiteralExpr} expr
 */
export function evalLiteral(interp, expr) {
  switch (expr.valueType) {
    case 'number': {
      const n = new NumberValue(Number(expr.rawValue));
      interp.env.getDiscourse().mentionScalar(n);
      return n;
    }
    case 'text':
    case 'heredoc':
    case 'braceblock':
      return new TextValue(expr.rawValue);
    case 'interpolated':
      return evalInterpolated(interp, expr.rawValue);
    default:
      return new TextValue(expr.rawValue);
  }
}

/**
 * Expand an interpolated string from json segments.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} rawJson
 */
export function evalInterpolated(interp, rawJson) {
  try {
    const segments = JSON.parse(rawJson);
    let result = '';
    for (const seg of segments) {
      if (seg.t === 'text') {
        result += seg.v;
      } else if (seg.t === 'var') {
        let val = null;
        const n = seg.n;
        if (n === '_' || ANAPHORS.has(n.toLowerCase())) {
          try {
            val = interp.env
              .getDiscourse()
              .resolveAnaphor(n === '_' ? 'it' : n, 0, 0, interp.env.getCwd());
          } catch {
            val = interp.env.lookup('_');
          }
        }
        if (!val) val = interp.env.lookup(n);
        result += val ? interp.stringify(val) : '';
      }
    }
    return new TextValue(result);
  } catch {
    return new TextValue(rawJson);
  }
}
