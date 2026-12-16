/**
 * parser/ShellForms.js - shell command statements.
 *
 * Extracted from Parser.js.
 */

import { TokenType } from '../lexer/Token.js';
import { LiteralExpr, ShellStmt, PipeShellStmt } from './AST.js';

/**
 * Command text: backtick command or a normal expression.
 * @param {import('./Parser.js').Parser} parser
 */
export function parseCommandArg(parser) {
  if (parser._check(TokenType.COMMAND)) {
    const tok = parser._advance();
    return new LiteralExpr('text', tok.value, tok.line, tok.column);
  }
  return parser.parseExpression();
}

/**
 * `execute the shell command `dir`` or `execute the command "..."`
 * @param {import('./Parser.js').Parser} parser
 */
export function parseShellStmt(parser) {
  parser._skipNoise();
  const execTok = parser._matchKw('execute');
  if (!execTok) return null;

  // Match "the shell command" or "the command"
  if (!parser._match(TokenType.WORD, 'the')) return null;
  parser._match(TokenType.WORD, 'shell');
  parser._expect(TokenType.WORD, 'command');

  const cmdExpr = parseCommandArg(parser);
  parser._expectEnd();

  return new ShellStmt(cmdExpr, execTok.line, execTok.column);
}

/**
 * `run the command `echo hello`.` (no pipe)
 * @param {import('./Parser.js').Parser} parser
 */
export function parseRunCommand(parser) {
  parser._skipNoise();
  const runTok = parser._matchKw('run');
  if (!runTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'shell');
  if (!parser._match(TokenType.WORD, 'command')) return null;
  const cmdExpr = parseCommandArg(parser);
  parser._expectEnd();
  return new ShellStmt(cmdExpr, runTok.line, runTok.column);
}

/**
 * `run the shell command "a" and pipe to "b".`
 * @param {import('./Parser.js').Parser} parser
 */
export function parsePipeShell(parser) {
  parser._skipNoise();
  const runTok = parser._matchKw('run');
  if (!runTok) return null;
  parser._skipNoise();
  parser._match(TokenType.WORD, 'the');
  parser._match(TokenType.WORD, 'shell');
  parser._expect(TokenType.WORD, 'command');
  const cmd1 = parser._check(TokenType.COMMAND) ? parseCommandArg(parser) : parser._parsePrimary();
  parser._skipNoise();
  parser._expect(TokenType.WORD, 'and');
  parser._skipNoise();
  parser._match(TokenType.WORD, 'pipe');
  parser._skipNoise();
  parser._match(TokenType.WORD, 'to');
  const cmd2 = parser._check(TokenType.COMMAND) ? parseCommandArg(parser) : parser._parsePrimary();
  parser._expectEnd();
  return new PipeShellStmt(cmd1, cmd2, runTok.line, runTok.column);
}
