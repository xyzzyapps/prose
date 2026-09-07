/**
 * Regression tests for the v3 production-readiness audit.
 *
 * Each test pins a defect found in the audit so it cannot come back.
 *
 * run: node --test test/test_regressions.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { RuntimeError } from '../src/core/Errors.js';
import { Shell } from '../src/shell/Shell.js';
import { VERSION } from '../src/version.js';
import { DiscourseState } from '../src/core/Discourse.js';
import { DictionaryValue, TextValue } from '../src/core/Value.js';

function runCode(source, options = {}) {
  const lexer = new Lexer(source, '<test>');
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  const program = parser.parse();
  const interpreter = new Interpreter(null, options);
  const result = interpreter.interpret(program);
  return { output: result.output, interpreter };
}

describe('parser regressions', () => {
  it('the number is the type slot, the number is the anaphor', () => {
    assert.equal(
      runCode(
        'to is-divisible-by a number using a number\n' +
          '    return the number modulo the using number is equal to 0.\n' +
          'print is-divisible-by(9, 3).\n' +
          'print is-divisible-by(10, 3).\n'
      ).output,
      '1\n0'
    );
  });

  it('the lowercase anaphor still resolves to the last number', () => {
    assert.equal(runCode('set x to 42.\nprint the number.\n').output, '42');
  });

  it('if x is 5 parses as equality', () => {
    assert.equal(runCode('set x to 5.\nif x is 5\n    print "eq".\n').output, 'eq');
    assert.equal(
      runCode('set x to 6.\nif x is 5\n    print "eq".\notherwise\n    print "ne".\n').output,
      'ne'
    );
  });

  it('print reports the real error in a bad trailing part', () => {
    assert.throws(
      () => runCode('print "a" (1 +\n'),
      (e) => e.message && !/Expected "\." but got/.test(e.message)
    );
  });
});

describe('lexer regressions', () => {
  it('a whitespace-only line does not end an indented block', () => {
    assert.equal(
      runCode('to greet\n    print "a".\n    \n    print "b".\ngreet.\n').output,
      'a\nb'
    );
  });

  it('a UTF-8 BOM is not source text', () => {
    assert.equal(runCode('\uFEFFprint "bom-ok".\n').output, 'bom-ok');
  });
});

describe('interpreter regressions', () => {
  it('fetch rejects a non-http url instead of running it', () => {
    assert.throws(() => runCode('set page to fetch("file:///etc/passwd").\n'), RuntimeError);
  });

  it('every can be left with break', () => {
    assert.equal(
      runCode(
        'set n to 0.\nevery 0 seconds\n    increase n by 1.\n    if n >= 3\n        break.\nprint n.\n'
      ).output,
      '3'
    );
  });

  it('after 0 seconds runs the body immediately', () => {
    assert.equal(runCode('after 0 seconds print "tick".\n').output, 'tick');
  });

  it('a native builtin failure is a Prose error, not a raw Node error', () => {
    assert.throws(
      () => runCode('print unlink("definitely-not-there-prose-xyz.txt").\n'),
      RuntimeError
    );
  });
});

describe('REPL regressions', () => {
  it('.env does not crash', () => {
    const shell = new Shell();
    const log = console.log;
    console.log = () => {};
    try {
      assert.doesNotThrow(() => shell._cmdShowEnv());
    } finally {
      console.log = log;
    }
  });

  it('runs Prose statements in the REPL', async () => {
    const shell = new Shell();
    const lines = [];
    const log = console.log;
    console.log = (l) => lines.push(String(l));
    try {
      await shell._executeCode('set greeting to "Hi".\nprint greeting.\n');
      await shell._executeCode('a number named n exists.\nset n to 7.\nprint n.\n');
    } finally {
      console.log = log;
    }
    const text = lines.join('\n');
    assert.match(text, /Hi/);
    assert.match(text, /7/);
  });
});

describe('watcher regressions', () => {
  it('fires for an assignment in a nested verb scope', () => {
    assert.equal(
      runCode(
        'a number named x exists.\n' +
          'whenever x changes\n    print "changed".\n' +
          'to bump\n    increase x by 1.\n' +
          'bump.\n'
      ).output,
      'changed'
    );
  });

  it('does not fire when the value is unchanged', () => {
    assert.equal(
      runCode('set x to 1.\nwhenever x changes\n    print "changed".\nset x to 1.\nset x to 2.\n')
        .output,
      'changed'
    );
  });

  it('fires for entity properties only on change', () => {
    assert.equal(
      runCode(
        "a user named u exists.\nset u's age to 1.\n" +
          'whenever u\'s age changes\n    print "changed".\n' +
          "set u's age to 1.\nset u's age to 2.\n"
      ).output,
      'changed'
    );
  });

  it('fires for dictionary entries', () => {
    assert.equal(
      runCode(
        'a dictionary named d exists.\ninside d, "k" maps to 1.\n' +
          'whenever d\'s k changes\n    print "changed".\n' +
          'inside d, "k" maps to 2.\n'
      ).output,
      'changed'
    );
  });
});

describe('shell API', () => {
  it('runFile runs a .prose file', async () => {
    const file = 'prose_sentence_probe.prose';
    fs.writeFileSync(file, 'a number named n exists.\nset n to 7.\nprint n.\n');
    const log = console.log;
    console.log = () => {};
    try {
      const shell = new Shell();
      assert.equal(await shell.runFile(file), '7');
    } finally {
      console.log = log;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });

  it('runFile throws instead of exiting', async () => {
    const shell = new Shell();
    await assert.rejects(() => shell.runFile('no-such-file-prose.prose'), /File not found/);
  });

  it('runFile attaches the source to a Prose error', async () => {
    const file = 'prose_bad_probe.prose';
    fs.writeFileSync(file, 'print nope.\n');
    try {
      const shell = new Shell();
      await assert.rejects(
        () => shell.runFile(file),
        (err) => typeof err.proseSource === 'string' && err.proseSource.includes('print nope.')
      );
    } finally {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });
});

describe('entity graph', () => {
  it('stays bounded and indexed', () => {
    const d = new DiscourseState();
    d.maxEntities = 3;
    const values = [];
    for (let i = 0; i < 5; i++) {
      const v = new DictionaryValue();
      v.set('n', new TextValue(String(i)));
      values.push(v);
      d.registerEntity(v, `v${i}`);
    }
    assert.equal(d.entities.length, 3);
    assert.equal(d.entityIndex.size, 3);
    assert.equal(d.entityFor(values[4]).varName, 'v4');
    assert.equal(d.entityFor(values[0]), null);
  });
});

describe('working directory', () => {
  it('change directory updates the interpreter, not the process', () => {
    const dir = 'prose_cwd_probe';
    fs.mkdirSync(dir, { recursive: true });
    const before = process.cwd();
    try {
      const { output } = runCode(`change directory to "${dir}".\nprint here.\n`);
      assert.ok(output.endsWith(dir));
      assert.equal(process.cwd(), before);
    } finally {
      fs.rmdirSync(dir);
    }
  });

  it('file operations follow the interpreter directory', () => {
    const dir = 'prose_cwd_probe2';
    fs.mkdirSync(dir, { recursive: true });
    try {
      runCode(`change directory to "${dir}".\nwrite "x" to the file "inside.txt".\n`);
      assert.equal(fs.readFileSync(`${dir}/inside.txt`, 'utf8'), 'x');
      fs.unlinkSync(`${dir}/inside.txt`);
    } finally {
      fs.rmdirSync(dir);
    }
  });
});

describe('limits', () => {
  it('enforces a step budget', () => {
    const tokens = new Lexer(
      'set n to 0.\nwhile true\n    increase n by 1.\n',
      '<test>'
    ).tokenize();
    const program = new Parser(tokens).parse();
    const interpreter = new Interpreter(null, { maxSteps: 500 });
    assert.throws(() => interpreter.interpret(program), /step limit/);
  });
});

describe('debugging', () => {
  it('debug mode traces statements', () => {
    const lines = [];
    const err = console.error;
    console.error = (l) => lines.push(String(l));
    try {
      runCode('set x to 1.\nprint x.\n', { debug: true });
    } finally {
      console.error = err;
    }
    assert.ok(lines.some((l) => /\[debug\].*MutationStmt/.test(l)));
  });

  it('points a dynamic-code error at the execute line', () => {
    assert.throws(
      () => runCode('set snippet to "print missing.".\nexecute the text inside snippet.\n'),
      (e) => /In dynamic code \(from line 2\)/.test(e.message) && e.line === 2
    );
  });
});

describe('scoping', () => {
  it('verbs see their closure, not the caller scope', () => {
    assert.throws(
      () =>
        runCode('to inner\n    print local.\nto outer\n    set local to 5.\n    inner.\nouter.\n'),
      /Variable "local" does not exist/
    );
  });

  it('assignment updates a captured variable', () => {
    assert.equal(
      runCode('set x to 1.\nto bump\n    increase x by 1.\nbump.\nbump.\nprint x.\n').output,
      '3'
    );
  });
});

describe('release', () => {
  it('package.json version matches the runtime version', () => {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(pkg.version, VERSION);
  });
});
