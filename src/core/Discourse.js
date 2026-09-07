/**
 * core/Discourse.js - Anaphora and entity-graph tracking.
 */

import { NumberValue, TextValue, EntityValue, ListValue, DictionaryValue, NULL } from './Value.js';
import { CoreferenceError } from './Errors.js';

export const ANAPHORS = new Set(['it', 'there', 'here', 'those', 'others', '_']);

export class DiscourseState {
  constructor() {
    this.clock = 0;
    /** @type {import('./Value.js').Value|null} last scalar (or loop/keep item) */
    this.it = null;
    /** @type {ListValue|null} */
    this.those = null;
    /** @type {ListValue} */
    this.others = new ListValue();
    /** @type {Map<string, ListValue>} variable name → list, for `the third admin` */
    this.namedLists = new Map();
    /** @type {Map<string, import('./Value.js').Value>} verb noun/-ed → last result */
    this.verbResults = new Map();
    /** @type {TextValue|null} last file/folder path */
    this.there = null;
    /** @type {NumberValue|null} */
    this.lastNumber = null;
    /** @type {{ value: import('./Value.js').Value, gen: number, aliases: Set<string>, varName: string|null }[]} */
    this.entities = [];
    /** @type {Map<import('./Value.js').Value, object>} identity index into entities */
    this.entityIndex = new Map();
    /** Oldest records are evicted past this size. */
    this.maxEntities = 10000;
    /** current keep/loop item (overrides `it` while set) */
    this.loopItem = null;
    /** @type {import('./Value.js').Value|null} last mentioned value (point-free) */
    this.last = null;
  }

  tick() {
    return ++this.clock;
  }

  mentionScalar(value) {
    if (!value) return;
    this.last = value;
    if (value instanceof NumberValue) {
      this.it = value;
      this.lastNumber = value;
    } else if (value instanceof TextValue) {
      this.it = value;
    } else if (value instanceof EntityValue || value instanceof DictionaryValue) {
      this.it = value;
    } else if (value instanceof ListValue) {
      this.it = value;
    }
  }

  mentionCollection(list) {
    if (!(list instanceof ListValue)) return;
    this.those = list;
    this.last = list;
    this.it = list;
  }

  /**
   * Remember a named list so `the third admin` can index `admins`.
   * dictionary and entity items are also registered on the graph.
   */
  nameCollection(name, list) {
    if (!(list instanceof ListValue) || !name) return;
    this.namedLists.set(String(name), list);
    this.mentionCollection(list);
    for (const item of list.items) {
      if (item instanceof DictionaryValue || item instanceof EntityValue) {
        this.registerEntity(item);
      }
    }
  }

  mentionPath(pathStr) {
    if (pathStr == null || pathStr === '') return;
    this.there = new TextValue(String(pathStr));
  }

  /**
   * Register a dictionary or entity as a graph node.
   */
  registerEntity(value, varName = null) {
    if (!(value instanceof DictionaryValue) && !(value instanceof EntityValue)) return null;
    const existing = this.entityIndex.get(value);
    const gen = this.tick();
    this.it = value;
    if (existing) {
      existing.gen = gen;
      if (varName) {
        existing.varName = varName;
        existing.aliases.add(varName);
      }
      return existing;
    }
    const aliases = new Set();
    if (varName) aliases.add(varName);
    if (value instanceof EntityValue && value.name) aliases.add(value.name);
    const rec = { value, gen, aliases, varName };
    this.entities.push(rec);
    this.entityIndex.set(value, rec);
    this._pruneEntities();
    return rec;
  }

  /** The graph record for a value, if it is registered. */
  entityFor(value) {
    return this.entityIndex.get(value) || null;
  }

  /** Drop the oldest records so a long session cannot grow without bound. */
  _pruneEntities() {
    while (this.entities.length > this.maxEntities) {
      let oldest = 0;
      for (let i = 1; i < this.entities.length; i++) {
        if (this.entities[i].gen < this.entities[oldest].gen) oldest = i;
      }
      const [rec] = this.entities.splice(oldest, 1);
      this.entityIndex.delete(rec.value);
    }
  }

  alias(phrase, value) {
    const key = normalizePhrase(phrase);
    let rec = this.entityFor(value);
    if (!rec) rec = this.registerEntity(value, null);
    if (rec) rec.aliases.add(key);
    return rec;
  }

  /**
   * after a verb runs, its result is `the split` / `the splitted value`.
   */
  rememberVerbResult(verbName, value) {
    if (!value || value === NULL) return;
    const keys = verbResultKeys(verbName);
    for (const k of keys) this.verbResults.set(k, value);
    if (value instanceof ListValue) {
      for (const k of keys) this.namedLists.set(k, value);
      this.mentionCollection(value);
    }
    this.mentionScalar(value);
    if (value instanceof DictionaryValue || value instanceof EntityValue) {
      const rec = this.registerEntity(value);
      if (rec) for (const k of keys) rec.aliases.add(k);
    }
  }

  /**
   * Resolve `it` / `there` / `here` / `those` / `others` / `the number`.
   */
  resolveAnaphor(kind, line = 0, column = 0, cwd = process.cwd()) {
    const k = kind.toLowerCase();
    if (k === 'it' || k === '_') {
      if (this.loopItem) return this.loopItem;
      if (this.it) return this.it;
      throw new CoreferenceError('Nothing for "it" to refer to', line, column);
    }
    if (k === 'there') {
      if (this.there) return this.there;
      throw new CoreferenceError('Nothing for "there" to refer to', line, column);
    }
    if (k === 'here') {
      return new TextValue(cwd);
    }
    if (k === 'those') {
      if (this.those) return this.those;
      throw new CoreferenceError('Nothing for "those" to refer to', line, column);
    }
    if (k === 'others') {
      return this.others;
    }
    if (k === 'number' || k === 'nearest number') {
      if (this.lastNumber) return this.lastNumber;
      throw new CoreferenceError('No number has been mentioned yet', line, column);
    }
    return null;
  }

  /**
   * Resolve a phrase such as "active admin", "third admin", or "current client".
   */
  resolvePhrase(words, line = 0, column = 0) {
    const filtered = words.filter((w) => w && !['the', 'a', 'an'].includes(w.toLowerCase()));
    if (filtered.length === 0) {
      throw new CoreferenceError('Empty coreference phrase', line, column);
    }

    const { ordinal, rest } = splitOrdinal(filtered);
    const matchWords = rest.length > 0 ? rest : filtered;
    const phrase = normalizePhrase(matchWords.join(' '));
    const content = stripResultNouns(matchWords);

    // `the first` / `the second` with no noun → last list (`those`)
    if (ordinal !== null && rest.length === 0) {
      const list =
        this.those instanceof ListValue
          ? this.those
          : this.last instanceof ListValue
            ? this.last
            : null;
      if (list && list.items.length > 0) {
        return pickFromList(list, ordinal, filtered, line, column);
      }
    }

    // `the third admin` / `the first splitted value` → named list or last verb result
    if (content.length >= 1) {
      const list = lookupNamedList(this.namedLists, content.join(' '));
      if (list && list.items.length > 0 && ordinal !== null) {
        return pickFromList(list, ordinal, filtered, line, column);
      }
      const named = lookupVerbResult(this.verbResults, content);
      if (named) {
        if (ordinal !== null && named instanceof ListValue) {
          return pickFromList(named, ordinal, filtered, line, column);
        }
        return named;
      }
      if (list && ordinal === null) return list;
    }

    // Alias exact match
    const aliasHits = this.entities.filter((e) => e.aliases.has(phrase));
    if (aliasHits.length > 0) {
      return pickHits(aliasHits, ordinal, filtered, line, column);
    }

    const hits = this.entities.filter((e) => phraseMatches(e, rest.length > 0 ? rest : filtered));
    if (hits.length === 0) {
      throw new CoreferenceError(`Cannot resolve "the ${filtered.join(' ')}"`, line, column);
    }
    return pickHits(hits, ordinal, filtered, line, column);
  }
}

const ORDINALS = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  last: -1,
};

function parseOrdinal(word) {
  if (!word) return null;
  const w = String(word).toLowerCase();
  if (ORDINALS[w] != null) return ORDINALS[w];
  const m = w.match(/^(\d+)(st|nd|rd|th)$/);
  if (m) {
    const n = Number(m[1]);
    return n > 0 ? n : null;
  }
  return null;
}

function splitOrdinal(words) {
  let ordinal = null;
  const rest = [];
  for (const w of words) {
    const o = parseOrdinal(w);
    if (o !== null && ordinal === null) ordinal = o;
    else rest.push(w);
  }
  return { ordinal, rest };
}

const RESULT_NOUNS = new Set([
  'value',
  'values',
  'result',
  'results',
  'item',
  'items',
  'output',
  'outputs',
  'one',
  'ones',
]);

const IRREGULAR_PARTICIPLES = {
  split: 'split',
  keep: 'kept',
  write: 'written',
  read: 'read',
  make: 'made',
  run: 'run',
  set: 'set',
  put: 'put',
  cut: 'cut',
  find: 'found',
  get: 'got',
  give: 'given',
  take: 'taken',
  see: 'seen',
  do: 'done',
  go: 'gone',
  say: 'said',
  send: 'sent',
  leave: 'left',
  build: 'built',
  catch: 'caught',
  teach: 'taught',
  think: 'thought',
  bring: 'brought',
  buy: 'bought',
};

function stripResultNouns(words) {
  const out = words.filter((w) => !RESULT_NOUNS.has(String(w).toLowerCase()));
  return out.length > 0 ? out : words;
}

function doublesFinalConsonant(s) {
  return /[^aeiou][aeiou][bcdfghjklmnpqrstvz]$/.test(s);
}

function regularPast(stem) {
  const s = String(stem).toLowerCase();
  if (s.endsWith('e')) return s + 'd';
  if (s.length > 1 && s.endsWith('y') && !'aeiou'.includes(s[s.length - 2])) {
    return s.slice(0, -1) + 'ied';
  }
  if (doublesFinalConsonant(s)) return s + s[s.length - 1] + 'ed';
  return s + 'ed';
}

function gerund(stem) {
  const s = String(stem).toLowerCase();
  if (s.endsWith('ie')) return s.slice(0, -2) + 'ying';
  if (s.endsWith('e') && !s.endsWith('ee') && s !== 'be') return s.slice(0, -1) + 'ing';
  if (doublesFinalConsonant(s)) return s + s[s.length - 1] + 'ing';
  return s + 'ing';
}

function verbResultKeys(verbName) {
  const stem = String(verbName).toLowerCase();
  const keys = new Set([stem, regularPast(stem), gerund(stem), pluralize(stem)]);
  if (IRREGULAR_PARTICIPLES[stem]) keys.add(IRREGULAR_PARTICIPLES[stem]);
  return [...keys];
}

function lookupVerbResult(verbResults, words) {
  const n = words.map((w) => String(w).toLowerCase()).join(' ');
  if (verbResults.has(n)) return verbResults.get(n);
  const stripped = stripResultNouns(words)
    .map((w) => String(w).toLowerCase())
    .join(' ');
  if (verbResults.has(stripped)) return verbResults.get(stripped);
  for (const c of [stripped, pluralize(stripped), singularize(stripped)]) {
    if (verbResults.has(c)) return verbResults.get(c);
  }
  return null;
}

function lookupNamedList(namedLists, noun) {
  const n = String(noun).trim();
  const words = n.split(/\s+/).filter(Boolean);
  const stripped = stripResultNouns(words).join(' ');
  const bases = [...new Set([n, stripped].filter(Boolean))];
  for (const b of bases) {
    for (const c of [b, pluralize(b), singularize(b)]) {
      const list = namedLists.get(c);
      if (list instanceof ListValue) return list;
    }
  }
  return null;
}

function pluralize(n) {
  if (n.endsWith('s')) return n;
  if (n.length > 1 && n.endsWith('y') && !'aeiou'.includes(n[n.length - 2])) {
    return n.slice(0, -1) + 'ies';
  }
  return n + 's';
}

function singularize(n) {
  if (n.endsWith('ies') && n.length > 3) return n.slice(0, -3) + 'y';
  if (n.endsWith('ses') && n.length > 3) return n.slice(0, -2);
  if (n.endsWith('s') && n.length > 1) return n.slice(0, -1);
  return n;
}

function pickFromList(list, ordinal, words, line, column) {
  const items = list.items;
  if (ordinal === -1) {
    if (items.length === 0) {
      throw new CoreferenceError(
        `Cannot resolve "the ${words.join(' ')}": the list is empty`,
        line,
        column
      );
    }
    return items[items.length - 1];
  }
  const idx = ordinal - 1;
  if (idx < 0 || idx >= items.length) {
    throw new CoreferenceError(
      `Cannot resolve "the ${words.join(' ')}": need item ${ordinal}, the list has ${items.length}`,
      line,
      column
    );
  }
  return items[idx];
}

function pickHits(hits, ordinal, words, line, column) {
  if (ordinal !== null) {
    const ordered = [...hits].sort((a, b) => a.gen - b.gen);
    if (ordinal === -1) return ordered[ordered.length - 1].value;
    const idx = ordinal - 1;
    if (idx < 0 || idx >= ordered.length) {
      throw new CoreferenceError(
        `Cannot resolve "the ${words.join(' ')}": need ${ordinal} match${ordinal === 1 ? '' : 'es'}, found ${ordered.length}`,
        line,
        column
      );
    }
    return ordered[idx].value;
  }
  return pickRecent(hits, words, line, column);
}

function pickRecent(hits, words, line, column) {
  let maxGen = -1;
  for (const h of hits) if (h.gen > maxGen) maxGen = h.gen;
  const top = hits.filter((h) => h.gen === maxGen);
  if (top.length > 1) {
    throw new CoreferenceError(
      `Ambiguous "the ${words.join(' ')}": ${top.length} equally recent matches`,
      line,
      column
    );
  }
  return top[0].value;
}

function normalizePhrase(s) {
  return String(s).trim().replace(/\s+/g, ' ');
}

function fieldMap(value) {
  /** @type {Map<string, string>} */
  const m = new Map();
  if (value instanceof DictionaryValue) {
    for (const [k, v] of value.entries) {
      m.set(k, valueToPlain(v));
    }
  }
  if (value instanceof EntityValue) {
    m.set('type', value.blueprint || '');
    m.set('name', value.name || '');
    for (const [k, v] of value.properties) {
      m.set(k, valueToPlain(v));
    }
  }
  return m;
}

function valueToPlain(v) {
  if (!v) return '';
  if (v instanceof NumberValue) return String(v.value);
  if (v instanceof TextValue) return v.value;
  return String(v);
}

/**
 * Each content word must match a field value, type, or alias fragment.
 */
function phraseMatches(rec, words) {
  const fields = fieldMap(rec.value);
  const type =
    fields.get('type') || (rec.value instanceof EntityValue ? rec.value.blueprint : '') || '';
  const aliasText = [...rec.aliases].join(' ');

  for (const w of words) {
    const wl = w.toLowerCase();
    let ok = false;
    if (type === w) ok = true;
    if (aliasText.split(/\s+/).includes(w)) ok = true;
    if (rec.varName && rec.varName === w) ok = true;
    for (const [, val] of fields) {
      if (String(val).toLowerCase() === wl) ok = true;
    }
    if (!ok) return false;
  }
  return true;
}

export function getProperty(value, propName) {
  if (!value) return null;
  if (value instanceof EntityValue) return value.get(propName);
  if (value instanceof DictionaryValue) return value.get(propName);
  return null;
}

export function setProperty(value, propName, val) {
  if (value instanceof EntityValue) {
    value.set(propName, val);
    return true;
  }
  if (value instanceof DictionaryValue) {
    value.set(propName, val);
    return true;
  }
  return false;
}
