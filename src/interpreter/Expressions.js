/**
 * interpreter/Expressions.js - expressions that read values from outside the
 * program: parsed json, environment variables, and HTTP fetch.
 *
 * Extracted from Interpreter.js. Each function takes the interpreter so it can
 * evaluate sub-expressions and stringify values.
 */

import * as child_process from 'node:child_process';
import { NumberValue, TextValue, ListValue, DictionaryValue, NULL } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';

/**
 * Legacy parsed-json expression evaluation. New code uses `parse-json`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').JsonParseExpr} expr
 */
export function evalJsonParse(interp, expr) {
  const sourceVal = interp.evaluate(expr.sourceExpr);
  const jsonText = interp.stringify(sourceVal);
  try {
    const parsed = JSON.parse(jsonText);
    return jsonToValue(parsed);
  } catch (e) {
    throw new RuntimeError(`Invalid JSON: ${e.message}`, expr.line, expr.column);
  }
}

/**
 * Convert a json-parsed value to Prose values.
 * @param {unknown} jsVal
 * @returns {import('../core/Value.js').Value}
 */
export function jsonToValue(jsVal) {
  if (jsVal === null || jsVal === undefined) return NULL;
  if (typeof jsVal === 'number') return new NumberValue(jsVal);
  if (typeof jsVal === 'string') return new TextValue(jsVal);
  if (typeof jsVal === 'boolean') return new TextValue(String(jsVal));
  if (Array.isArray(jsVal)) {
    const list = new ListValue();
    for (const item of jsVal) list.push(jsonToValue(item));
    return list;
  }
  if (typeof jsVal === 'object') {
    const dict = new DictionaryValue();
    for (const [key, val] of Object.entries(jsVal)) {
      dict.set(key, jsonToValue(val));
    }
    return dict;
  }
  return new TextValue(String(jsVal));
}

/**
 * Legacy environment expression evaluation. New code uses `env`.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').EnvVarExpr} expr
 */
export function evalEnvVar(interp, expr) {
  const nameVal = interp.evaluate(expr.nameExpr);
  const varName = interp.stringify(nameVal);
  const value = process.env[varName] || '';
  return new TextValue(value);
}

/**
 * Fetch a URL and return its body as Text.
 * The URL travels through the environment, never interpolated into code.
 * @param {string} url
 * @param {string} [cwd]
 * @returns {TextValue}
 */
export function fetchUrl(url, cwd = process.cwd()) {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`the url must start with http:// or https://`);
  }
  const script =
    "const h = require(process.env.PROSE_FETCH_URL.startsWith('https') ? 'https' : 'http');" +
    "h.get(process.env.PROSE_FETCH_URL, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => console.log(d)); })" +
    ".on('error', e => { console.error(e.message); process.exit(1); });";
  const result = child_process.spawnSync('node', ['-e', script], {
    encoding: 'utf-8',
    timeout: 15000,
    windowsHide: true,
    env: { ...process.env, PROSE_FETCH_URL: url },
    cwd,
  });
  if (result.error || result.status !== 0) {
    throw new Error(result.stderr || 'HTTP request failed');
  }
  return new TextValue(result.stdout);
}

/**
 * Legacy `fetch` expression evaluator (kept for AST compatibility).
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').FetchExpr} expr
 */
export function evalFetch(interp, expr) {
  const url = interp.stringify(interp.evaluate(expr.urlExpr));
  try {
    return fetchUrl(url, interp.env.getCwd());
  } catch (e) {
    throw new RuntimeError(`Cannot fetch "${url}": ${e.message}`, expr.line, expr.column);
  }
}
