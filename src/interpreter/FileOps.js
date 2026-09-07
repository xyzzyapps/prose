/**
 * interpreter/FileOps.js - file and directory statements for Prose.
 *
 * Extracted from Interpreter.js. Each function receives the interpreter so it
 * can evaluate expressions, resolve paths against the interpreter's working
 * directory, and update the shared discourse (`there`, last value).
 */

import * as fs from 'node:fs';
import { TextValue, ListValue, NULL } from '../core/Value.js';
import { RuntimeError } from '../core/Errors.js';
import { Logger } from '../core/Logger.js';

const logger = new Logger('file');

/**
 * `read the file [path] into [var].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ReadFileStmt} stmt
 */
export function execReadFile(interp, stmt) {
  const pathVal = interp.evaluate(stmt.pathExpr);
  const filePath = interp._resolvePath(pathVal);
  logger.debug(`Reading file: ${filePath}`);
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    interp.env.set(stmt.targetVar, new TextValue(content), true);
    interp.env.getDiscourse().mentionPath(filePath);
    interp.env.getDiscourse().mentionScalar(interp.env.lookup(stmt.targetVar));
  } catch (e) {
    throw new RuntimeError(`Cannot read file "${filePath}": ${e.message}`, stmt.line, stmt.column);
  }
  return NULL;
}

/**
 * `write [expr] to the file [path].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').WriteFileStmt} stmt
 */
export function execWriteFile(interp, stmt) {
  const valueVal = interp.evaluate(stmt.valueExpr);
  const content = interp.stringify(valueVal);
  const pathVal = interp.evaluate(stmt.pathExpr);
  const filePath = interp._resolvePath(pathVal);
  logger.debug(`Writing file: ${filePath}`);
  try {
    fs.writeFileSync(filePath, content, 'utf-8');
    interp.env.getDiscourse().mentionPath(filePath);
  } catch (e) {
    throw new RuntimeError(`Cannot write file "${filePath}": ${e.message}`, stmt.line, stmt.column);
  }
  return NULL;
}

/**
 * `delete the file [path].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').DeleteFileStmt} stmt
 */
export function execDeleteFile(interp, stmt) {
  const pathVal = interp.evaluate(stmt.pathExpr);
  const filePath = interp._resolvePath(pathVal);
  interp.env.getDiscourse().mentionPath(filePath);
  try {
    fs.unlinkSync(filePath);
  } catch (e) {
    throw new RuntimeError(`Cannot delete "${filePath}": ${e.message}`, stmt.line, stmt.column);
  }
  return NULL;
}

/**
 * `make the directory [path].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').MkdirStmt} stmt
 */
export function execMkdir(interp, stmt) {
  const filePath = interp._resolvePath(interp.evaluate(stmt.pathExpr));
  try {
    fs.mkdirSync(filePath, { recursive: true });
    interp.env.getDiscourse().mentionPath(filePath);
  } catch (e) {
    throw new RuntimeError(
      `Cannot make directory "${filePath}": ${e.message}`,
      stmt.line,
      stmt.column
    );
  }
  return new TextValue(filePath);
}

/**
 * `change directory to [path].` Moves the interpreter's working directory,
 * never the process's.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ChdirStmt} stmt
 */
export function execChdir(interp, stmt) {
  const filePath = interp.stringify(interp.evaluate(stmt.pathExpr));
  const resolved = interp._resolvePath(filePath);
  try {
    if (!fs.statSync(resolved).isDirectory()) {
      throw new Error('not a directory');
    }
    interp.env.setCwd(resolved);
    interp.env.getDiscourse().mentionPath(resolved);
  } catch (e) {
    throw new RuntimeError(
      `Cannot change directory to "${filePath}": ${e.message}`,
      stmt.line,
      stmt.column
    );
  }
  return new TextValue(interp.env.getCwd());
}

/**
 * `copy the file [from] to [to].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').CopyFileStmt} stmt
 */
export function execCopyFile(interp, stmt) {
  const from = interp._resolvePath(interp.evaluate(stmt.fromExpr));
  const to = interp._resolvePath(interp.evaluate(stmt.toExpr));
  try {
    fs.copyFileSync(from, to);
  } catch (e) {
    throw new RuntimeError(
      `Cannot copy "${from}" to "${to}": ${e.message}`,
      stmt.line,
      stmt.column
    );
  }
  return new TextValue(to);
}

/**
 * `rename the file [from] to [to].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').RenameFileStmt} stmt
 */
export function execRenameFile(interp, stmt) {
  const from = interp._resolvePath(interp.evaluate(stmt.fromExpr));
  const to = interp._resolvePath(interp.evaluate(stmt.toExpr));
  try {
    fs.renameSync(from, to);
  } catch (e) {
    throw new RuntimeError(
      `Cannot rename "${from}" to "${to}": ${e.message}`,
      stmt.line,
      stmt.column
    );
  }
  return new TextValue(to);
}

/**
 * `touch the file [path].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').TouchFileStmt} stmt
 */
export function execTouchFile(interp, stmt) {
  const filePath = interp._resolvePath(interp.evaluate(stmt.pathExpr));
  const now = new Date();
  try {
    fs.utimesSync(filePath, now, now);
  } catch {
    try {
      fs.writeFileSync(filePath, '');
    } catch (e) {
      throw new RuntimeError(`Cannot touch "${filePath}": ${e.message}`, stmt.line, stmt.column);
    }
  }
  return new TextValue(filePath);
}

/**
 * `append [expr] to the file [path].`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').AppendFileStmt} stmt
 */
export function execAppendFile(interp, stmt) {
  const content = interp.stringify(interp.evaluate(stmt.valueExpr));
  const filePath = interp._resolvePath(interp.evaluate(stmt.pathExpr));
  try {
    fs.appendFileSync(filePath, content, 'utf-8');
  } catch (e) {
    throw new RuntimeError(`Cannot append to "${filePath}": ${e.message}`, stmt.line, stmt.column);
  }
  return NULL;
}

/**
 * `the list of files in [dir]`
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {import('../parser/AST.js').ListFilesExpr} expr
 */
export function evalListFiles(interp, expr) {
  const dirVal = interp.evaluate(expr.dirExpr);
  const dirPath = interp._resolvePath(dirVal);
  try {
    const files = fs.readdirSync(dirPath);
    const list = new ListValue();
    for (const f of files) list.push(new TextValue(f));
    return list;
  } catch (e) {
    throw new RuntimeError(`Cannot list "${dirPath}": ${e.message}`, expr.line, expr.column);
  }
}
