/**
 * parser/Parser.js - the Prose parser entry point.
 *
 * Parser extends the expression core, which extends the statement loop,
 * which extends the token stream.
 */

import { parseVerbDefinition } from './VerbDefinitions.js';
import { parseIf, parseWhile } from './Conditionals.js';
import {
  parseVerbCall,
  takeVerbName,
  parseVerbArgList,
  collectVerbSignatures,
  collectVerbPhrases,
} from './VerbCalls.js';
import { parseExpressionStmt, isThenOp } from './Inline.js';
import { parsePrint, parseResult } from './Output.js';
import {
  parseNumberedItem,
  parseBreakContinue,
  parseNopEnd,
  parseLabel,
  parseJump,
  parseBareCommand,
} from './SimpleStatements.js';
import { parseForEvery, parseRangeFor, parseWhenever, parseAfter, parseEvery } from './Control.js';
import { parseCommandArg, parseShellStmt, parseRunCommand, parsePipeShell } from './ShellForms.js';
import {
  parseReadFile,
  parseWriteFile,
  parseDeleteFile,
  parseMkdir,
  parseChdir,
  parseCopyFile,
  parseRenameFile,
  parseTouchFile,
  parseAppendFile,
} from './FileForms.js';
import {
  parseAliasCall,
  parseKeepStmt,
  parseWithStmt,
  parseUsing,
  parseInclude,
  parseTry,
  parseExecute,
} from './MiscForms.js';
import { parseVariableDecl, parseAssignTarget, parseMutation } from './StateForms.js';
import { parseDictionarySet, parseListAdd, parseQuery } from './CollectionForms.js';
import { ExpressionCore } from './ExpressionCore.js';
import { parseUnary, parsePostfix } from './Expressions.js';
import { parseWaitStmt, parseTogetherStmt, parseWorkerDefinition } from './ConcurrencyForms.js';

export class Parser extends ExpressionCore {
  constructor(tokens, options = {}) {
    super();
    this.tokens = tokens;
    this.pos = 0;
    this.recover = options.recover === true;
    this.verbSignatures = collectVerbSignatures(tokens);
    this.verbPhrases = collectVerbPhrases(this.verbSignatures);
    /** Spaced user-defined verb phrases usable as command-style statements. */
    this.commandPhrases = this.verbPhrases.filter((p) => !p.builtin);
    /** Two-slot `is-...` phrases usable infix (`x is divisible by y`). */
    this.infixPhrases = this.verbPhrases.filter(
      (p) => p.name.startsWith('is-') && (p.arities ? p.arities.includes(2) : p.arity === 2)
    );
  }

  /** All overload signatures collected for a verb name, or null. */
  _getVerbSignatures(name) {
    return this.verbSignatures.get(name) || null;
  }

  /** Last collected overload signature for a verb name, or null. */
  _getVerbSignature(name) {
    const sigs = this.verbSignatures.get(name);
    return sigs && sigs.length > 0 ? sigs[sigs.length - 1] : null;
  }

  _parseUnary(options = {}) {
    return parseUnary(this, options);
  }

  _parsePostfix(options = {}) {
    return parsePostfix(this, options);
  }

  // ===================================================================
  // Individual statement parsers
  // ===================================================================

  /** `1. print "hello"` — number becomes a goto label. */
  _parseNumberedItem() {
    return parseNumberedItem(this);
  }

  _parseBreakContinue() {
    return parseBreakContinue(this);
  }

  /** Optional `end` after a block. */
  _parseNopEnd() {
    return parseNopEnd(this);
  }

  /** `call TARGET the Alias Phrase` */
  _parseAliasCall() {
    return parseAliasCall(this);
  }

  /** `keep SOURCE where CONDITION.` */
  _parseKeepStmt() {
    return parseKeepStmt(this);
  }

  /** `with TARGET then: ...` */
  _parseWithStmt() {
    return parseWithStmt(this);
  }

  /** `label "name".` */
  _parseLabel() {
    return parseLabel(this);
  }

  /** `jump to the label "name".` */
  _parseJump() {
    return parseJump(this);
  }

  /** `using [verbName] parse { dslContent }` */
  _parseUsing() {
    return parseUsing(this);
  }

  /** Command text: `` `echo hi` `` or a normal expression. */
  _parseCommandArg() {
    return parseCommandArg(this);
  }

  /** Standalone `` `echo hello`. `` — run and print. */
  _parseBareCommand() {
    return parseBareCommand(this);
  }

  /** `execute the shell command `dir`` or `execute the command "..."` */
  _parseShellStmt() {
    return parseShellStmt(this);
  }

  /** `run the command `echo hello`.` (no pipe) */
  _parseRunCommand() {
    return parseRunCommand(this);
  }

  /** `run the shell command "a" and pipe to "b".` */
  _parsePipeShell() {
    return parsePipeShell(this);
  }

  /** `include "file.prose".` */
  _parseInclude() {
    return parseInclude(this);
  }

  /** `try: ... catch: ...` or `try: ... catch the error: ...` */
  _parseTry() {
    return parseTry(this);
  }

  /** `read the file [path] into [var].` */
  _parseReadFile() {
    return parseReadFile(this);
  }

  /** `write [expr] to the file [path].` */
  _parseWriteFile() {
    return parseWriteFile(this);
  }

  /** `execute the text inside varName.` */
  _parseExecute() {
    return parseExecute(this);
  }

  /** `a type named varName exists.` or `a text named x exists as follows until TERM` */
  _parseVariableDecl() {
    return parseVariableDecl(this);
  }

  /**
   * Parse `the current client's balance` or `x` or `alice's age`.
   * Leaves the stream at `to` / `by` on success.
   */
  _parseAssignTarget() {
    return parseAssignTarget(this);
  }

  /** `print expr.` or `print expr followed by expr.` */
  _parsePrint() {
    return parsePrint(this);
  }

  /** `if expr: [block] (otherwise: [block])? (otherwise if expr: [block])*` */
  _parseIf() {
    return parseIf(this);
  }

  /** `while expr: [block]` */
  _parseWhile() {
    return parseWhile(this);
  }

  /** `for every var in collection: [block]` */
  _parseForEvery() {
    return parseForEvery(this);
  }

  /** `for every number from X to Y:` */
  _parseRangeFor() {
    return parseRangeFor(this);
  }

  /** `to greet a person:` / `to charge a client using an amount:` - slots are types. */
  _parseVerbDefinition() {
    return parseVerbDefinition(this);
  }

  /** `VerbName arg1 arg2 ... .` */
  _parseVerbCall() {
    return parseVerbCall(this);
  }

  /**
   * One lowercase verb word (hyphenated for multi-word names):
   * `greet`, `is-divisible-by`.
   */
  _takeVerbName() {
    return takeVerbName(this);
  }

  /** Bare expression used as a statement (`"hello" | uppercase.`). */
  _parseExpressionStmt() {
    return parseExpressionStmt(this);
  }

  _isThenOp() {
    return isThenOp(this);
  }

  _parseVerbArgList(options = {}) {
    return parseVerbArgList(this, options);
  }

  /** `inside dictName, "key" maps to expr.` */
  _parseDictionarySet() {
    return parseDictionarySet(this);
  }

  /** `ListName contains item1, item2, and item3.` */
  _parseListAdd() {
    return parseListAdd(this);
  }

  /** `find every Type in collection whose property is expr.` */
  _parseQuery() {
    return parseQuery(this);
  }

  /** `whenever entity's prop changes: [block]` */
  _parseWhenever() {
    return parseWhenever(this);
  }

  /** `after N seconds: ...` */
  _parseAfter() {
    return parseAfter(this);
  }

  /** `every N seconds: ...` */
  _parseEvery() {
    return parseEvery(this);
  }

  /** `delete the file "path".` */
  _parseDeleteFile() {
    return parseDeleteFile(this);
  }

  /** `make the directory "path".` */
  _parseMkdir() {
    return parseMkdir(this);
  }

  /** `change directory to "path".` */
  _parseChdir() {
    return parseChdir(this);
  }

  /** `copy the file "from" to "to".` */
  _parseCopyFile() {
    return parseCopyFile(this);
  }

  /** `rename the file "from" to "to".` */
  _parseRenameFile() {
    return parseRenameFile(this);
  }

  /** `touch the file "path".` */
  _parseTouchFile() {
    return parseTouchFile(this);
  }

  /** `append expr to the file "path".` */
  _parseAppendFile() {
    return parseAppendFile(this);
  }

  /** `increase/lower/set target by/to expr.` */
  _parseMutation() {
    return parseMutation(this);
  }

  /** `wait N seconds.` */
  _parseWaitStmt() {
    return parseWaitStmt(this);
  }

  /** `together ...` */
  _parseTogetherStmt() {
    return parseTogetherStmt(this);
  }

  /** `worker VERB slots ...` */
  _parseWorkerDefinition() {
    return parseWorkerDefinition(this);
  }

  /** `return expr.` */
  _parseResult() {
    return parseResult(this);
  }

  // ===================================================================
  // Expression parsing
  // ===================================================================

  /**
   * Parse an expression up to the next structural token.
   * @returns {Expr}
   */
}
