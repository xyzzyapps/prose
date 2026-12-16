/**
 * Compositional redesign tests: set/return assignments, explicit calls and
 * grouping, removed wrappers, consistent articles, role-labeled verb
 * arguments, and the single function/variable namespace.
 *
 * Run: node --test test/test_redesign.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { SyntaxError as ProseSyntaxError } from '../src/core/Errors.js';

function runCode(source) {
  const tokens = new Lexer(source, '<test>').tokenize();
  const program = new Parser(tokens).parse();
  const interpreter = new Interpreter();
  const result = interpreter.interpret(program);
  return { output: result.output, program, interpreter };
}

function parseOnly(source) {
  return new Parser(new Lexer(source, '<test>').tokenize()).parse();
}

describe('assignment and equality', () => {
  it('set ... to ... assigns variables, properties, and indexes', () => {
    const { interpreter, output } = runCode(
      'set x to 1.\n' +
        'set x to 2.\n' +
        'user named ada exists.\n' +
        "set ada's age to 36.\n" +
        'list named xs exists.\n' +
        'xs contains 1, 2, and 3.\n' +
        'set xs[1] to 9.\n' +
        'print x.\n' +
        "print ada's age.\n" +
        'print xs[1].\n'
    );
    assert.equal(interpreter.env.lookup('x').value, 2);
    assert.equal(output, '2\n36\n9');
  });

  it('is and == are equality only; = is not assignment', () => {
    assert.equal(runCode('set x to 5.\nif x is 5 and x == 5\n    print "eq".\n').output, 'eq');
    assert.throws(() => parseOnly('a = 2.\n'), ProseSyntaxError);
    assert.throws(() => runCode('a is 2.\n'), /does not exist/);
  });

  it('return replaces result is', () => {
    assert.equal(
      runCode('to double a number\n    return the number * 2.\nprint double(21).\n').output,
      '42'
    );
    assert.throws(() => runCode('to f\n    result is 1.\nf().\n'), /does not exist/);
  });
});

describe('explicit calls and grouping', () => {
  it('calls use parentheses and commas', () => {
    assert.equal(runCode('print uppercase(trim("  hi  ")).\n').output, 'HI');
    assert.equal(runCode('print length("hello").\n').output, '5');
    assert.equal(runCode('print substr("abcdef", 1, 3).\n').output, 'bcd');
    assert.equal(
      runCode('list named xs exists.\nxs contains "b", "a", and "c".\nprint join(sort(xs), ",").\n')
        .output,
      'a,b,c'
    );
  });

  it('parentheses group expressions only', () => {
    assert.equal(runCode('print (1 + 2) * 3.\n').output, '9');
    assert.throws(() => parseOnly('print (print "x").\n'), ProseSyntaxError);
  });

  it('old natural wrappers are gone', () => {
    assert.throws(
      () => parseOnly('set x to the fetched content of the url "https://x.test".\n'),
      ProseSyntaxError
    );
    assert.throws(() => parseOnly('set x to scores filtered-by each > 1.\n'), ProseSyntaxError);
    assert.throws(() => parseOnly('print the value for "k" inside d.\n'), ProseSyntaxError);
    assert.throws(
      () => runCode('list named xs exists.\nxs contains 1, 2.\nset x to the sum of xs.\n'),
      /does not exist|Property/
    );
  });

  it('explicit builtin replacements work', () => {
    assert.equal(runCode('print env("PROSE_REDESIGN_TEST_MISSING").\n').output, '');
    assert.equal(runCode('print parse-json("{\\"a\\": 1}").\n').output, '{"a" -> 1}');
    assert.equal(
      runCode(
        'set d to dictionary of type is "user" and name is "Ada".\nprint dict-get(d, "name").\n'
      ).output,
      'Ada'
    );
    assert.match(runCode('print list-files(".").\n').output, /\w/);
  });
});

describe('collection calls and single namespace', () => {
  it('map, filter, and sum use explicit calls', () => {
    const src =
      'to double a number\n' +
      '    return the number * 2.\n' +
      'list named scores exists.\n' +
      'scores contains 1, 2, and 3.\n' +
      'print map(scores, double).\n' +
      'print filter(scores, each > 1).\n' +
      'print sum(scores).\n';
    assert.equal(runCode(src).output, '[2, 4, 6]\n[2, 3]\n6');
  });

  it('functions and variables cannot share a name', () => {
    assert.throws(() => runCode('set map to 1.\n'), /already a function/);
    assert.throws(() => runCode('set f to 1.\nto f\n    return 2.\n'), /already a variable/);
  });
});

describe('articles', () => {
  it('a and an are optional only in declarations and slots', () => {
    assert.equal(runCode('person named ada exists.\nprint "ok".\n').output, 'ok');
    assert.equal(runCode('a person named ada exists.\nprint "ok".\n').output, 'ok');
    assert.equal(
      runCode('to greet a person\n    print the person.\na person named ada exists.\ngreet ada.\n')
        .output,
      'ada'
    );
  });

  it('the is a reference, not a noise word', () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and role is "admin" and name is "Alice".\n' +
          'print the name of the admin.\n'
      ).output,
      'Alice'
    );
    assert.throws(() => parseOnly('print the value for "k" inside d.\n'), ProseSyntaxError);
  });
});

describe('role-labeled verb arguments', () => {
  const definitions =
    'to transfer a number from a number to a number\n' +
    '    print the from number.\n' +
    '    print the to number.\n';

  it('role labels bind their declared slots and may be reordered', () => {
    assert.equal(runCode(definitions + 'transfer 50 from 1 to 2.\n').output, '1\n2');
    assert.equal(runCode(definitions + 'transfer 50 to 2 from 1.\n').output, '1\n2');
  });

  it('body references work by type and by role', () => {
    assert.equal(
      runCode(
        'to charge a client using a number\n' +
          "    print the client's name.\n" +
          '    print the using number.\n' +
          'client named c exists.\n' +
          'set c\'s name to "Ada".\n' +
          'charge c using 50.\n'
      ).output,
      'Ada\n50'
    );
  });

  it('function-call syntax is positional and uses the same namespace', () => {
    assert.equal(runCode(definitions + 'transfer(50, 1, 2).\n').output, '1\n2');
  });

  it('rejects wrong, duplicate, or missing roles at parse time', () => {
    assert.throws(() => parseOnly(definitions + 'transfer 50 with 1 from 2.\n'), /no role "with"/);
    assert.throws(() => parseOnly(definitions + 'transfer 50 from 1 from 2.\n'), /supplied twice/);
    assert.throws(() => parseOnly(definitions + 'transfer 50 from 1.\n'), /missing role "to"/);
  });

  it('requires distinct role labels after the first slot', () => {
    assert.throws(
      () => parseOnly('to mix a number a number\n    print "x".\n'),
      /needs a role label/
    );
    assert.throws(
      () => parseOnly('to mix a number using a number using a number\n    print "x".\n'),
      /declared twice/
    );
    assert.throws(
      () => parseOnly('to mix using a number\n    print "x".\n'),
      /first slot is positional/
    );
  });

  it('role words are reserved and cannot be variables', () => {
    assert.throws(() => parseOnly('set with to 1.\n'), ProseSyntaxError);
    assert.throws(() => parseOnly('set on to 1.\n'), ProseSyntaxError);
  });
});
