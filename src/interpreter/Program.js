/**
 * interpreter/Program.js - statements that load, jump, or run other code.
 *
 * Extracted from Interpreter.js: labels, jumps, dynamic execution, DSL blocks,
 * and includes.
 */

import * as fs from 'node:fs';
import { NULL } from '../core/Value.js';
import { NameError, RuntimeError, ProseError } from '../core/Errors.js';
import { GotoSignal } from './Signals.js';
import { LiteralExpr } from '../parser/AST.js';
import { Lexer } from '../lexer/Lexer.js';
import { Parser } from '../parser/Parser.js';

/**
 * A label is a no-op at run time; it was registered in the first pass.
 * @param {import('./Interpreter.js').Interpreter} _interp
 * @param {import('../parser/AST.js').LabelStmt} _stmt
 */
export function execLabel(_interp, _stmt) {
  return NULL;
}

/**
 * `jump to the label "x"` - unwinds to the top-level program loop.
 * @param {import('./Interpreter.js').Interpreter} _interp
 * @param {import('../parser/AST.js').JumpStmt} stmt
 */
export function execJump(_interp, stmt) {
  throw new GotoSignal(stmt.labelName);
}

/**
 * `execute the text inside snippet`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ExecuteStmt} stmt
 */
export function execExecute(interp, stmt) {
  const varValue = interp.env.lookup(stmt.varName);
  if (!varValue) {
    throw new NameError(`Variable "${stmt.varName}" does not exist`, stmt.line, stmt.column);
  }

  const codeText = interp.stringify(varValue);

  // Dynamically lex, parse, and interpret the code
  const lexer = new Lexer(codeText, '<dynamic>');
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  const program = parser.parse();

  // execute in a child scope
  const childEnv = interp.env.pushScope();
  const childInterp = interp._child(childEnv);
  let result;
  try {
    result = childInterp.interpret(program);
  } catch (e) {
    // Point the error at the execute statement, keeping the dynamic detail.
    const detail = e instanceof ProseError ? `line ${e.line}: ${e.message}` : e.message;
    throw new RuntimeError(
      `In dynamic code (from line ${stmt.line}): ${detail}`,
      stmt.line,
      stmt.column
    );
  }

  // copy output
  if (result.output) {
    interp._output(result.output);
  }

  return result.result;
}

/**
 * `using processRules parse { ... }`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').UsingStmt} stmt
 */
export function execUsing(interp, stmt) {
  // call the handler verb with the raw DSL text.
  // A LiteralExpr is passed as an AST node (not a raw Value).
  const litExpr = new LiteralExpr('text', stmt.dslText, stmt.line, stmt.column);
  return interp._callVerb(stmt.verbName, [litExpr], stmt.line, stmt.column);
}

/**
 * `include "other.prose"`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').IncludeStmt} stmt
 */
export function execInclude(interp, stmt) {
  const pathVal = interp.evaluate(stmt.pathExpr);
  const filePath = interp._resolvePath(interp.stringify(pathVal));
  try {
    const source = fs.readFileSync(filePath, 'utf-8');
    const lexer = new Lexer(source, filePath);
    const tokens = lexer.tokenize();
    const parser = new Parser(tokens);
    const program = parser.parse();
    interp._executeBlock(program.statements);
  } catch (e) {
    throw new RuntimeError(`Cannot include "${filePath}": ${e.message}`, stmt.line, stmt.column);
  }
  return NULL;
}
