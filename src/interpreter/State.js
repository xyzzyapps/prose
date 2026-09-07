/**
 * interpreter/State.js - state statements.
 *
 * Declarations, assignment, mutation, dictionary/list updates, queries,
 * verb definition and calls, print, result, expression statements, and
 * try/catch. Interpreter extends this class; the methods use the
 * interpreter's env, evaluate, and helpers.
 */

import {
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
  NULL,
} from '../core/Value.js';
import { ProseError, RuntimeError, NameError, TypeError } from '../core/Errors.js';
import { getProperty, setProperty } from '../core/Discourse.js';
import { VerbDefinition as VerbDef } from '../core/Environment.js';
import { ReturnSignal } from './Signals.js';
import { Logger } from '../core/Logger.js';

const logger = new Logger('state');

export class StateStatements {
  /** @param {VariableDeclaration} stmt */
  _execVariableDecl(stmt) {
    let initialValue;
    switch (stmt.typeName) {
      case 'number':
        initialValue = new NumberValue(0);
        break;
      case 'text':
        initialValue = new TextValue('');
        break;
      case 'list':
        initialValue = new ListValue();
        break;
      case 'dictionary':
        initialValue = new DictionaryValue();
        break;
      case 'system':
        initialValue = new EntityValue(stmt.typeName, stmt.varName);
        break;
      case 'account':
        initialValue = new EntityValue(stmt.typeName, stmt.varName);
        break;
      default:
        // Unknown lowercase types are entity blueprints
        initialValue = new EntityValue(stmt.typeName, stmt.varName);
        break;
    }

    // Handle heredoc initializer
    if (stmt._heredocValue) {
      initialValue = this.evaluate(stmt._heredocValue);
    }

    this.env.define(stmt.varName, initialValue);
    if (initialValue instanceof ListValue) {
      this.env.getDiscourse().nameCollection(stmt.varName, initialValue);
    }
    logger.debug(`Declared ${stmt.typeName} named ${stmt.varName}`);
    return initialValue;
  }

  /** @param {Assignment} stmt */
  _execAssignment(stmt) {
    const value = this.evaluate(stmt.value);

    this._mentionValue(value);
    if (value instanceof DictionaryValue || value instanceof EntityValue) {
      this.env.getDiscourse().registerEntity(value, stmt.entity ? null : stmt.target);
    }
    if (value instanceof ListValue && !stmt.entity && !stmt.indexExpr) {
      this.env.getDiscourse().nameCollection(stmt.target, value);
    }

    if (stmt.indexExpr) {
      const list = this.env.lookup(stmt.target);
      if (!(list instanceof ListValue)) {
        throw new TypeError(`"${stmt.target}" is not a List`, stmt.line, stmt.column);
      }
      const i = Math.trunc(this.toNumber(this.evaluate(stmt.indexExpr)));
      const idx = i < 0 ? list.items.length + i : i;
      if (idx < 0 || idx >= list.items.length) {
        throw new RuntimeError(`Index ${i} out of range`, stmt.line, stmt.column);
      }
      const previous = list.items[idx];
      list.items[idx] = value;
      if (!this._valuesEqual(previous, value)) {
        this.env.fireVarWatchers(stmt.target, list, this);
      }
      return value;
    }

    if (stmt.entity) {
      const entity = this._resolveName(stmt.entity, stmt.line, stmt.column);
      const previous = getProperty(entity, stmt.target);
      if (!setProperty(entity, stmt.target, value)) {
        throw new TypeError(`"${stmt.entity}" is not an entity`, stmt.line, stmt.column);
      }
      this.env.getDiscourse().registerEntity(entity);
      if (!this._valuesEqual(previous, value)) {
        this.env.fireWatchers(stmt.entity, stmt.target, entity, value, this);
      }
      logger.debug(`Set ${stmt.entity}'s ${stmt.target} = ${this.stringify(value)}`);
    } else {
      // Simple variable assignment: x is 30.
      // Auto-declare if variable doesn't exist yet
      const existing = this.env.lookup(stmt.target);
      if (!existing) {
        // Implicit declaration - create with appropriate type
        this.env.define(stmt.target, value);
        logger.debug(
          `Implicitly declared ${value.typeName()} named ${stmt.target} = ${this.stringify(value)}`
        );
      } else {
        this.env.set(stmt.target, value);
        logger.debug(`Set ${stmt.target} = ${this.stringify(value)}`);
      }

      // Fire watchers only when the value actually changed
      if (!this._valuesEqual(existing, value)) {
        if (value instanceof EntityValue) {
          this.env.fireWatchers(stmt.target, '*', value, value, this);
        } else {
          this.env.fireVarWatchers(stmt.target, value, this);
        }
      }
    }

    return value;
  }

  /** @param {PrintStmt} stmt */
  _execPrint(stmt) {
    const value = this.evaluate(stmt.expression);
    const text = this.stringify(value);
    this._output(text);
    return new TextValue(text);
  }

  /** @param {VerbDefinition} stmt */
  _execVerbDef(stmt) {
    const verbDef = new VerbDef(stmt.name, stmt.params, stmt.body, this.env);
    verbDef.slots = stmt.slots;
    this.env.defineVerb(stmt.name, verbDef);
    logger.debug(`Defined verb "${stmt.name}" with params: ${stmt.params.join(', ')}`);
    return NULL;
  }

  /** @param {VerbCall} stmt */
  _execVerbCall(stmt) {
    return this._callVerb(stmt.verbName, stmt.args, stmt.line, stmt.column);
  }

  /** @param {DictionarySetStmt} stmt */
  _execDictionarySet(stmt) {
    const dict = this.env.lookup(stmt.dictName);
    if (!dict || !(dict instanceof DictionaryValue)) {
      throw new NameError(`Dictionary "${stmt.dictName}" does not exist`, stmt.line, stmt.column);
    }
    const key = this.evaluate(stmt.key);
    const value = this.evaluate(stmt.value);
    const keyStr = this.stringify(key);
    const previous = dict.get(keyStr);
    dict.set(keyStr, value);
    if (!this._valuesEqual(previous, value)) {
      this.env.fireWatchers(stmt.dictName, keyStr, dict, value, this);
    }
    logger.debug(`Set "${keyStr}" -> ${this.stringify(value)} in ${stmt.dictName}`);
    return value;
  }

  /** @param {ListAddStmt} stmt */
  _execListAdd(stmt) {
    let list = this.env.lookup(stmt.listName);
    if (!list) {
      // Create list if it doesn't exist
      list = new ListValue();
      this.env.define(stmt.listName, list);
    }
    if (!(list instanceof ListValue)) {
      throw new TypeError(`"${stmt.listName}" is not a List`, stmt.line, stmt.column);
    }
    for (const itemExpr of stmt.items) {
      list.push(this.evaluate(itemExpr));
    }
    this.env.getDiscourse().nameCollection(stmt.listName, list);
    return list;
  }

  /** @param {QueryStmt} stmt */
  _execQuery(stmt) {
    const collection = this.env.lookup(stmt.collection);
    if (!collection || !(collection instanceof ListValue)) {
      throw new TypeError(`"${stmt.collection}" is not a List`, stmt.line, stmt.column);
    }

    const targetValue = this.stringify(this.evaluate(stmt.value));
    const results = new ListValue();

    for (const item of collection.items) {
      if (item instanceof EntityValue && item.blueprint === stmt.typeName) {
        const propVal = item.get(stmt.property);
        if (propVal && this.stringify(propVal) === targetValue) {
          results.push(item);
        }
      }
    }

    // Store result in a variable named after the query type
    const resultName = `query_result_${stmt.typeName}`;
    this.env.define(resultName, results);

    logger.debug(`Query found ${results.length} ${stmt.typeName}(s) in ${stmt.collection}`);
    return results;
  }

  /** @param {MutationStmt} stmt */
  _execMutation(stmt) {
    const operand = this.evaluate(stmt.value);

    if (stmt.operation === 'set') {
      this._mentionValue(operand);
      if (stmt.indexExpr) {
        const list = this.env.lookup(stmt.target);
        if (!(list instanceof ListValue)) {
          throw new TypeError(`"${stmt.target}" is not a List`, stmt.line, stmt.column);
        }
        const i = Math.trunc(this.toNumber(this.evaluate(stmt.indexExpr)));
        const idx = i < 0 ? list.items.length + i : i;
        if (idx < 0 || idx >= list.items.length) {
          throw new RuntimeError(`Index ${i} out of range`, stmt.line, stmt.column);
        }
        const previous = list.items[idx];
        list.items[idx] = operand;
        if (!this._valuesEqual(previous, operand)) {
          this.env.fireVarWatchers(stmt.target, list, this);
        }
        return operand;
      }
      if (operand instanceof DictionaryValue || operand instanceof EntityValue) {
        this.env.getDiscourse().registerEntity(operand, stmt.entity ? null : stmt.target);
      }
      if (stmt.entity) {
        const entity = this._resolveName(stmt.entity, stmt.line, stmt.column);
        const previous = getProperty(entity, stmt.target);
        if (!setProperty(entity, stmt.target, operand)) {
          throw new TypeError(`"${stmt.entity}" is not an entity`, stmt.line, stmt.column);
        }
        this.env.getDiscourse().registerEntity(entity);
        if (!this._valuesEqual(previous, operand)) {
          this.env.fireWatchers(stmt.entity, stmt.target, entity, operand, this);
        }
      } else {
        const existing = this.env.lookup(stmt.target);
        if (!existing) this.env.define(stmt.target, operand);
        else this.env.set(stmt.target, operand);
        if (!this._valuesEqual(existing, operand)) {
          this.env.fireVarWatchers(stmt.target, operand, this);
        }
      }
      return operand;
    }

    let currentVal;
    let entity = null;
    if (stmt.entity) {
      entity = this._resolveName(stmt.entity, stmt.line, stmt.column);
      currentVal = getProperty(entity, stmt.target);
      if (!currentVal) {
        throw new NameError(
          `Property "${stmt.target}" not found on ${stmt.entity}`,
          stmt.line,
          stmt.column
        );
      }
    } else {
      currentVal = this.env.lookup(stmt.target);
      if (!currentVal) {
        throw new NameError(`"${stmt.target}" does not exist`, stmt.line, stmt.column);
      }
    }

    const currentNum = this.toNumber(currentVal);
    const operandNum = this.toNumber(operand);
    const newNum =
      stmt.operation === 'increase' ? currentNum + operandNum : currentNum - operandNum;
    const newVal = new NumberValue(newNum);
    this.env.getDiscourse().mentionScalar(newVal);

    if (stmt.entity) {
      setProperty(entity, stmt.target, newVal);
      if (currentNum !== newNum) {
        this.env.fireWatchers(stmt.entity, stmt.target, entity, newVal, this);
      }
    } else {
      this.env.set(stmt.target, newVal);
      if (currentNum !== newNum) {
        this.env.fireVarWatchers(stmt.target, newVal, this);
      }
    }
    return newVal;
  }

  /** @param {ResultStmt} stmt */
  _execResult(stmt) {
    const value = this.evaluate(stmt.value);
    throw new ReturnSignal(value);
  }

  /** @param {ExpressionStmt} stmt */
  _execExpressionStmt(stmt) {
    return this.evaluate(stmt.expression);
  }

  /** @param {TryStmt} stmt */
  _execTry(stmt) {
    try {
      this._executeBlock(stmt.tryBlock);
    } catch (e) {
      // Bind error to variable if specified
      if (stmt.errorVar) {
        const errMsg = e instanceof ProseError ? e.toString() : e.message;
        this.env.define(stmt.errorVar, new TextValue(errMsg));
      }
      // execute catch block
      const catchEnv = this.env.pushScope();
      if (stmt.errorVar) {
        const errMsg = e instanceof ProseError ? e.toString() : e.message;
        catchEnv.define(stmt.errorVar, new TextValue(errMsg));
      }
      const catchInterp = this._child(catchEnv);
      catchInterp.outputBuffer = this.outputBuffer;
      catchInterp._executeBlock(stmt.catchBlock);
    }
  }
}
