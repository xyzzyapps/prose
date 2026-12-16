#!/usr/bin/env node
/**
 * Token-soup fuzzer for Prose.
 *
 * Each generated program runs in a child process with a timeout, so a
 * pathological input shows up as HANG instead of blocking the run. Anything
 * that is not a Prose error is a CRASH.
 *
 * Run: npm run fuzz            (default 100 programs)
 *      FUZZ_RUNS=500 npm run fuzz
 */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const RUNS = Number(process.env.FUZZ_RUNS || 100);
const TIMEOUT_MS = Number(process.env.FUZZ_TIMEOUT_MS || 2000);

// No shell, file, include, or execute words: the fuzzer must not touch the OS.
const WORDS = [
  'x',
  'is',
  '5',
  '"a"',
  'print',
  'if',
  'otherwise',
  'while',
  'for',
  'every',
  'to',
  'double',
  'a',
  'number',
  'text',
  'list',
  'dictionary',
  'exists',
  'contains',
  'the',
  'of',
  'and',
  'or',
  '-',
  '+',
  '*',
  '/',
  '(',
  ')',
  '[',
  ']',
  '.',
  '\n',
  '    ',
  'result',
  'keep',
  'try',
  'catch',
  'call',
  'with',
  'then',
  'at',
  'it',
  'those',
  'filtered-by',
  'transformed-by',
  'increase',
  'by',
  'set',
  'to',
  'inside',
  'maps',
  'changes',
  'not',
  'true',
  'false',
  'greater',
  'than',
  'equal',
  'less',
];

function makeRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const random = makeRandom(12345);

function generate() {
  const n = 1 + Math.floor(random() * 20);
  let src = '';
  for (let i = 0; i < n; i++) src += WORDS[Math.floor(random() * WORDS.length)] + ' ';
  return src;
}

// ---------------------------------------------------------------------------
// Child mode: run one program.
// ---------------------------------------------------------------------------
if (process.env.PROSE_FUZZ_SOURCE !== undefined) {
  const source = process.env.PROSE_FUZZ_SOURCE;
  const { Lexer } = await import('../src/lexer/Lexer.js');
  const { Parser } = await import('../src/parser/Parser.js');
  const { Interpreter } = await import('../src/interpreter/Interpreter.js');
  const { ProseError } = await import('../src/core/Errors.js');

  try {
    const tokens = new Lexer(source, '<fuzz>').tokenize();
    const program = new Parser(tokens, { recover: random() > 0.5 }).parse();
    new Interpreter().interpret(program);
  } catch (e) {
    if (e instanceof ProseError) process.exit(0);
    console.error(`CRASH ${e.constructor.name}: ${e.message}`);
    console.error(JSON.stringify(source));
    process.exit(2);
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Parent mode: generate and supervise.
// ---------------------------------------------------------------------------
let crashes = 0;
let hangs = 0;

for (let i = 0; i < RUNS; i++) {
  const source = generate();
  const result = spawnSync(process.execPath, [SELF], {
    env: { ...process.env, PROSE_FUZZ_SOURCE: source },
    timeout: TIMEOUT_MS,
    encoding: 'utf-8',
  });

  if (result.error && result.error.code === 'ETIMEDOUT') {
    hangs++;
    console.log('HANG', JSON.stringify(source));
  } else if (result.status === 2) {
    crashes++;
    console.log(result.stderr.trim());
  }
}

console.log(`runs: ${RUNS}, crashes: ${crashes}, hangs: ${hangs}`);
process.exit(crashes > 0 ? 1 : 0);
