/**
 * Hyphenated verb phrases, built-in comparators, one-line try/catch, and
 * shell failure handling.
 *
 * Run: node --test test/test_verb_phrases.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { SyntaxError as ProseSyntaxError, RuntimeError } from '../src/core/Errors.js';

function runCode(source) {
  const tokens = new Lexer(source, '<test>').tokenize();
  const program = new Parser(tokens).parse();
  const result = new Interpreter().interpret(program);
  return { output: result.output, program };
}

function parseOnly(source) {
  return new Parser(new Lexer(source, '<test>').tokenize()).parse();
}

describe('hyphenated verb phrases', () => {
  it('uses spaces for user-defined hyphenated command calls', () => {
    const { output } = runCode(
      'to add-bonus a number using a number\n' +
        '    return the number plus the using number.\n' +
        'add bonus 10 using 5.\n' +
        'print it.\n' +
        'print add-bonus(10, 5).\n'
    );
    assert.equal(output, '15\n15');
  });

  it('keeps hyphenated function calls canonical', () => {
    const { output } = runCode(
      'set data to parse-json("{\\"a\\": 1}").\n' +
        'print dict-get(data, "a").\n' +
        'print parse-json("{\\"b\\": 2}").\n'
    );
    assert.equal(output, '1\n{"b" -> 2}');
    assert.match(runCode('print list-files(".").\n').output, /\w/);
    assert.throws(() => parseOnly('set x to parse json("{}").\n'), ProseSyntaxError);
    assert.throws(() => parseOnly('print transfer money(5, 10, 20).\n'), ProseSyntaxError);
  });

  it('uses each as the contextual list item', () => {
    const { output } = runCode(
      'list named scores exists.\n' +
        'scores contains 1, 5, and 9.\n' +
        'print filter(scores, each > 4).\n' +
        'keep scores where each > 5.\n' +
        'print those.\n' +
        'print others.\n' +
        'print "last=${each}".\n'
    );
    assert.equal(output, '[5, 9]\n[9]\n[1, 5]\nlast=9');
    assert.throws(
      () => runCode('list named xs exists.\nxs contains 1, 5, and 9.\nprint filter(xs, _ > 4).\n'),
      /does not exist/
    );
  });

  it('binds role references by declared role and type', () => {
    const { output } = runCode(
      'to show-source a number from a text\n' +
        '    print the from text.\n' +
        'show-source 1 from "checking".\n'
    );
    assert.equal(output, 'checking');
  });

  it('rejects unknown spaced phrases without a declaration', () => {
    assert.throws(
      () => parseOnly('if 3 is foobar baz 1\n    print "x".\n'),
      (err) => err instanceof ProseSyntaxError && /Unknown comparator phrase/.test(err.message)
    );
  });

  it('removes the compound surface', () => {
    assert.throws(() => parseOnly('if age-greater-than 18\n    print "x".\n'), ProseSyntaxError);
  });
});

describe('expanded comparators', () => {
  it('derives an infix comparator from a hyphenated verb definition', () => {
    const { output } = runCode(
      'to is-a-multiple-of a number using a number\n' +
        '    return the number modulo the using number is equal to 0.\n' +
        'if 15 is a multiple of 5\n' +
        '    print "yes".\n' +
        'if 15 is a multiple of 4\n' +
        '    print "bad".\n' +
        'otherwise\n' +
        '    print "no".\n'
    );
    assert.equal(output, 'yes\nno');
  });

  it('uses a user definition to override a built-in comparator', () => {
    const { output } = runCode(
      'to is-divisible-by a number using a number\n' +
        '    return the number modulo the using number is equal to 1.\n' +
        'if 10 is divisible by 3\n' +
        '    print "one".\n' +
        'otherwise\n' +
        '    print "no".\n' +
        'print is-divisible-by(10, 3).\n'
    );
    assert.equal(output, 'one\n1');
  });

  it('matches the longest built-in comparator phrase first', () => {
    const { output } = runCode(
      'if 5 is greater than or equal to 5\n' +
        '    print "ge".\n' +
        'if 5 is greater than or equal to 6\n' +
        '    print "bad".\n' +
        'otherwise\n' +
        '    print "lt".\n'
    );
    assert.equal(output, 'ge\nlt');
  });
});

describe('same-line try/catch and shell failures', () => {
  it('accepts try ... and catch ... on one line', () => {
    const { output } = runCode(
      'try print missing and catch the error into err print "Caught: ${err}".\n'
    );
    assert.match(output, /^Caught: Error/);
  });

  it('accepts try ... catch ... without the conjunction', () => {
    assert.equal(
      runCode('try print "ok" and catch the error into err print "caught".\n').output,
      'ok'
    );
    assert.equal(
      runCode('try print missing catch the error into err print "caught".\n').output,
      'caught'
    );
  });

  it('catches a failed shell command and binds err', () => {
    const { output } = runCode(
      'try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".\n'
    );
    assert.match(output, /^Caught: /);
  });

  it('does not catch a shell failure silently outside try', () => {
    assert.throws(() => runCode('execute the shell command `no-such-command`.\n'), RuntimeError);
  });

  it('keeps block try/catch working', () => {
    const { output } = runCode(
      'try\n' +
        '    execute the shell command `no-such-command`.\n' +
        'catch the error into err\n' +
        '    print "Caught: ${err}".\n'
    );
    assert.match(output, /^Caught: /);
  });
});
