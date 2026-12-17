/**
 * core/Environment.js - Variable scope management for Prose.
 *
 * Implements a scope chain. Each scope is a Map from variable name
 * (case-sensitive) to Value. Lookups walk the chain; sets go to the
 * current/innermost scope by default.
 *
 * Also manages:
 *   - Verb (function) definitions keyed by verb name
 *   - Reactive watchers registered by whenever
 *   - Discourse / anaphora state (root environment)
 */

import { DiscourseState } from './Discourse.js';
import { NameError } from './Errors.js';

export class Environment {
  constructor(parent = null) {
    /** @type {Environment|null} */
    this.parent = parent;
    /** @type {Map<string, import('./Value.js').Value>} */
    this.variables = new Map();
    /** @type {Map<string, VerbDefinition>} */
    this.verbs = new Map();
    /** @type {import('./Value.js').ReactiveWatcher[]} */
    this.watchers = [];
    /** @type {DiscourseState|null} owned by the root environment */
    this.discourse = parent ? null : new DiscourseState();
    /** Root-owned working directory; child scopes share it. */
    this.workingDirectory = parent ? null : process.cwd();
    /** Shared resource limits; one object per run. */
    this.limits = parent ? parent.limits : { steps: null };
  }

  /** Spend one execution step. Returns false when the budget is exhausted. */
  spendStep() {
    const limits = this.limits;
    if (limits.steps === null) return true;
    return --limits.steps >= 0;
  }

  /** @returns {string} */
  getCwd() {
    return this.root().workingDirectory;
  }

  /** @param {string} dir */
  setCwd(dir) {
    this.root().workingDirectory = dir;
  }

  /** @returns {DiscourseState} */
  getDiscourse() {
    return this.root().discourse;
  }

  // -----------------------------------------------------------------------
  // Variables
  // -----------------------------------------------------------------------

  /**
   * Look up a variable, walking the scope chain.
   * @param {string} name
   * @returns {import('./Value.js').Value|null}
   */
  lookup(name) {
    const key = name;
    if (this.variables.has(key)) return this.variables.get(key);
    if (this.parent) return this.parent.lookup(name);
    return null;
  }

  /**
   * set a variable in the scope where it was defined, or current scope.
   * @param {string} name
   * @param {import('./Value.js').Value} value
   * @param {boolean} [createInCurrent=false] if true, always set in current scope
   */
  set(name, value, createInCurrent = false) {
    const key = name;
    if (createInCurrent) {
      this.variables.set(key, value);
      return;
    }
    // Walk up to find existing definition
    let scope = this;
    while (scope) {
      if (scope.variables.has(key)) {
        scope.variables.set(key, value);
        return;
      }
      scope = scope.parent;
    }
    // not found anywhere, create in current
    this.variables.set(key, value);
  }

  /**
   * Define a variable in the current scope only.
   * @param {string} name
   * @param {import('./Value.js').Value} value
   */
  define(name, value) {
    if (this.verbs.has(verbKey(name))) {
      throw new NameError(`"${name}" is already a function in this scope`);
    }
    this.variables.set(name, value);
  }

  // -----------------------------------------------------------------------
  // Verbs (functions)
  // -----------------------------------------------------------------------

  /**
   * Register a verb definition. User-defined verbs with the same name and
   * slot-type signature replace the previous overload; different signatures
   * are appended to the overload set. Native/host definitions replace any
   * existing overloads for the name, and the first user definition replaces a
   * built-in or host definition of the same name.
   * @param {string} verbName
   * @param {VerbDefinition} def
   */
  defineVerb(verbName, def) {
    if (this.variables.has(verbName)) {
      throw new NameError(`"${verbName}" is already a variable in this scope`);
    }
    const key = verbKey(verbName);
    const existing = this.verbs.get(key) || [];
    if (def.native) {
      this.verbs.set(key, [def]);
      return;
    }
    const userDefs = existing.filter((candidate) => !candidate.native);
    if (userDefs.length === 0) {
      this.verbs.set(key, [def]);
      return;
    }
    const signature = verbSignatureKey(def);
    const idx = userDefs.findIndex((candidate) => verbSignatureKey(candidate) === signature);
    if (idx === -1) userDefs.push(def);
    else userDefs[idx] = def;
    this.verbs.set(key, userDefs);
  }

  /**
   * Lookup all overloads of a verb, walking the scope chain. The nearest
   * scope defining the verb name shadows parent overloads.
   * @param {string} verbName
   * @returns {VerbDefinition[]|null}
   */
  lookupVerbDefs(verbName) {
    const key = verbKey(verbName);
    if (this.verbs.has(key)) return this.verbs.get(key);
    if (this.parent) return this.parent.lookupVerbDefs(verbName);
    return null;
  }

  /**
   * Lookup a single representative verb definition, walking the scope chain.
   * Prefer `lookupVerbDefs` for calls so overloaded verbs dispatch correctly.
   * @param {string} verbName
   * @returns {VerbDefinition|null}
   */
  lookupVerb(verbName) {
    const defs = this.lookupVerbDefs(verbName);
    return defs && defs.length > 0 ? defs[0] : null;
  }

  // -----------------------------------------------------------------------
  // Reactive Watchers
  // -----------------------------------------------------------------------

  /**
   * Register a reactive whenever watcher.
   * @param {ReactiveWatcher} watcher
   */
  addWatcher(watcher) {
    this.watchers.push(watcher);
  }

  /**
   * Fire watchers for a given entity + property change.
   * @param {string} entityName
   * @param {string} propertyName
   * @param {import('./Value.js').EntityValue} entity
   * @param {import('./Value.js').Value} newValue
   * @param {import('./interpreter/Interpreter.js').Interpreter} interpreter
   */
  fireWatchers(entityName, propertyName, entity, newValue, interpreter) {
    for (const w of this.root().watchers) {
      if (w.entityName === entityName) {
        if (w.propertyName === null || w.propertyName === propertyName) {
          try {
            w.callback(entity, interpreter);
          } catch (e) {
            // Log but don't crash - watcher errors shouldn't break main flow
            console.error(`Watcher error on ${entityName}.${propertyName}: ${e.message}`);
          }
        }
      }
    }
  }

  /**
   * Fire watchers for plain variable changes (non-entity).
   */
  fireVarWatchers(varName, newValue, interpreter) {
    const key = varName;
    for (const w of this.root().watchers) {
      if (w.entityName === key && w.propertyName === null) {
        try {
          w.callback(null, interpreter);
        } catch (e) {
          console.error(`Watcher error on ${varName}: ${e.message}`);
        }
      }
    }
  }

  /**
   * Create a child scope (for verb execution, block scopes, etc.)
   * @returns {Environment}
   */
  pushScope() {
    return new Environment(this);
  }

  /**
   * Get the root-most environment.
   * @returns {Environment}
   */
  root() {
    let env = this;
    while (env.parent) env = env.parent;
    return env;
  }
}

/** `is-divisible-by` and `is_divisible_by` are the same verb; case is kept. */
export function verbKey(name) {
  return String(name || '').replace(/[_\s]+/g, '-');
}

/**
 * Overload identity: slot types in declaration order. Role labels are part of
 * command-call syntax and body binding, while runtime dispatch uses slot types
 * and arity. Definitions with the same signature replace each other.
 * @param {VerbDefinition} def
 * @returns {string|null}
 */
export function verbSignatureKey(def) {
  if (Array.isArray(def.slots)) return def.slots.map((slot) => slot.type).join('\u0000');
  if (Array.isArray(def.params)) return def.params.map((param) => `?${param}`).join('\u0000');
  return null;
}

/**
 * Represents a verb (function) definition.
 */
export class VerbDefinition {
  /**
   * @param {string} name        verb name, e.g. "greet"
   * @param {string[]} params    parameter names, e.g. ["user"] or ["target", "by", "amount"]
   * @param {import('../parser/AST.js').Statement[]} body
   * @param {Environment} closure the environment where the verb was defined
   */
  constructor(name, params, body, closure) {
    this.name = name;
    this.params = params;
    this.body = body;
    this.closure = closure;
    /** @type {{ type: string, role: string|null }[]|null} typed slots for taught verbs */
    this.slots = null;
  }
}
