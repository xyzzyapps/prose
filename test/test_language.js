/**
 * Language tests: capitals, operators, indexing, control, anaphora, types.
 *
 * Order (top to bottom):
 *   1. Capitals
 *   2. Assignment
 *   3. true, false, not
 *   4. Numbers and operators
 *   5. Indexing
 *   6. Lists: transformed-by, filtered-by, keep
 *   7. break and continue
 *   8. Fields
 *   9. Typed verbs
 *  10. Anaphora and interpolation
 *  11. Heredoc and quotes
 *  12. Fail-fast vs recover
 *  13. Lexer details
 *  14. REPL completion
 *
 * run: node --test test/test_language.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { SyntaxError, TypeError as ProseTypeError, RuntimeError } from '../src/core/Errors.js';
import { completer } from '../src/shell/Terminal.js';

function runCode(source) {
  const lexer = new Lexer(source, '<test>');
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  const program = parser.parse();
  const interpreter = new Interpreter();
  const result = interpreter.interpret(program);
  return { output: result.output, interpreter, program };
}

function parseOnly(source, recover = false) {
  const tokens = new Lexer(source, '<test>').tokenize();
  return new Parser(tokens, { recover }).parse();
}

// ---------------------------------------------------------------------------
// 1. Capitals
// ---------------------------------------------------------------------------

describe('1. Lowercase keywords and names', () => {
  it('accepts lowercase print', () => {
    assert.equal(runCode('print "hi".\n').output, 'hi');
  });

  it('rejects a capitalized keyword', () => {
    assert.throws(
      () => parseOnly('Print "hi".\n'),
      (e) => e instanceof SyntaxError && /lowercase/.test(e.message)
    );
    assert.throws(() => parseOnly('If x > 5\n    print "yes".\n'), SyntaxError);
    assert.throws(() => parseOnly('To greet\n    print "yes".\n'), SyntaxError);
  });

  it('rejects a colon after if', () => {
    assert.throws(() => parseOnly('if x > 5:\n    print "yes".\n'), SyntaxError);
  });

  it('accepts a lowercase verb call', () => {
    assert.equal(runCode('print uppercase("hi").\n').output, 'HI');
  });

  it('rejects a capitalized builtin verb call', () => {
    assert.throws(() => runCode('print Uppercase("hi").\n'));
  });

  it('rejects a capitalized variable assignment', () => {
    assert.throws(() => parseOnly('set Age to 30.\n'), SyntaxError);
  });

  it('accepts a lowercase variable assignment', () => {
    assert.equal(runCode('set age to 30.\nprint age.\n').output, '30');
  });

  it('rejects a capitalized declaration name', () => {
    assert.throws(() => parseOnly('a number named Age exists.\n'), SyntaxError);
  });

  it('rejects a capitalized interpolation name', () => {
    assert.throws(() => parseOnly('set name to "Ada".\nprint "${Name}".\n'), SyntaxError);
  });

  it('accepts camelCase, snake_case, and kebab-case variables', () => {
    const { interpreter } = runCode(
      'set myScore to 1.\nset my_score to 2.\nset my-score to 3.\nset other-name to 5.\n'
    );
    assert.equal(interpreter.env.lookup('myScore').value, 1);
    assert.equal(interpreter.env.lookup('my_score').value, 2);
    assert.equal(interpreter.env.lookup('my-score').value, 3);
    assert.equal(interpreter.env.lookup('other-name').value, 5);
  });

  it('identifier lookup is case-sensitive', () => {
    assert.equal(
      runCode('set myScore to 1.\nset myscore to 2.\nprint myScore.\nprint myscore.\n').output,
      '1\n2'
    );
  });

  it('rejects a capitalized entity name', () => {
    assert.throws(() => parseOnly('a user named Alice exists.\n'), SyntaxError);
  });

  it('rejects a capitalized type name', () => {
    assert.throws(() => parseOnly('a Person named ada exists.\n'), SyntaxError);
  });

  it('interpolates a type slot with a small-case name', () => {
    assert.equal(
      runCode(
        'to greet a person\n    print "Hi ${person}".\na person named ada exists.\ngreet ada.\n'
      ).output,
      'Hi ada'
    );
  });
});

// ---------------------------------------------------------------------------
// 2. Assignment
// ---------------------------------------------------------------------------

describe('2. Assignment', () => {
  it('set assigns; = is not assignment', () => {
    const { interpreter } = runCode('set a to 1.\nset b to 2.\n');
    assert.equal(interpreter.env.lookup('a').value, 1);
    assert.equal(interpreter.env.lookup('b').value, 2);
    assert.throws(() => parseOnly('a = 2.\n'), SyntaxError);
  });
});

// ---------------------------------------------------------------------------
// 3. true, false, not
// ---------------------------------------------------------------------------

describe('3. true, false, not', () => {
  it('true is 1 and false is 0', () => {
    assert.equal(runCode('print true.\nprint false.\n').output, '1\n0');
  });

  it('not false is true', () => {
    assert.equal(runCode('if not false\n    print "y".\n').output, 'y');
  });

  it('! is not', () => {
    assert.equal(runCode('if !false\n    print "y".\n').output, 'y');
  });

  it('true and false are lowercase literals', () => {
    assert.equal(runCode('print true.\nprint false.\n').output, '1\n0');
    assert.throws(() => runCode('print True.\n'));
  });
});

// ---------------------------------------------------------------------------
// 4. Numbers and operators
// ---------------------------------------------------------------------------

describe('4. Numbers and operators', () => {
  it('left to right, no precedence', () => {
    assert.equal(runCode('print 2 + 3 * 4.\n').output, '20');
  });

  it('parens for intended order', () => {
    assert.equal(runCode('print 2 + (3 * 4).\n').output, '14');
  });

  it('unary minus', () => {
    assert.equal(runCode('print -3.\n').output, '-3');
  });

  it('scientific number', () => {
    assert.equal(runCode('print 1.5e2.\nprint 1e-3.\n').output, '150\n0.001');
  });

  it('kebab name vs minus', () => {
    const { interpreter } = runCode('set x-y to 7.\n');
    assert.equal(interpreter.env.lookup('x-y').value, 7);
    assert.equal(runCode('print 5 - 3.\n').output, '2');
  });

  it('comparisons', () => {
    assert.equal(runCode('if 3 > 1 and 2 == 2\n    print "ok".\n').output, 'ok');
  });

  it('division by zero', () => {
    assert.throws(() => runCode('print 1 / 0.\n'), RuntimeError);
  });
});

// ---------------------------------------------------------------------------
// 5. Indexing
// ---------------------------------------------------------------------------

describe('5. Indexing', () => {
  const setup = 'a list named xs exists.\nxs contains "a", "b", and "c".\n';

  it('at', () => {
    assert.equal(runCode(setup + 'print xs at 0.\n').output, 'a');
  });

  it('brackets', () => {
    assert.equal(runCode(setup + 'print xs[1].\n').output, 'b');
  });

  it('item of', () => {
    assert.equal(runCode(setup + 'print item 2 of xs.\n').output, 'c');
  });

  it('assign through brackets', () => {
    assert.equal(runCode(setup + 'set xs[0] to "z".\nprint xs[0].\n').output, 'z');
  });

  it('assign through at', () => {
    assert.equal(runCode(setup + 'set xs at 1 to "q".\nprint xs at 1.\n').output, 'q');
  });
});

// ---------------------------------------------------------------------------
// 6. Lists: transformed-by, filtered-by, keep
// ---------------------------------------------------------------------------

describe('6. Lists: transformed-by, filtered-by, keep', () => {
  it('transformed-by double', () => {
    assert.equal(
      runCode(
        'to double a number\n    return the number * 2.\na list named scores exists.\nscores contains 1, 2, and 3.\nprint map(scores, double).\n'
      ).output,
      '[2, 4, 6]'
    );
  });

  it('filtered-by _', () => {
    assert.equal(
      runCode(
        'a list named scores exists.\nscores contains 1, 2, and 9.\nprint filter(scores, _ > 5).\n'
      ).output,
      '[9]'
    );
  });

  it('keep those others', () => {
    assert.equal(
      runCode(
        'a list named scores exists.\nscores contains 1, 8, and 2.\nkeep scores where _ > 5.\nprint those.\nprint others.\n'
      ).output,
      '[8]\n[1, 2]'
    );
  });
});

// ---------------------------------------------------------------------------
// 7. break and continue
// ---------------------------------------------------------------------------

describe('7. break and continue', () => {
  it('break leaves while', () => {
    assert.equal(
      runCode(
        'set n to 0.\nwhile true\n    increase n by 1.\n    if n == 3\n        break.\nprint n.\n'
      ).output,
      '3'
    );
  });

  it('continue skips the rest of a for-every body', () => {
    assert.equal(
      runCode(
        'a list named xs exists.\nxs contains 1, 2, and 3.\nfor-every n in xs\n    if n == 2\n        continue.\n    print n.\n'
      ).output,
      '1\n3'
    );
  });
});

// ---------------------------------------------------------------------------
// 8. Fields
// ---------------------------------------------------------------------------

describe('8. Fields', () => {
  it('possessive and dot are the same field', () => {
    assert.equal(
      runCode("a user named ada exists.\nset ada's age to 36.\nprint ada.age.\nprint ada's age.\n")
        .output,
      '36\n36'
    );
  });
});

// ---------------------------------------------------------------------------
// 9. Typed verbs
// ---------------------------------------------------------------------------

describe('9. Typed verbs', () => {
  it('greet a person rejects a string', () => {
    assert.throws(
      () => runCode('to greet a person\n    print the person.\ngreet "Ada".\n'),
      ProseTypeError
    );
  });

  it('greet a person accepts an entity', () => {
    assert.equal(
      runCode('to greet a person\n    print the person.\na person named ada exists.\ngreet ada.\n')
        .output,
      'ada'
    );
  });

  it('alias last word matches type', () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and name is "Al".\ncall u1 the current client.\nto settle a client\n    print the client\'s name.\nsettle the current client.\n'
      ).output,
      'Al'
    );
  });
});

// ---------------------------------------------------------------------------
// 10. Anaphora and interpolation
// ---------------------------------------------------------------------------

describe('10. Anaphora and interpolation', () => {
  it('it after a number', () => {
    assert.equal(runCode('set n to 42.\nprint it.\nprint the number.\n').output, '42\n42');
  });

  it('interpolates it', () => {
    assert.equal(runCode('set n to 7.\nprint "x=${it}".\n').output, 'x=7');
  });
});

// ---------------------------------------------------------------------------
// 11. Heredoc and quotes
// ---------------------------------------------------------------------------

describe('11. Heredoc and quotes', () => {
  it('chevron heredoc', () => {
    assert.match(runCode('set msg to <<end\n    hello\nend\nprint msg.\n').output, /hello/);
  });

  it('double quotes are a string, not a command', () => {
    assert.equal(runCode('print "echo hi".\n').output, 'echo hi');
  });
});

// ---------------------------------------------------------------------------
// 12. Fail-fast vs recover
// ---------------------------------------------------------------------------

describe('12. Fail-fast vs recover', () => {
  it('file parse throws', () => {
    assert.throws(() => parseOnly('Print "x".\nprint "y".\n', false), SyntaxError);
  });

  it('REPL recover continues', () => {
    const program = parseOnly('Print "x".\nprint "y".\n', true);
    const interpreter = new Interpreter();
    const result = interpreter.interpret(program);
    assert.equal(result.output, 'y');
  });

  it('REPL recover skips to newline when the period is omitted', () => {
    const program = parseOnly('Print "x"\nprint "y"\n', true);
    const interpreter = new Interpreter();
    const result = interpreter.interpret(program);
    assert.equal(result.output, 'y');
  });
});

// ---------------------------------------------------------------------------
// 13. Lexer details
// ---------------------------------------------------------------------------

describe('13. Lexer details', () => {
  it('scientific tokens', () => {
    const toks = new Lexer('1e-3 2.5E+2', '<t>').tokenize();
    const nums = toks.filter((t) => t.type === 'NUMBER').map((t) => t.value);
    assert.deepEqual(nums, ['1e-3', '2.5E+2']);
  });
});

// ---------------------------------------------------------------------------
// 14. REPL completion
// ---------------------------------------------------------------------------

describe('14. REPL completion', () => {
  it('Tab on an empty line does not insert indent', () => {
    const [hits] = completer('');
    assert.deepEqual(hits, []);
  });

  it('keyword completion', () => {
    const [hits] = completer('pri');
    assert.ok(hits.includes('print'));
    const [capital] = completer('Pri');
    assert.equal(capital.length, 0);
  });

  it('dot-command completion', () => {
    const [hits] = completer('.ex');
    assert.ok(hits.includes('.exit'));
  });
});
