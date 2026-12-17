/**
 * host.js - JavaScript host bridge for the Prose runtime.
 *
 * Register JS functions/values into Prose and call Prose verbs from JS.
 */

import {
  Value,
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
  FunctionValue,
  TaskValue,
  NULL,
} from './core/Value.js';
import { Environment, VerbDefinition } from './core/Environment.js';
import { ProseError, RuntimeError } from './core/Errors.js';
import { Lexer } from './lexer/Lexer.js';
import { Parser } from './parser/Parser.js';
import { Interpreter } from './interpreter/Interpreter.js';
import { invokeFunctionValue, invokeVerbDefs } from './interpreter/Verbs.js';
import { invokeVerbDefsAsync } from './interpreter/AsyncEvaluator.js';
import { awaitValue } from './interpreter/AsyncRuntime.js';

/** Convert a JavaScript value into a Prose Value. */
export function toProseValue(value, name = 'host-value') {
  if (value instanceof Value) return value;
  if (value === null || value === undefined) return NULL;
  if (typeof value === 'boolean') return new NumberValue(value ? 1 : 0);
  if (typeof value === 'number') return new NumberValue(value);
  if (typeof value === 'string') return new TextValue(value);
  if (Array.isArray(value)) {
    const list = new ListValue();
    for (const item of value) list.push(toProseValue(item, name));
    return list;
  }
  if (value instanceof Map) {
    const dict = new DictionaryValue();
    for (const [k, v] of value.entries()) dict.set(String(k), toProseValue(v, name));
    return dict;
  }
  if (typeof value === 'function') {
    const fnName = value.name || name;
    return new FunctionValue(fnName, makeHostDefinition(fnName, value));
  }
  if (typeof value === 'object') {
    const isPlain =
      Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null;
    if (isPlain) {
      const dict = new DictionaryValue();
      for (const [k, v] of Object.entries(value)) dict.set(k, toProseValue(v, name));
      return dict;
    }
    const blueprint = (value.constructor?.name || 'object').toLowerCase();
    const entity = new EntityValue(blueprint, value.name || String(value));
    for (const [k, v] of Object.entries(value)) {
      if (k === 'name') continue;
      try {
        entity.set(k, toProseValue(v, name));
      } catch {
        // skip unconvertible properties
      }
    }
    return entity;
  }
  return new TextValue(String(value));
}

/** Convert a Prose Value into a JavaScript value. */
export function fromProseValue(value, interpreter = null) {
  if (!(value instanceof Value)) return value;
  if (value === NULL) return null;
  if (value instanceof NumberValue) return value.value;
  if (value instanceof TextValue) return value.value;
  if (value instanceof ListValue) {
    return value.items.map((item) => fromProseValue(item, interpreter));
  }
  if (value instanceof DictionaryValue) {
    const out = {};
    for (const [k, v] of value.entries.entries()) out[k] = fromProseValue(v, interpreter);
    return out;
  }
  if (value instanceof EntityValue) {
    const out = { type: value.blueprint, name: value.name };
    for (const [k, v] of value.properties.entries()) out[k] = fromProseValue(v, interpreter);
    return out;
  }
  if (value instanceof FunctionValue && interpreter) {
    return (...args) => {
      const proseArgs = args.map((arg) => toProseValue(arg));
      const result = invokeFunctionValue(interpreter, value, proseArgs, 0, 0);
      if (result instanceof TaskValue) {
        return awaitValue(interpreter, result).then((v) => fromProseValue(v, interpreter));
      }
      if (result && typeof result.then === 'function') {
        return result.then((v) => fromProseValue(v, interpreter));
      }
      return fromProseValue(result, interpreter);
    };
  }
  if (value instanceof TaskValue) {
    if (interpreter)
      return awaitValue(interpreter, value).then((v) => fromProseValue(v, interpreter));
    return value.promise;
  }
  return value;
}

function makeHostDefinition(name, fn, env = null) {
  const def = new VerbDefinition(name, ['arg'], null, env);
  def.native = true;
  def.mapsOverList = false;
  def.host = true;
  def.execute = (args, _env, interp) => {
    const jsArgs = args.map((arg) => fromProseValue(arg, interp));
    let result;
    try {
      result = fn(...jsArgs);
    } catch (e) {
      if (e instanceof ProseError) throw e;
      throw new RuntimeError(e && e.message ? e.message : String(e));
    }
    if (result && typeof result.then === 'function') {
      return result.then((resolved) => toProseValue(resolved, name));
    }
    return toProseValue(result, name);
  };
  return def;
}

/** Register a JS function as a Prose verb. */
export function registerFunction(env, name, fn, options = {}) {
  if (typeof fn !== 'function') {
    throw new RuntimeError(`registerFunction expects a function for "${name}"`);
  }
  const def = makeHostDefinition(name, fn, env);
  def.mapsOverList = options.mapsOverList === true;
  env.defineVerb(name, def);
  return def;
}

/** Register a JS value as a Prose variable. */
export function registerValue(env, name, value) {
  const proseValue = toProseValue(value, name);
  if (env.lookup(name) === null) env.define(name, proseValue);
  else env.set(name, proseValue);
  return proseValue;
}

/** Register functions and simple values from a JS object/module namespace. */
export function registerModule(env, mod, prefix = '', names = null) {
  const keys = names || Object.keys(mod);
  const registered = {};
  for (const key of keys) {
    if (!(key in mod)) continue;
    const value = mod[key];
    const name = `${prefix}${key}`;
    if (typeof value === 'function') {
      registerFunction(env, name, value);
    } else if (
      value === null ||
      ['string', 'number', 'boolean'].includes(typeof value) ||
      Array.isArray(value) ||
      (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    ) {
      registerValue(env, name, value);
    } else {
      continue;
    }
    registered[key] = name;
  }
  return registered;
}

export class ProseRuntime {
  constructor(options = {}) {
    this.env = options.environment || new Environment();
    this.interpreter = new Interpreter(this.env, options);
  }

  registerFunction(name, fn, options = {}) {
    return registerFunction(this.env, name, fn, options);
  }

  registerValue(name, value) {
    return registerValue(this.env, name, value);
  }

  registerModule(mod, prefix = '', names = null) {
    return registerModule(this.env, mod, prefix, names);
  }

  getVariable(name) {
    return fromProseValue(this.env.lookup(name), this.interpreter);
  }

  setVariable(name, value) {
    const proseValue = toProseValue(value, name);
    if (this.env.lookup(name) === null) this.env.define(name, proseValue);
    else this.env.set(name, proseValue);
    return fromProseValue(proseValue, this.interpreter);
  }

  parse(source, filename = '<input>') {
    return new Parser(new Lexer(source, filename).tokenize()).parse();
  }

  run(source, filename = '<input>') {
    return this.interpreter.interpret(this.parse(source, filename));
  }

  runSync(source, filename = '<input>') {
    const result = this.run(source, filename);
    if (result && typeof result.then === 'function') {
      throw new RuntimeError('Program uses async features; use runAsync() instead');
    }
    return result;
  }

  async runAsync(source, filename = '<input>') {
    const result = this.run(source, filename);
    if (result && typeof result.then === 'function') return await result;
    return result;
  }

  callVerb(name, ...args) {
    const defs = this.env.lookupVerbDefs(name);
    if (!defs || defs.length === 0) throw new RuntimeError(`Verb "${name}" is not defined`);
    const proseArgs = args.map((arg) => toProseValue(arg));
    const result = invokeVerbDefs(this.interpreter, name, defs, proseArgs, 0, 0);
    if (result instanceof TaskValue)
      return awaitValue(this.interpreter, result).then((v) => fromProseValue(v, this.interpreter));
    if (result && typeof result.then === 'function') {
      return result.then((v) => fromProseValue(v, this.interpreter));
    }
    return fromProseValue(result, this.interpreter);
  }

  async callVerbAsync(name, ...args) {
    const defs = this.env.lookupVerbDefs(name);
    if (!defs || defs.length === 0) throw new RuntimeError(`Verb "${name}" is not defined`);
    const proseArgs = args.map((arg) => toProseValue(arg));
    let result = await invokeVerbDefsAsync(this.interpreter, name, defs, proseArgs, 0, 0);
    if (result instanceof TaskValue || (result && typeof result.then === 'function')) {
      result = await awaitValue(this.interpreter, result);
    }
    return fromProseValue(result, this.interpreter);
  }
}

export function createRuntime(options = {}) {
  return new ProseRuntime(options);
}

export function runSource(source, filename = '<input>', options = {}) {
  return createRuntime(options).run(source, filename);
}

export async function runSourceAsync(source, filename = '<input>', options = {}) {
  return createRuntime(options).runAsync(source, filename);
}
