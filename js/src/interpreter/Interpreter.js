/**
 * interpreter/Interpreter.js - Tree-walking interpreter for Prose.
 *
 * Walks the AST produced by the parser and evaluates it against
 * the runtime environment. Supports:
 *   - All statement types
 *   - Verb (function) definition and calling
 *   - Goto via label/jump
 *   - whenever reactive watchers
 *   - Dynamic code execution (execute)
 */

import {
  VariableDeclaration,
  PrintStmt,
  IfStmt,
  WhileStmt,
  ForEveryStmt,
  VerbDefinition,
  VerbCall,
  LabelStmt,
  JumpStmt,
  ExecuteStmt,
  DictionarySetStmt,
  ListAddStmt,
  QueryStmt,
  WheneverStmt,
  MutationStmt,
  ResultStmt,
  ExpressionStmt,
  UsingStmt,
  ShellStmt,
  ShellExpr,
  TryStmt,
  ReadFileStmt,
  WriteFileStmt,
  LogicalExpr,
  RangeForStmt,
  PipeShellStmt,
  IncludeStmt,
  FilterExpr,
  AfterStmt,
  EveryStmt,
  DeleteFileStmt,
  MkdirStmt,
  ChdirStmt,
  CopyFileStmt,
  RenameFileStmt,
  TouchFileStmt,
  AppendFileStmt,
  SequenceStmt,
  AliasStmt,
  KeepStmt,
  WithStmt,
  NopStmt,
  CorefExpr,
  OfPropertyExpr,
  DictLiteralExpr,
  ThenExpr,
  InfixVerbExpr,
  UnaryExpr,
  IndexExpr,
  FieldAccessExpr,
  BreakStmt,
  ContinueStmt,
  LiteralExpr,
  VariableExpr,
  PropertyAccessExpr,
  ClosureExpr,
  BinaryOpExpr,
  CallExpr,
} from '../parser/AST.js';
import {
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
  TaskValue,
  TimerValue,
  SubscriptionValue,
  NULL,
} from '../core/Value.js';
import { Environment } from '../core/Environment.js';
import { RuntimeError, NameError } from '../core/Errors.js';
import { ANAPHOR_WORDS } from '../core/Vocabulary.js';
import { Logger } from '../core/Logger.js';
import { registerBuiltins } from './Builtins.js';
import {
  execReadFile,
  execWriteFile,
  execDeleteFile,
  execMkdir,
  execChdir,
  execCopyFile,
  execRenameFile,
  execTouchFile,
  execAppendFile,
} from './FileOps.js';
import { runShellCommand, execShellStmt, evalShellExpr, execPipeShell } from './ShellOps.js';
import { callVerb, evalThen, evalInfixVerb } from './Verbs.js';
import { evalBinaryOp, evalLogical, evalUnary } from './Operators.js';
import { evalFilter } from './Collections.js';
import { evalLiteral } from './Literals.js';
import {
  evalPropertyAccess,
  evalIndex,
  evalField,
  evalOfProperty,
  evalDictLiteral,
} from './Access.js';
import { evalVariable, evalCoref } from './Names.js';
import { evalCallExpr } from './Calls.js';
import { execIf, execWhile, execForEvery, execRangeFor } from './Control.js';
import { execLabel, execJump, execExecute, execUsing, execInclude } from './Program.js';
import { execWhenever, execAfter, execEvery } from './Reactive.js';
import { execKeep, execAlias, execWith } from './DiscourseOps.js';
import { StateStatements } from './State.js';
import { GotoSignal, ReturnSignal, BreakSignal, ContinueSignal } from './Signals.js';
import {
  containsAsync,
  assertMainThread,
  createClosureValue,
  createRootContext,
  createTask,
  runInRootContext,
} from './AsyncRuntime.js';
import {
  applyVerbBodyAsync,
  callVerbAsync,
  emitEventAsync,
  evalAsync,
  execAsync,
  execBlockAsync,
} from './AsyncEvaluator.js';
import { startWorkerTask } from './WorkerRuntime.js';
import * as path from 'node:path';

const logger = new Logger('interpreter');

export class Interpreter extends StateStatements {
  /**
   * @param {Environment} [environment]
   * @param {{ maxSteps?: number }} [options]
   */
  constructor(environment = null, options = {}) {
    super();
    /** @type {Environment} */
    this.env = environment || new Environment();
    /** Execution budget for one run, shared by child interpreters. */
    this.maxSteps = options.maxSteps ?? 1_000_000;
    /** Step-through tracing to stderr. */
    this.debug = options.debug === true;
    /** @type {string[]} accumulated output lines */
    this.outputBuffer = [];
    /** @type {Map<string, number>} label -> statement index */
    this.labelMap = new Map();
    /** Counter for preventing infinite watcher loops */
    this.watcherDepth = 0;
    this.maxWatcherDepth = 100;
    /** The current statements being executed (for goto) */
    this.statements = [];
    this.pc = 0;

    // Builtins live in the root environment; child scopes inherit them
    // through the scope chain. A second interpreter on an existing root
    // shares the already-registered builtins.
    if (!this.env.parent && !this.env.verbs.has('say')) registerBuiltins(this.env, this);
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Interpret a parsed program.
   * @param {Program} program
   * @returns {{ output: string, result: Value }}
   */
  interpret(program) {
    if (containsAsync(program)) return this.interpretAsync(program);
    this.outputBuffer = [];
    this.labelMap.clear();
    this.statements = program.statements;
    // A root interpreter starts a run; child interpreters share its budget.
    if (!this.env.parent) this.env.limits.steps = this.maxSteps;

    logger.debug(`Interpreting ${this.statements.length} statements`);

    // first pass: register all labels
    this._registerLabels();

    // Second pass: execute
    this.pc = 0;
    while (this.pc < this.statements.length) {
      const stmt = this.statements[this.pc];
      this.pc++;
      try {
        this.execute(stmt);
      } catch (e) {
        if (e instanceof GotoSignal) {
          const target = this.labelMap.get(e.labelName);
          if (target !== undefined) {
            logger.debug(`Goto: jumping to label "${e.labelName}" at index ${target}`);
            this.pc = target;
          } else {
            throw new RuntimeError(`Label "${e.labelName}" not found`, stmt.line, stmt.column);
          }
        } else if (e instanceof ReturnSignal) {
          // Return from top level - just capture the value
          return { output: this.outputBuffer.join('\n'), result: e.value };
        } else {
          throw e;
        }
      }
    }

    return {
      output: this.outputBuffer.join('\n'),
      result: NULL,
    };
  }

  /**
   * Interpret a program with async task scheduling on the JS event loop.
   * @param {Program} program
   * @returns {Promise<{ output: string, result: Value }>}
   */
  async interpretAsync(program) {
    const ctx = createRootContext(this);
    return await runInRootContext(ctx, async () => {
      this.outputBuffer = [];
      this.labelMap.clear();
      this.statements = program.statements;
      if (!this.env.parent) this.env.limits.steps = this.maxSteps;
      logger.debug(`Interpreting ${this.statements.length} statements asynchronously`);
      this._registerLabels();
      this.pc = 0;
      while (this.pc < this.statements.length) {
        const stmt = this.statements[this.pc];
        this.pc++;
        try {
          await this.executeAsync(stmt);
        } catch (e) {
          if (e instanceof GotoSignal) {
            const target = this.labelMap.get(e.labelName);
            if (target === undefined) {
              throw new RuntimeError(`Label "${e.labelName}" not found`, stmt.line, stmt.column);
            }
            this.pc = target;
          } else if (e instanceof ReturnSignal) {
            return { output: this.outputBuffer.join('\n'), result: e.value };
          } else {
            throw e;
          }
        }
      }
      return { output: this.outputBuffer.join('\n'), result: NULL };
    });
  }

  /** @param {import('../parser/AST.js').Expr} expr */
  evaluateAsync(expr) {
    return evalAsync(this, expr);
  }

  /** @param {import('../parser/AST.js').Stmt} stmt */
  executeAsync(stmt) {
    return execAsync(this, stmt);
  }

  /** @param {import('../parser/AST.js').Stmt[]} statements */
  _executeBlockAsync(statements) {
    return execBlockAsync(this, statements);
  }

  /**
   * Evaluate an expression and return its value.
   * @param {import('../parser/AST.js').Expr} expr
   * @returns {Value}
   */
  evaluate(expr) {
    if (!expr) return NULL;
    this._tick(expr);

    switch (expr.constructor) {
      case LiteralExpr:
        return evalLiteral(this, expr);
      case VariableExpr:
        return evalVariable(this, expr);
      case PropertyAccessExpr:
        return evalPropertyAccess(this, expr);
      case BinaryOpExpr:
        return evalBinaryOp(this, expr);
      case CallExpr:
        return evalCallExpr(this, expr);
      case ClosureExpr:
        return createClosureValue(this, expr);
      case ShellExpr:
        return evalShellExpr(this, expr);
      case LogicalExpr:
        return evalLogical(this, expr);
      case FilterExpr:
        return evalFilter(this, expr);
      case CorefExpr:
        return evalCoref(this, expr);
      case OfPropertyExpr:
        return evalOfProperty(this, expr);
      case DictLiteralExpr:
        return evalDictLiteral(this, expr);
      case ThenExpr:
        return evalThen(this, expr);
      case InfixVerbExpr:
        return evalInfixVerb(this, expr);
      case UnaryExpr:
        return evalUnary(this, expr);
      case IndexExpr:
        return evalIndex(this, expr);
      case FieldAccessExpr:
        return evalField(this, expr);
      default:
        throw new RuntimeError(
          `Unknown expression type: ${expr.constructor.name}`,
          expr.line,
          expr.column
        );
    }
  }

  /**
   * execute a single statement.
   * @param {import('../parser/AST.js').Stmt} stmt
   * @returns {Value}
   */
  execute(stmt) {
    if (!stmt) return NULL;
    this._tick(stmt);
    if (this.debug) this._trace(stmt);

    switch (stmt.constructor) {
      case VariableDeclaration:
        return this._execVariableDecl(stmt);
      case PrintStmt:
        return this._execPrint(stmt);
      case IfStmt:
        return execIf(this, stmt);
      case WhileStmt:
        return execWhile(this, stmt);
      case ForEveryStmt:
        return execForEvery(this, stmt);
      case VerbDefinition:
        return this._execVerbDef(stmt);
      case VerbCall:
        return this._execVerbCall(stmt);
      case LabelStmt:
        return execLabel(this, stmt);
      case JumpStmt:
        return execJump(this, stmt);
      case ExecuteStmt:
        return execExecute(this, stmt);
      case DictionarySetStmt:
        return this._execDictionarySet(stmt);
      case ListAddStmt:
        return this._execListAdd(stmt);
      case QueryStmt:
        return this._execQuery(stmt);
      case WheneverStmt:
        return execWhenever(this, stmt);
      case MutationStmt:
        return this._execMutation(stmt);
      case ResultStmt:
        return this._execResult(stmt);
      case ExpressionStmt:
        return this._execExpressionStmt(stmt);
      case UsingStmt:
        return execUsing(this, stmt);
      case ShellStmt:
        return execShellStmt(this, stmt);
      case TryStmt:
        return this._execTry(stmt);
      case ReadFileStmt:
        return execReadFile(this, stmt);
      case WriteFileStmt:
        return execWriteFile(this, stmt);
      case RangeForStmt:
        return execRangeFor(this, stmt);
      case PipeShellStmt:
        return execPipeShell(this, stmt);
      case IncludeStmt:
        return execInclude(this, stmt);
      case AfterStmt:
        return execAfter(this, stmt);
      case EveryStmt:
        return execEvery(this, stmt);
      case DeleteFileStmt:
        return execDeleteFile(this, stmt);
      case MkdirStmt:
        return execMkdir(this, stmt);
      case ChdirStmt:
        return execChdir(this, stmt);
      case CopyFileStmt:
        return execCopyFile(this, stmt);
      case RenameFileStmt:
        return execRenameFile(this, stmt);
      case TouchFileStmt:
        return execTouchFile(this, stmt);
      case AppendFileStmt:
        return execAppendFile(this, stmt);
      case AliasStmt:
        return execAlias(this, stmt);
      case KeepStmt:
        return execKeep(this, stmt);
      case WithStmt:
        return execWith(this, stmt);
      case NopStmt:
        return NULL;
      case BreakStmt:
        throw new BreakSignal();
      case ContinueStmt:
        throw new ContinueSignal();
      case SequenceStmt:
        for (const s of stmt.statements) this.execute(s);
        return NULL;
      default:
        throw new RuntimeError(
          `Unknown statement type: ${stmt.constructor.name}`,
          stmt.line,
          stmt.column
        );
    }
  }

  // -----------------------------------------------------------------------
  // Expression evaluation
  // -----------------------------------------------------------------------

  // -----------------------------------------------------------------------
  // Statement execution
  // -----------------------------------------------------------------------

  /**
   * run an OS shell command and return the result.
   * @param {string} command
   * @returns {ShellResultValue}
   */
  _runShellCommand(command) {
    return runShellCommand(this, command);
  }

  // -----------------------------------------------------------------------
  // Verb calling
  // -----------------------------------------------------------------------

  /**
   * call a verb by name with arguments.
   * @param {string} verbName
   * @param {import('../parser/AST.js').Expr[]} argExprs
   * @param {number} line
   * @param {number} column
   * @returns {Value}
   */
  _callVerb(verbName, argExprs, line, column, implied = null) {
    return callVerb(this, verbName, argExprs, line, column, implied);
  }

  _callVerbAsync(verbName, argExprs, line, column, implied = null) {
    return callVerbAsync(this, verbName, argExprs, line, column, implied);
  }

  /**
   * Start an async user verb as a TaskValue.
   */
  _startVerbTask(verbName, def, args, line, column) {
    return createTask(
      this,
      async () => await applyVerbBodyAsync(this, verbName, def, args, line, column),
      verbName
    );
  }

  /** Start a worker definition on a worker_thread. */
  _startWorkerTask(verbName, def, args, line, column) {
    return startWorkerTask(this, verbName, def, args, line, column);
  }

  /** Emit a host event and return a TaskValue resolving after handlers run. */
  _emitEvent(eventName, payload, line, column) {
    assertMainThread(this, 'emit-event', line, column);
    return emitEventAsync(this, eventName, payload, line, column);
  }

  /** Create a child interpreter for a nested scope. */
  _child(environment) {
    return new Interpreter(environment, { debug: this.debug });
  }

  _mentionValue(val) {
    if (!val) return;
    if (val instanceof TaskValue || val instanceof TimerValue || val instanceof SubscriptionValue) {
      return;
    }
    const d = this.env.getDiscourse();
    d.mentionScalar(val);
    if (val instanceof ListValue) {
      d.mentionCollection(val);
      for (const item of val.items) {
        if (item instanceof DictionaryValue || item instanceof EntityValue) {
          d.registerEntity(item);
        }
      }
    }
    if (val instanceof DictionaryValue || val instanceof EntityValue) d.registerEntity(val);
  }

  _resolveName(name, line, column) {
    if (!name) throw new NameError('Missing name', line, column);
    const lower = name.toLowerCase();
    if (ANAPHOR_WORDS.has(lower)) {
      return this.env.getDiscourse().resolveAnaphor(lower, line, column, this.env.getCwd());
    }
    const found = this.env.lookup(name);
    if (found) return found;
    return this.env.getDiscourse().resolvePhrase(String(name).split(/\s+/), line, column);
  }

  // -----------------------------------------------------------------------
  // Block execution
  // -----------------------------------------------------------------------

  /**
   * execute a block of statements (for verb bodies, if/else blocks, etc.)
   * @param {import('../parser/AST.js').Stmt[]} statements
   */
  _executeBlock(statements) {
    for (const stmt of statements) {
      this.execute(stmt);
    }
  }

  // -----------------------------------------------------------------------
  // first-pass label registration
  // -----------------------------------------------------------------------

  _registerLabels() {
    for (let i = 0; i < this.statements.length; i++) {
      const stmt = this.statements[i];
      if (stmt instanceof LabelStmt) {
        this.labelMap.set(stmt.name, i);
        logger.debug(`Registered label "${stmt.name}" at index ${i}`);
      }
    }
  }

  // -----------------------------------------------------------------------
  // Utility methods
  // -----------------------------------------------------------------------

  /** charge one execution step, or stop a runaway program. */
  _tick(node) {
    if (!this.env.spendStep()) {
      throw new RuntimeError('Execution step limit exceeded', node?.line ?? 0, node?.column ?? 0);
    }
  }

  /** print one statement to stderr when debug mode is on. */
  _trace(node) {
    const where = node.line ? `L${node.line}:${node.column ?? 0}` : '?';
    console.error(`[debug] ${where} ${node.constructor.name}`);
  }

  /**
   * Convert a Value to a string representation.
   * @param {Value} val
   * @returns {string}
   */
  stringify(val) {
    if (val === null || val === undefined) return 'nothing';
    if (val instanceof TextValue) return val.value;
    if (val instanceof NumberValue) return String(val.value);
    if (val instanceof EntityValue) return val.name;
    return val.toString();
  }

  /** Loose value equality: same object, or the same rendered text. */
  _valuesEqual(a, b) {
    if (a === b) return true;
    if (a === null || a === undefined || b === null || b === undefined) return false;
    return this.stringify(a) === this.stringify(b);
  }

  /**
   * Resolve a path value against this interpreter's working directory.
   * @param {Value|string} value
   * @returns {string}
   */
  _resolvePath(value) {
    const p = typeof value === 'string' ? value : this.stringify(value);
    return path.isAbsolute(p) ? p : path.resolve(this.env.getCwd(), p);
  }

  /**
   * Convert a Value to a JavaScript number.
   * @param {Value} val
   * @returns {number}
   */
  toNumber(val) {
    if (val instanceof NumberValue) return val.value;
    if (val instanceof TextValue) {
      const n = Number(val.value);
      if (!isNaN(n)) return n;
    }
    throw new RuntimeError(`Cannot convert ${val.typeName()} to a Number`);
  }

  /**
   * Check if a value is "truthy".
   * @param {Value} val
   * @returns {boolean}
   */
  isTruthy(val) {
    if (val === null || val === undefined) return false;
    if (val instanceof NumberValue) return val.value !== 0;
    if (val instanceof TextValue) return val.value.length > 0;
    if (val instanceof ListValue) return val.items.length > 0;
    return val.isTruthy();
  }

  /**
   * append a line to the output buffer.
   * @param {string} text
   */
  _output(text) {
    this.outputBuffer.push(text);
  }
}
