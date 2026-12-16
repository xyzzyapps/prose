/**
 * parser/StatementLoop.js - the top-level parse loop and block consumption.
 *
 * Extends TokenStream so `Parser` can extend this and keep every helper.
 * The statement patterns themselves are still methods on Parser.
 */

import { TokenType } from '../lexer/Token.js';
import { SyntaxError } from '../core/Errors.js';
import { Program } from './AST.js';
import { Logger } from '../core/Logger.js';
import { TokenStream } from './Tokens.js';

const logger = new Logger('parser');

export class StatementLoop extends TokenStream {
  /**
   * Parse the full program.
   * @returns {Program}
   */
  parse() {
    logger.debug('Starting parse');
    const statements = [];

    while (this.pos < this.tokens.length && this._current().type !== TokenType.EOF) {
      // Skip blank NEWLINEs between statements
      while (this._check(TokenType.NEWLINE)) {
        this._advance();
      }
      if (this._current().type === TokenType.EOF) break;

      try {
        const stmt = this.parseStatement();
        if (stmt) {
          this._flattenStmt(stmt, statements);
        }
      } catch (e) {
        if (e instanceof SyntaxError && this.recover) {
          logger.warn(`Parse error: ${e.message} — attempting recovery`);
          while (
            this.pos < this.tokens.length &&
            !this._check(TokenType.PERIOD) &&
            !this._check(TokenType.NEWLINE) &&
            !this._check(TokenType.DEDENT) &&
            !this._check(TokenType.EOF)
          ) {
            this._advance();
          }
          if (this._check(TokenType.PERIOD) || this._check(TokenType.NEWLINE)) this._advance();
        } else {
          throw e;
        }
      }
    }

    logger.debug(`Parsed ${statements.length} statements`);
    return new Program(statements);
  }

  /**
   * Parse a single statement. Tries each pattern in order.
   * @returns {Stmt|null}
   */
  parseStatement() {
    while (this._check(TokenType.BULLET)) this._advance();
    const savedPos = this.pos;

    // try each statement pattern in order
    const patterns = [
      () => this._parseNumberedItem(),
      () => this._parseBareCommand(),
      () => this._parseNopEnd(),
      () => this._parseBreakContinue(),
      () => this._parseAliasCall(),
      () => this._parseKeepStmt(),
      () => this._parseWithStmt(),
      () => this._parseLabel(),
      () => this._parseWhenever(),
      () => this._parseAfter(), // after N seconds:
      () => this._parseEvery(), // every N seconds:
      () => this._parseTry(), // try: ... catch: ...
      () => this._parseTogetherStmt(),
      () => this._parseWaitStmt(),
      () => this._parseIf(),
      () => this._parseWhile(),
      () => this._parseForEvery(),
      () => this._parseRangeFor(), // for every number from X to Y:
      () => this._parseVerbDefinition(),
      () => this._parseWorkerDefinition(),
      () => this._parseJump(),
      () => this._parseUsing(), // using [verb] parse { ... }
      () => this._parseShellStmt(), // execute the shell command "..."
      () => this._parsePipeShell(), // run "..." and pipe to "..."
      () => this._parseExecute(),
      () => this._parseReadFile(), // read the file "..." into x.
      () => this._parseWriteFile(), // write ... to the file "...".
      () => this._parseInclude(), // include "file.prose".
      () => this._parseDeleteFile(), // delete the file "path".
      () => this._parseMkdir(), // make the directory "path".
      () => this._parseChdir(), // change directory to "path".
      () => this._parseCopyFile(), // copy the file A to B.
      () => this._parseRenameFile(), // rename the file A to B.
      () => this._parseTouchFile(), // touch the file "path".
      () => this._parseAppendFile(), // append expr to the file "path".
      () => this._parseRunCommand(), // run the command "...".
      () => this._parseVariableDecl(),
      () => this._parseDictionarySet(),
      () => this._parseQuery(),
      () => this._parseListAdd(),
      () => this._parseResult(),
      () => this._parseMutation(),
      () => this._parsePrint(),
      () => this._parseVerbCall(),
      () => this._parseExpressionStmt(),
    ];

    for (const pattern of patterns) {
      this.pos = savedPos;
      try {
        const stmt = pattern.call(this);
        if (stmt !== null) {
          return stmt;
        }
      } catch (e) {
        if (e instanceof SyntaxError && e.committed) throw e;
        // This pattern didn't match, try next
        continue;
      }
    }

    // No pattern matched
    const tok = this._current();
    throw new SyntaxError(
      `Could not parse statement starting with "${tok.value}"`,
      tok.line,
      tok.column
    );
  }

  /**
   * Consume a block: indented statements, or one statement on the same line.
   * `if x > 5 print "yes"` and the indented form are both valid. No colon.
   * @returns {Stmt[]}
   */
  consumeBlock() {
    const startTok = this._current();
    while (this._check(TokenType.NEWLINE)) {
      this._advance();
    }

    if (!this._check(TokenType.INDENT)) {
      if (this._atStmtEnd() && !this._isBodyStarter()) {
        const err = new SyntaxError(
          'Expected a statement in the block',
          startTok.line,
          startTok.column
        );
        err.committed = true;
        throw err;
      }
      try {
        const stmt = this.parseStatement();
        return stmt ? [stmt] : [];
      } catch (e) {
        if (e instanceof SyntaxError) e.committed = true;
        throw e;
      }
    }

    this._advance(); // consume INDENT
    const statements = [];

    while (
      this.pos < this.tokens.length &&
      this._current().type !== TokenType.DEDENT &&
      this._current().type !== TokenType.EOF
    ) {
      // Skip blank newlines
      while (this._check(TokenType.NEWLINE)) {
        this._advance();
      }
      if (this._current().type === TokenType.DEDENT || this._current().type === TokenType.EOF)
        break;

      statements.push(this.parseStatement());
    }

    if (this._check(TokenType.DEDENT)) {
      this._advance();
    }

    return statements;
  }
}
