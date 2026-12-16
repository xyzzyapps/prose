/**
 * Shared Gherkin BDD feature suite runner (JavaScript runtime).
 *
 * The feature files in /features are the single common test suite executed by
 * both the JavaScript and Python test runners. Runtime-specific step glue is
 * kept in this file and python/tests/test_bdd.py.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRuntime } from '../src/host.js';
import { Environment } from '../src/core/Environment.js';
import { DiscourseState } from '../src/core/Discourse.js';
import { DictionaryValue, TextValue } from '../src/core/Value.js';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { getRuntime } from '../src/interpreter/AsyncRuntime.js';
import { Shell } from '../src/shell/Shell.js';
import { completer } from '../src/shell/Terminal.js';
import { VERSION } from '../src/version.js';

const FEATURES_DIR = fileURLToPath(new URL('../../features', import.meta.url));

function parseFeatureFile(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const feature = { name: '', scenarios: [] };
  let scenario = null;
  let lastStep = null;
  let inDoc = false;
  let docIndent = 0;
  let docLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (inDoc) {
      if (trimmed === '"""') {
        inDoc = false;
        if (lastStep) lastStep.doc = docLines.join('\n');
        docLines = [];
        continue;
      }
      let remove = 0;
      while (remove < docIndent && line[remove] === ' ') remove++;
      docLines.push(line.slice(remove));
      continue;
    }
    if (trimmed === '"""') {
      inDoc = true;
      docIndent = line.length - line.trimStart().length;
      docLines = [];
      continue;
    }
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('@')) continue;
    if (trimmed.startsWith('Feature:')) {
      feature.name = trimmed.slice('Feature:'.length).trim();
      scenario = null;
      continue;
    }
    if (trimmed.startsWith('Scenario:')) {
      scenario = { name: trimmed.slice('Scenario:'.length).trim(), steps: [] };
      feature.scenarios.push(scenario);
      continue;
    }
    if (!scenario) continue;
    const m = trimmed.match(/^(Given|When|Then|And|But)\s+(.*)$/);
    if (m) {
      lastStep = { keyword: m[1], text: m[2].trim(), doc: null };
      scenario.steps.push(lastStep);
    }
  }
  return feature;
}

function loadFeatures() {
  const files = fs
    .readdirSync(FEATURES_DIR)
    .filter((f) => f.endsWith('.feature'))
    .sort();
  return files.map((file) =>
    parseFeatureFile(fs.readFileSync(path.join(FEATURES_DIR, file), 'utf8'))
  );
}

function quotedValue(step, rest) {
  if (step.doc !== null) return step.doc;
  const m = rest.match(/^\s*("(?:\\.|[^"])*")\s*$/);
  if (!m) throw new Error(`Expected a quoted value or doc string for step: ${step.text}`);
  return JSON.parse(m[1]);
}

function parseArg(text) {
  const t = text.trim();
  if (/^".*"$/.test(t)) return JSON.parse(t);
  if (t === 'nothing' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (!Number.isNaN(Number(t))) return Number(t);
  return t;
}

function parseArgs(text) {
  const t = text.trim();
  if (!t) return [];
  return t.split(',').map((part) => parseArg(part));
}

function makeProgramRuntime(state) {
  if (!state.runtime) state.runtime = createRuntime();
  return state.runtime;
}

async function executeProgram(state, runtime, options = {}) {
  state.error = null;
  state.output = '';
  state.result = null;
  state.wasAsync = false;
  try {
    const tokens = new Lexer(state.source, '<bdd>').tokenize();
    const parser = new Parser(tokens, options.recover ? { recover: true } : {});
    const program = parser.parse();
    let result = runtime.interpreter.interpret(program);
    state.wasAsync = !!(result && typeof result.then === 'function');
    if (state.wasAsync) result = await result;
    state.output = result.output;
    state.result = result.result;
  } catch (e) {
    state.error = e;
  }
}

async function runProgram(state, options = {}) {
  const runtime = options.freshOptions
    ? createRuntime(options.freshOptions)
    : makeProgramRuntime(state);
  await executeProgram(state, runtime, { recover: options.recover === true });
}

function registerHostBehavior(runtime, name, behavior) {
  const b = behavior.trim();
  if (b === 'adds numbers') {
    runtime.registerFunction(name, (a, b) => a + b);
  } else if (b === 'prefixes text') {
    runtime.registerFunction(name, (text) => `hello ${text}`);
  } else if (b === 'sums a list') {
    runtime.registerFunction(name, (items) => items.reduce((a, b) => a + b, 0));
  } else if (b === 'echoes its argument') {
    runtime.registerFunction(name, (value) => value);
  } else if (b === 'applies its first argument twice') {
    runtime.registerFunction(name, (fn, value) => fn(fn(value)));
  } else if (b === 'fails with "host boom"') {
    runtime.registerFunction(name, () => {
      throw new Error('host boom');
    });
  } else if (b === 'returns a boolean true') {
    runtime.registerFunction(name, () => true);
  } else if (b === 'returns nothing') {
    runtime.registerFunction(name, () => null);
  } else if (b === 'doubles after a delay') {
    runtime.registerFunction(name, async (value) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return value * 2;
    });
  } else {
    throw new Error(`Unknown host function behavior: ${behavior}`);
  }
}

async function runScenario(scenario) {
  const state = {
    source: '',
    output: '',
    result: null,
    error: null,
    wasAsync: false,
    trace: '',
    tokens: null,
    completions: null,
    replOutput: '',
    tempDir: null,
    runtime: null,
    shell: null,
    hostResult: null,
    origCwd: null,
  };

  try {
    for (const step of scenario.steps) {
      const text = step.text;
      if (text === 'a Prose program') {
        state.source = step.doc ?? '';
      } else if (text === 'a Prose program with a UTF-8 BOM') {
        state.source = `\ufeff${step.doc ?? ''}`;
      } else if (text === 'a host bridge') {
        makeProgramRuntime(state);
      } else if (text.startsWith('a host value ')) {
        const m = text.match(/^a host value "([^"]+)"$/);
        if (!m) throw new Error(`Malformed host value step: ${text}`);
        const runtime = makeProgramRuntime(state);
        runtime.registerValue(m[1], JSON.parse(step.doc ?? 'null'));
      } else if (text.startsWith('a host function ')) {
        const m = text.match(/^a host function "([^"]+)" that (.+)$/);
        if (!m) throw new Error(`Malformed host function step: ${text}`);
        registerHostBehavior(makeProgramRuntime(state), m[1], m[2]);
      } else if (text === 'the host math module is registered with prefix "host-"') {
        const runtime = makeProgramRuntime(state);
        runtime.registerModule({ sqrt: Math.sqrt }, 'host-');
      } else if (text === 'a temporary working directory') {
        state.tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prose-bdd-'));
        state.origCwd = process.cwd();
        const env = new Environment();
        env.setCwd(state.tempDir);
        state.runtime = createRuntime({ environment: env });
      } else if (text.startsWith('a temporary directory ')) {
        const m = text.match(/^a temporary directory "([^"]+)"$/);
        if (!m) throw new Error(`Malformed temporary directory step: ${text}`);
        if (!state.tempDir) {
          state.tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prose-bdd-'));
        }
        fs.mkdirSync(path.join(state.tempDir, m[1]), { recursive: true });
      } else if (text.startsWith('a temporary file ')) {
        const m = text.match(/^a temporary file "([^"]+)"$/);
        if (!m) throw new Error(`Malformed temporary file step: ${text}`);
        if (!state.tempDir) {
          state.tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prose-bdd-'));
        }
        fs.writeFileSync(path.join(state.tempDir, m[1]), step.doc ?? '', 'utf8');
      } else if (text === 'a worker runtime without a main thread bridge') {
        const env = new Environment();
        state.runtime = createRuntime({ environment: env });
        getRuntime(env).isWorker = true;
      } else if (text === 'the program runs') {
        await runProgram(state);
      } else if (text === 'the program runs in recover mode') {
        await runProgram(state, { recover: true });
      } else if (text.startsWith('the program runs with step limit ')) {
        const limit = Number(text.replace('the program runs with step limit ', '').trim());
        await runProgram(state, { freshOptions: { maxSteps: limit } });
      } else if (text === 'the program runs with debug tracing') {
        const logs = [];
        const origError = console.error;
        console.error = (...args) => logs.push(args.map(String).join(' '));
        try {
          await runProgram(state, { freshOptions: { debug: true } });
        } finally {
          console.error = origError;
        }
        state.trace = logs.join('\n');
      } else if (text === 'the source is tokenized') {
        state.tokens = new Lexer(state.source, '<bdd>')
          .tokenize()
          .map((t) => ({ type: t.type, value: t.value, column: t.column }));
      } else if (text.startsWith('the REPL completes ')) {
        const value = quotedValue({ doc: null, text }, text.slice('the REPL completes '.length));
        const [hits] = completer(value);
        state.completions = hits;
      } else if (text.startsWith('the shell runs the file ')) {
        const m = text.match(/^the shell runs the file "([^"]+)"$/);
        if (!m) throw new Error(`Malformed shell run step: ${text}`);
        state.shell = new Shell();
        const target = state.tempDir ? path.join(state.tempDir, m[1]) : path.resolve(m[1]);
        const logs = [];
        const origLog = console.log;
        console.log = (...args) => logs.push(args.map(String).join(' '));
        try {
          state.error = null;
          state.output = await state.shell.runFile(target);
        } catch (e) {
          state.error = e;
        } finally {
          console.log = origLog;
        }
      } else if (text === 'the REPL executes') {
        if (!state.shell) state.shell = new Shell();
        const logs = [];
        const origLog = console.log;
        console.log = (...args) => logs.push(args.map(String).join(' '));
        try {
          await state.shell._executeCode(step.doc ?? '');
        } finally {
          console.log = origLog;
        }
        state.replOutput += `${logs.join('\n')}\n`;
      } else if (text === 'the REPL shows environment info') {
        if (!state.shell) state.shell = new Shell();
        const origLog = console.log;
        console.log = () => {};
        try {
          state.shell._cmdShowEnv();
          state.error = null;
        } catch (e) {
          state.error = e;
        } finally {
          console.log = origLog;
        }
      } else if (text === 'the host runs the program synchronously') {
        const runtime = makeProgramRuntime(state);
        state.error = null;
        try {
          state.output = '';
          const result = runtime.runSync(state.source);
          state.output = result.output;
          state.result = result.result;
        } catch (e) {
          state.error = e;
        }
      } else if (
        text.startsWith('the host calls Prose verb ') &&
        text.includes(' asynchronously with ')
      ) {
        const m = text.match(/^the host calls Prose verb "([^"]+)" asynchronously with (.*)$/);
        if (!m) throw new Error(`Malformed async host verb call step: ${text}`);
        const runtime = makeProgramRuntime(state);
        state.hostResult = await runtime.callVerbAsync(m[1], ...parseArgs(m[2]));
      } else if (text.startsWith('the host calls Prose verb ')) {
        const m = text.match(/^the host calls Prose verb "([^"]+)" with (.*)$/);
        if (!m) throw new Error(`Malformed host verb call step: ${text}`);
        const runtime = makeProgramRuntime(state);
        state.hostResult = await runtime.callVerb(m[1], ...parseArgs(m[2]));
      } else if (text.startsWith('the host sets variable ')) {
        const m = text.match(/^the host sets variable "([^"]+)" to (.*)$/);
        if (!m) throw new Error(`Malformed host set variable step: ${text}`);
        makeProgramRuntime(state).setVariable(m[1], parseArg(m[2]));
      } else if (/^\d+ entities are registered with capacity \d+$/.test(text)) {
        const m = text.match(/^(\d+) entities are registered with capacity (\d+)$/);
        const count = Number(m[1]);
        const capacity = Number(m[2]);
        const d = new DiscourseState();
        d.maxEntities = capacity;
        const values = [];
        for (let i = 0; i < count; i++) {
          const v = new DictionaryValue();
          v.set('n', new TextValue(String(i)));
          values.push(v);
          d.registerEntity(v, `v${i}`);
        }
        assert.equal(d.entities.length, capacity);
        assert.equal(d.entityIndex.size, capacity);
        assert.equal(d.entityFor(values[count - 1]).varName, `v${count - 1}`);
        assert.equal(d.entityFor(values[0]), null);
      } else if (text.startsWith('the output is')) {
        if (state.error) {
          throw new Error(`Unexpected program error: ${state.error.name}: ${state.error.message}`);
        }
        const expected = quotedValue(step, text.slice('the output is'.length));
        assert.equal(state.output, expected, `${scenario.name} :: ${text}`);
      } else if (text.startsWith('the output contains')) {
        if (state.error) {
          throw new Error(`Unexpected program error: ${state.error.name}: ${state.error.message}`);
        }
        const needle = quotedValue(step, text.slice('the output contains'.length));
        assert.ok(
          state.output.includes(needle),
          `${scenario.name} :: expected output to contain ${JSON.stringify(needle)}, got ${JSON.stringify(state.output)}`
        );
      } else if (text.startsWith('the output does not contain')) {
        if (state.error) throw state.error;
        const needle = quotedValue(step, text.slice('the output does not contain'.length));
        assert.ok(
          !state.output.includes(needle),
          `${scenario.name} :: expected output not to contain ${JSON.stringify(needle)}`
        );
      } else if (text.startsWith('the result is')) {
        if (state.error) {
          throw new Error(`Unexpected program error: ${state.error.name}: ${state.error.message}`);
        }
        const expected = quotedValue(step, text.slice('the result is'.length));
        assert.equal(String(state.result), expected, `${scenario.name} :: ${text}`);
      } else if (text === 'the program was synchronous') {
        assert.equal(state.wasAsync, false, `${scenario.name} :: expected synchronous run`);
      } else if (text === 'the program was asynchronous') {
        assert.equal(state.wasAsync, true, `${scenario.name} :: expected asynchronous run`);
      } else if (text.startsWith('the trace contains')) {
        const needle = quotedValue(step, text.slice('the trace contains'.length));
        assert.ok(state.trace.includes(needle), `${scenario.name} :: trace missing ${needle}`);
      } else if (text.startsWith('the REPL output contains')) {
        const needle = quotedValue(step, text.slice('the REPL output contains'.length));
        assert.ok(
          state.replOutput.includes(needle),
          `${scenario.name} :: REPL output missing ${needle}`
        );
      } else if (text === 'completions are empty') {
        assert.deepEqual(state.completions, [], `${scenario.name} :: expected no completions`);
      } else if (text.startsWith('completions include')) {
        const needle = quotedValue(step, text.slice('completions include'.length));
        assert.ok(
          state.completions.includes(needle),
          `${scenario.name} :: missing completion ${needle}`
        );
      } else if (/^there are more than \d+ tokens$/.test(text)) {
        const n = Number(text.match(/^there are more than (\d+) tokens$/)[1]);
        assert.ok(
          state.tokens.length > n,
          `${scenario.name} :: expected >${n} tokens, got ${state.tokens.length}`
        );
      } else if (text.startsWith('the token types include')) {
        const needle = quotedValue(step, text.slice('the token types include'.length));
        assert.ok(
          state.tokens.some((t) => t.type === needle),
          `${scenario.name} :: token type ${needle} missing`
        );
      } else if (text.startsWith('the token values include')) {
        const needle = quotedValue(step, text.slice('the token values include'.length));
        assert.ok(
          state.tokens.some((t) => t.value === needle),
          `${scenario.name} :: token value ${needle} missing`
        );
      } else if (/^the token .* is at column \d+$/.test(text)) {
        const m = text.match(/^the token ("(?:\\.|[^"])*") is at column (\d+)$/);
        const value = JSON.parse(m[1]);
        const col = Number(m[2]);
        const tok = state.tokens.find((t) => t.value === value);
        assert.ok(tok, `${scenario.name} :: token ${value} not found`);
        assert.equal(tok.column, col, `${scenario.name} :: token column`);
      } else if (text.startsWith('the host result is')) {
        const expected = quotedValue(step, text.slice('the host result is'.length));
        assert.equal(String(state.hostResult), expected, `${scenario.name} :: host result`);
      } else if (text.startsWith('the host variable ')) {
        const m = text.match(/^the host variable "([^"]+)" is "([^"]*)"$/);
        if (!m) throw new Error(`Malformed host variable step: ${text}`);
        const runtime = makeProgramRuntime(state);
        assert.equal(String(runtime.getVariable(m[1])), m[2], `${scenario.name} :: host variable`);
      } else if (text.startsWith('the shell error source contains')) {
        const needle = quotedValue(step, text.slice('the shell error source contains'.length));
        assert.ok(state.error, `${scenario.name} :: expected shell error`);
        const source = state.error.proseSource ?? state.error.prose_source ?? '';
        assert.ok(
          source.includes(needle),
          `${scenario.name} :: shell error source missing ${needle}`
        );
      } else if (text.startsWith('the file ')) {
        const m = text.match(/^the file "([^"]+)" contains "((?:\\.|[^"])*)"$/);
        if (!m) throw new Error(`Malformed file content step: ${text}`);
        const target = path.join(state.tempDir ?? process.cwd(), m[1]);
        const content = fs.readFileSync(target, 'utf8');
        const needle = JSON.parse(`"${m[2]}"`);
        assert.ok(content.includes(needle), `${scenario.name} :: file ${m[1]} missing ${needle}`);
      } else if (text === 'the process working directory is unchanged') {
        assert.equal(process.cwd(), state.origCwd, `${scenario.name} :: process cwd changed`);
      } else if (text === 'the runtime version matches its package metadata') {
        const pkg = JSON.parse(
          fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')
        );
        assert.equal(VERSION, pkg.version);
      } else if (text.startsWith('the error message does not contain')) {
        const needle = quotedValue(step, text.slice('the error message does not contain'.length));
        assert.ok(state.error, `${scenario.name} :: expected an error`);
        assert.ok(
          !String(state.error.message ?? state.error).includes(needle),
          `${scenario.name} :: error message unexpectedly contained ${needle}`
        );
      } else if (text === 'it fails') {
        assert.ok(state.error, `${scenario.name} :: expected the program to fail`);
      } else if (text.startsWith('it fails with')) {
        const m = text.match(/^it fails with\s+"([^"]+)"(?:\s+containing\s+"((?:\\.|[^"])*)")?$/);
        if (!m) throw new Error(`Malformed error assertion: ${text}`);
        const expectedName = m[1];
        const expectedSubstring = m[2] !== undefined ? JSON.parse(`"${m[2]}"`) : null;
        assert.ok(
          state.error,
          `${scenario.name} :: expected failure ${expectedName}, but the program succeeded`
        );
        const actualName = state.error.name || state.error.constructor?.name;
        assert.equal(actualName, expectedName, `${scenario.name} :: error name`);
        if (expectedSubstring !== null) {
          const message = String(state.error.message ?? state.error);
          assert.ok(
            message.includes(expectedSubstring),
            `${scenario.name} :: expected error message to contain ${JSON.stringify(expectedSubstring)}, got ${JSON.stringify(message)}`
          );
        }
      } else if (text === 'it succeeds') {
        if (state.error) throw state.error;
      } else {
        throw new Error(`Unknown BDD step: ${step.keyword} ${text}`);
      }
    }
  } finally {
    if (state.tempDir) {
      try {
        fs.rmSync(state.tempDir, { recursive: true, force: true });
      } catch {
        // best effort cleanup
      }
    }
  }
}

for (const feature of loadFeatures()) {
  describe(`BDD: ${feature.name}`, () => {
    for (const scenario of feature.scenarios) {
      it(scenario.name, async () => {
        await runScenario(scenario);
      });
    }
  });
}
