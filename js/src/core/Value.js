/**
 * core/Value.js - Runtime value types for the Prose language.
 *
 * Prose has these value types:
 *   - NumberValue: integers and floats
 *   - TextValue: strings
 *   - EntityValue: object instances with a blueprint name and properties
 *   - ListValue: ordered collections
 *   - DictionaryValue: key-value maps
 *   - NullValue: represents nothing/null
 *   - ReactiveWatcher: a callback registered with whenever
 */

export class Value {
  /** @returns {string} */
  typeName() {
    return 'value';
  }

  /** @returns {string} debug representation */
  toString() {
    return '<value>';
  }

  /** @returns {boolean} */
  isTruthy() {
    return true;
  }
}

// ---------------------------------------------------------------------------
// NumberValue
// ---------------------------------------------------------------------------

export class NumberValue extends Value {
  /** @param {number} value */
  constructor(value) {
    super();
    this.value = Number(value);
  }

  typeName() {
    return 'number';
  }
  toString() {
    return String(this.value);
  }
  isTruthy() {
    return this.value !== 0;
  }
}

// ---------------------------------------------------------------------------
// TextValue
// ---------------------------------------------------------------------------

export class TextValue extends Value {
  /** @param {string} value */
  constructor(value) {
    super();
    this.value = String(value);
  }

  typeName() {
    return 'text';
  }
  toString() {
    return this.value;
  }
  isTruthy() {
    return this.value.length > 0;
  }
}

// ---------------------------------------------------------------------------
// EntityValue  (class instances / objects)
// ---------------------------------------------------------------------------

export class EntityValue extends Value {
  /**
   * @param {string} blueprint  e.g. "user", "account"
   * @param {string} name       instance name, e.g. "alice"
   * @param {Map<string, Value>} [properties]
   */
  constructor(blueprint, name, properties = new Map()) {
    super();
    this.blueprint = blueprint;
    this.name = name;
    this.properties = properties; // Map<string, Value>
  }

  typeName() {
    return this.blueprint;
  }

  /** Get a property by exact name */
  get(propName) {
    return this.properties.has(propName) ? this.properties.get(propName) : null;
  }

  /** set a property */
  set(propName, value) {
    this.properties.set(propName, value);
  }

  toString() {
    const props = [...this.properties.entries()].map(([k, v]) => `${k}: ${v}`).join(', ');
    return `${this.blueprint}(${this.name}){${props}}`;
  }

  isTruthy() {
    return true;
  }
}

// ---------------------------------------------------------------------------
// ListValue
// ---------------------------------------------------------------------------

export class ListValue extends Value {
  /** @param {Value[]} items */
  constructor(items = []) {
    super();
    this.items = items;
  }

  typeName() {
    return 'list';
  }
  toString() {
    return `[${this.items.map((i) => i.toString()).join(', ')}]`;
  }
  isTruthy() {
    return this.items.length > 0;
  }

  push(item) {
    this.items.push(item);
  }
  /** @returns {number} */
  get length() {
    return this.items.length;
  }
}

// ---------------------------------------------------------------------------
// DictionaryValue (key-value map)
// ---------------------------------------------------------------------------

export class DictionaryValue extends Value {
  /** @param {Map<string, Value>} [entries] */
  constructor(entries = new Map()) {
    super();
    /** @type {Map<string, Value>} */
    this.entries = entries;
  }

  typeName() {
    return 'dictionary';
  }

  set(key, value) {
    this.entries.set(String(key), value);
  }

  get(key) {
    return this.entries.get(String(key)) ?? null;
  }

  has(key) {
    return this.entries.has(String(key));
  }

  toString() {
    const pairs = [...this.entries.entries()].map(([k, v]) => `"${k}" -> ${v}`).join(', ');
    return `{${pairs}}`;
  }

  isTruthy() {
    return this.entries.size > 0;
  }
}

// ---------------------------------------------------------------------------
// NullValue
// ---------------------------------------------------------------------------

export class NullValue extends Value {
  typeName() {
    return 'null';
  }
  toString() {
    return 'nothing';
  }
  isTruthy() {
    return false;
  }
}

export const NULL = new NullValue();

// ---------------------------------------------------------------------------
// ShellResult - result of an OS shell command execution
// ---------------------------------------------------------------------------

export class ShellResultValue extends Value {
  /**
   * @param {string} stdout  standard output from the command
   * @param {string} stderr  standard error from the command
   * @param {number} code    exit code
   */
  constructor(stdout, stderr, code) {
    super();
    this.stdout = stdout;
    this.stderr = stderr;
    this.code = code;
  }

  typeName() {
    return 'shellresult';
  }
  toString() {
    return this.stdout;
  }
  isTruthy() {
    return this.code === 0;
  }
}

// ---------------------------------------------------------------------------
// FunctionValue - first-class reference to a verb/function
// ---------------------------------------------------------------------------

export class FunctionValue extends Value {
  /**
   * @param {string} name
   * @param {object|null} def resolved verb definition for a closure or single overload
   * @param {object[]|null} [defs] overload set for an overloaded named verb
   */
  constructor(name, def, defs = null) {
    super();
    this.name = name;
    /** @type {object|null} */
    this.def = def;
    /** @type {object[]|null} */
    this.defs = defs && defs.length > 0 ? defs : null;
  }

  typeName() {
    return 'function';
  }
  toString() {
    return `<function ${this.name}>`;
  }
  isTruthy() {
    return true;
  }
}

// ---------------------------------------------------------------------------
// TaskValue - async task handle with cooperative cancellation
// ---------------------------------------------------------------------------

export class TaskValue extends Value {
  /**
   * @param {Promise<Value>} promise
   * @param {(() => void)|null} [cancelFn]
   */
  constructor(promise, cancelFn = null) {
    super();
    this.state = 'running';
    this.result = null;
    this.error = null;
    this.handled = false;
    this._cancelFn = cancelFn;
    const raw = Promise.resolve(promise);
    this.promise = raw.then(
      (value) => {
        if (this.state !== 'cancelled') {
          this.state = 'done';
          this.result = value;
        }
        return value;
      },
      (err) => {
        if (this.state !== 'cancelled') {
          this.state = 'failed';
          this.error = err;
        }
        throw err;
      }
    );
    this.promise.catch(() => {});
  }

  cancel() {
    if (this.state === 'done' || this.state === 'failed' || this.state === 'cancelled') return;
    this.state = 'cancelled';
    if (this._cancelFn) this._cancelFn();
  }

  typeName() {
    return 'task';
  }
  toString() {
    return `<task ${this.state}>`;
  }
  isTruthy() {
    return this.state !== 'cancelled' && this.state !== 'failed';
  }
}

// ---------------------------------------------------------------------------
// Handle values: timers and event subscriptions
// ---------------------------------------------------------------------------

export class TimerValue extends Value {
  /** @param {() => void} cancelFn */
  constructor(cancelFn) {
    super();
    this.active = true;
    this._cancelFn = cancelFn;
  }
  cancel() {
    if (!this.active) return;
    this.active = false;
    this._cancelFn();
  }
  typeName() {
    return 'timer';
  }
  toString() {
    return this.active ? '<timer active>' : '<timer cancelled>';
  }
  isTruthy() {
    return this.active;
  }
}

export class SubscriptionValue extends Value {
  /** @param {() => void} cancelFn */
  constructor(cancelFn) {
    super();
    this.active = true;
    this._cancelFn = cancelFn;
  }
  cancel() {
    if (!this.active) return;
    this.active = false;
    this._cancelFn();
  }
  typeName() {
    return 'subscription';
  }
  toString() {
    return this.active ? '<subscription active>' : '<subscription cancelled>';
  }
  isTruthy() {
    return this.active;
  }
}

// ---------------------------------------------------------------------------
// ReactiveWatcher - registered by whenever blocks
// ---------------------------------------------------------------------------

export class ReactiveWatcher {
  /**
   * @param {string} entityName   which entity to watch
   * @param {string} propertyName which property to watch (null = any)
   * @param {Function} callback   (entity: EntityValue) => void
   */
  constructor(entityName, propertyName, callback) {
    this.entityName = entityName;
    this.propertyName = propertyName;
    this.callback = callback;
  }
}
