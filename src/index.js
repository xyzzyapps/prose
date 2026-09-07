#!/usr/bin/env node

/**
 * Prose language interpreter.
 *
 * Usage:
 *   prose                      Start the interactive REPL
 *   prose <file.prose>         run a Prose file
 *   prose --run <file>         run a file explicitly
 *   prose --repl               Start the REPL
 *   prose --help               Show help
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import { Shell } from './shell/Shell.js';
import { VERSION } from './version.js';

function printHelp() {
  console.log(`
Prose v${VERSION}
A programming language that reads like English.

Usage:
  prose                         Start the interactive REPL
  prose <file.prose>            Run a Prose file
  prose --debug <file.prose>    Trace each statement to stderr
  prose --run <file>            Run a file explicitly
  prose --repl                  Start the REPL
  prose --help, -h              Show this help
  prose --version, -v           Show version

Examples:
  prose                         Interactive shell
  prose examples/hello.prose    Run the hello world example

Prose is lowercase English sentences with hyphenated verb names that can also
be read as spaced phrases ("is divisible by", "parse json"). Periods are
optional. Same-line blocks: if x > 5 print "yes".
`);
}

function printVersion() {
  console.log(`Prose v${VERSION}`);
}

async function startRepl() {
  const shell = new Shell();
  await shell.start();
}

/** run a file by extension. Returns false if the path is not a known language file. */
async function runFile(filePath, { debug = false } = {}) {
  if (!filePath.endsWith('.prose')) return false;
  const shell = new Shell();
  if (debug) shell.interpreter.debug = true;
  try {
    await shell.runFile(filePath);
  } catch (err) {
    shell._printError(err, err.proseSource || null);
    process.exitCode = 1;
  }
  return true;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    await startRepl();
    return;
  }

  const firstArg = args[0];

  if (firstArg === '--help' || firstArg === '-h') {
    printHelp();
    return;
  }

  if (firstArg === '--version' || firstArg === '-v') {
    printVersion();
    return;
  }

  if (firstArg === '--repl') {
    await startRepl();
    return;
  }

  if (firstArg === '--debug') {
    const file = args[1];
    if (!file) {
      console.error('Error: --debug requires a file argument');
      process.exit(1);
    }
    if (!(await runFile(path.resolve(file), { debug: true }))) {
      console.error(`Error: cannot debug ${file} (not a Prose file)`);
      process.exit(1);
    }
    return;
  }

  if (firstArg === '--run') {
    if (args.length < 2) {
      console.error('Error: --run requires a file argument');
      process.exit(1);
    }
    if (!(await runFile(path.resolve(args[1])))) {
      console.error(`Error: unknown file type: ${args[1]}`);
      process.exit(1);
    }
    return;
  }

  // Treat first argument as a file to run, with or without its extension
  const resolved = path.resolve(firstArg);
  if (fs.existsSync(resolved) && (await runFile(resolved))) return;

  for (const ext of ['.prose']) {
    if (fs.existsSync(resolved + ext)) {
      await runFile(resolved + ext);
      return;
    }
  }

  console.error(`Error: File not found: ${resolved}`);
  console.error('Use --help for usage information.');
  process.exit(1);
}

main().catch((err) => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});
