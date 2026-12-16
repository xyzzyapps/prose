/**
 * interpreter/ShellOps.js - OS shell statements for Prose.
 *
 * Extracted from Interpreter.js. Commands run in the interpreter's working
 * directory, never the process's.
 */

import * as child_process from 'node:child_process';
import { TextValue, ShellResultValue } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';

/** Human-readable detail for a failed shell result, normalized to one line. */
function shellFailureMessage(result) {
  const detail = String(result.stderr || result.stdout || '')
    .trim()
    .replace(/\s+/g, ' ');
  return detail || `Shell command exited with code ${result.code}`;
}

/**
 * run an OS shell command in the interpreter's working directory.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} command
 * @returns {import('../core/Value.js').ShellResultValue}
 */
export function runShellCommand(interp, command) {
  try {
    const result = child_process.spawnSync(command, [], {
      shell: true,
      encoding: 'utf-8',
      timeout: 30000, // 30 second timeout
      windowsHide: true,
      cwd: interp.env.getCwd(),
    });

    const stdout = result.stdout || '';
    const stderr = result.stderr || '';
    const code = result.status ?? (result.error ? 1 : 0);

    if (result.error) {
      return new ShellResultValue(stdout, result.error.message, 1);
    }

    return new ShellResultValue(stdout, stderr, code);
  } catch (e) {
    return new ShellResultValue('', e.message, 1);
  }
}

/**
 * A shell command as a statement: run it and print stdout/stderr on success.
 * A non-zero exit code raises RuntimeError so `try`/`catch` can handle it.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ShellStmt} stmt
 */
export function execShellStmt(interp, stmt) {
  const cmdValue = interp.evaluate(stmt.commandExpr);
  const cmdStr = interp.stringify(cmdValue);
  const result = runShellCommand(interp, cmdStr);
  if (result.code !== 0) {
    throw new RuntimeError(shellFailureMessage(result), stmt.line, stmt.column);
  }
  if (result.stdout) {
    interp._output(result.stdout.trimEnd());
  }
  if (result.stderr) {
    interp._output(result.stderr.trimEnd());
  }
  return result;
}

/**
 * A backtick command as an expression: capture stdout as text.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ShellExpr} expr
 */
export function evalShellExpr(interp, expr) {
  const cmdValue = interp.evaluate(expr.commandExpr);
  const cmdStr = interp.stringify(cmdValue);
  const result = runShellCommand(interp, cmdStr);
  return new TextValue(result.stdout.trimEnd());
}

/**
 * `run ... and pipe to ...`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').PipeShellStmt} stmt
 */
export function execPipeShell(interp, stmt) {
  const cmd1 = interp.stringify(interp.evaluate(stmt.cmd1Expr));
  const cmd2 = interp.stringify(interp.evaluate(stmt.cmd2Expr));
  const result = runShellCommand(interp, `${cmd1} | ${cmd2}`);
  if (result.code !== 0) {
    throw new RuntimeError(shellFailureMessage(result), stmt.line, stmt.column);
  }
  if (result.stdout) interp._output(result.stdout.trimEnd());
  if (result.stderr) interp._output(result.stderr.trimEnd());
  return result;
}
