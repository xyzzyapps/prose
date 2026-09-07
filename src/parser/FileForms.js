/**
 * parser/FileForms.js - file and directory statements.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import {
  ReadFileStmt,
  WriteFileStmt,
  DeleteFileStmt,
  MkdirStmt,
  ChdirStmt,
  CopyFileStmt,
  RenameFileStmt,
  TouchFileStmt,
  AppendFileStmt,
} from './AST.js';

/**
 * `read the file [path] into [var].`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseReadFile(parser) {
  parser._skipNoise();
  const readTok = parser._matchKw('read');
  if (!readTok) return null;

  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');

  const pathExpr = parser.parseExpression();

  parser._skipNoise();
  parser._expect(TokenType.WORD, 'into');

  const varTok = parser._expect(TokenType.WORD);
  parser._assertVarName(varTok.value, varTok);
  parser._expectEnd();

  return new ReadFileStmt(pathExpr, varTok.value, readTok.line, readTok.column);
}

/**
 * `write [expr] to the file [path].`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseWriteFile(parser) {
  parser._skipNoise();
  const writeTok = parser._matchKw('write');
  if (!writeTok) return null;

  const valueExpr = parser.parseExpression();

  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');

  const pathExpr = parser.parseExpression();
  parser._expectEnd();

  return new WriteFileStmt(valueExpr, pathExpr, writeTok.line, writeTok.column);
}

/**
 * `delete the file "path".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseDeleteFile(parser) {
  const delTok = parser._matchKw('delete');
  if (!delTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new DeleteFileStmt(pathExpr, delTok.line, delTok.column);
}

/**
 * `make the directory "path".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseMkdir(parser) {
  const makeTok = parser._matchKw('make');
  if (!makeTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  if (!parser._match(TokenType.WORD, 'directory') && !parser._match(TokenType.WORD, 'dir'))
    return null;
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new MkdirStmt(pathExpr, makeTok.line, makeTok.column);
}

/**
 * `change directory to "path".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseChdir(parser) {
  const chTok = parser._matchKw('change');
  if (!chTok) return null;
  parser._skipNoise();
  if (!parser._match(TokenType.WORD, 'directory') && !parser._match(TokenType.WORD, 'dir'))
    return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'to');
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new ChdirStmt(pathExpr, chTok.line, chTok.column);
}

/**
 * `copy the file "from" to "to".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseCopyFile(parser) {
  const copyTok = parser._matchKw('copy');
  if (!copyTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');
  const fromExpr = parser.parseExpression();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');
  const toExpr = parser.parseExpression();
  parser._expectEnd();
  return new CopyFileStmt(fromExpr, toExpr, copyTok.line, copyTok.column);
}

/**
 * `rename the file "from" to "to".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseRenameFile(parser) {
  const renTok = parser._matchKw('rename');
  if (!renTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');
  const fromExpr = parser.parseExpression();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');
  const toExpr = parser.parseExpression();
  parser._expectEnd();
  return new RenameFileStmt(fromExpr, toExpr, renTok.line, renTok.column);
}

/**
 * `touch the file "path".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseTouchFile(parser) {
  const tTok = parser._matchKw('touch');
  if (!tTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'file');
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new TouchFileStmt(pathExpr, tTok.line, tTok.column);
}

/**
 * `append expr to the file "path".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseAppendFile(parser) {
  const apTok = parser._matchKw('append');
  if (!apTok) return null;
  const valueExpr = parser.parseExpression();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'to');
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._expect(TokenType.WORD, 'file');
  const pathExpr = parser.parseExpression();
  parser._expectEnd();
  return new AppendFileStmt(valueExpr, pathExpr, apTok.line, apTok.column);
}
