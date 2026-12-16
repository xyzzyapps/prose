/**
 * interpreter/WorkerCodec.js - serialize AST nodes and simple Prose values for
 * worker_threads postMessage transport.
 */

import * as AST from '../parser/AST.js';
import { NumberValue, TextValue, ListValue, DictionaryValue, NULL } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';

/** @param {any} value */
export function serializeAst(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(serializeAst);
  if (typeof value !== 'object') return value;
  if (value instanceof RegExp) return { __regexp: value.source, flags: value.flags };
  if (value instanceof Map)
    return { __map: [...value.entries()].map(([k, v]) => [serializeAst(k), serializeAst(v)]) };
  if (value instanceof Set) return { __set: [...value].map(serializeAst) };
  if (value.constructor === Object) {
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith('_')) continue;
      out[key] = serializeAst(child);
    }
    return out;
  }
  const out = { __type: value.constructor.name };
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('_')) continue;
    out[key] = serializeAst(child);
  }
  return out;
}

/** @param {any} data */
export function deserializeAst(data) {
  if (data === null || data === undefined) return data;
  if (Array.isArray(data)) return data.map(deserializeAst);
  if (typeof data !== 'object') return data;
  if (data.__regexp) return new RegExp(data.__regexp, data.flags || '');
  if (data.__map)
    return new Map(data.__map.map(([k, v]) => [deserializeAst(k), deserializeAst(v)]));
  if (data.__set) return new Set(data.__set.map(deserializeAst));
  if (data.__type) {
    const Cls = AST[data.__type];
    if (!Cls) throw new RuntimeError(`Unknown AST node type "${data.__type}" in worker`);
    const obj = Object.create(Cls.prototype);
    for (const [key, child] of Object.entries(data)) {
      if (key === '__type') continue;
      obj[key] = deserializeAst(child);
    }
    return obj;
  }
  const out = {};
  for (const [key, child] of Object.entries(data)) out[key] = deserializeAst(child);
  return out;
}

/** @param {any} value */
export function serializeValue(value) {
  if (value === null || value === undefined || value === NULL) return { __value: 'null' };
  if (value instanceof NumberValue) return { __value: 'number', value: value.value };
  if (value instanceof TextValue) return { __value: 'text', value: value.value };
  if (value instanceof ListValue) {
    return { __value: 'list', items: value.items.map(serializeValue) };
  }
  if (value instanceof DictionaryValue) {
    return {
      __value: 'dictionary',
      entries: [...value.entries.entries()].map(([k, v]) => [k, serializeValue(v)]),
    };
  }
  throw new RuntimeError(
    `Cannot pass ${value.typeName ? value.typeName() : typeof value} to a worker`
  );
}

/** @param {any} data */
export function deserializeValue(data) {
  if (!data || data.__value === 'null') return NULL;
  switch (data.__value) {
    case 'number':
      return new NumberValue(data.value);
    case 'text':
      return new TextValue(data.value);
    case 'list': {
      const list = new ListValue();
      for (const item of data.items) list.push(deserializeValue(item));
      return list;
    }
    case 'dictionary': {
      const dict = new DictionaryValue();
      for (const [k, v] of data.entries) dict.set(k, deserializeValue(v));
      return dict;
    }
    default:
      throw new RuntimeError(`Unknown worker value kind "${data.__value}"`);
  }
}
