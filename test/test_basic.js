/**
 * Core smoke tests for Prose.
 *
 * Order (top to bottom):
 *   1. Values
 *   2. Lexer
 *   3. Names, assignment, print
 *   4. Numbers and operators
 *   5. Strings, quotes, heredoc, concat
 *   6. Lists and dictionaries
 *   7. Control flow
 *   8. Verbs
 *   9. Fields and entities
 *  10. Anaphora
 *  11. Files and shell
 *
 * run: node --test test/test_basic.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import {
  NumberValue,
  TextValue,
  EntityValue,
  ListValue,
  DictionaryValue,
} from '../src/core/Value.js';

function runCode(source) {
  const lexer = new Lexer(source, '<test>');
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  const program = parser.parse();
  const interpreter = new Interpreter();
  const result = interpreter.interpret(program);
  return { output: result.output, interpreter };
}

// ---------------------------------------------------------------------------
// 1. Values
// ---------------------------------------------------------------------------

describe('1. Values', () => {
  it('NumberValue', () => {
    const v = new NumberValue(42);
    assert.equal(v.typeName(), 'number');
    assert.equal(v.toString(), '42');
    assert.equal(v.isTruthy(), true);
  });

  it('TextValue', () => {
    const v = new TextValue('hello');
    assert.equal(v.typeName(), 'text');
    assert.equal(v.toString(), 'hello');
    assert.equal(v.isTruthy(), true);
    assert.equal(new TextValue('').isTruthy(), false);
  });

  it('EntityValue', () => {
    const e = new EntityValue('user', 'Alice');
    e.set('age', new NumberValue(25));
    assert.equal(e.get('age').toString(), '25');
    assert.equal(e.blueprint, 'user');
  });

  it('ListValue', () => {
    const l = new ListValue([new NumberValue(1), new NumberValue(2)]);
    assert.equal(l.length, 2);
    assert.equal(l.isTruthy(), true);
  });

  it('DictionaryValue', () => {
    const d = new DictionaryValue();
    d.set('key', new TextValue('val'));
    assert.equal(d.get('key').toString(), 'val');
  });
});

// ---------------------------------------------------------------------------
// 2. Lexer
// ---------------------------------------------------------------------------

describe('2. Lexer', () => {
  it('tokenizes a declaration', () => {
    const tokens = new Lexer('a number named x exists.', '<test>').tokenize();
    assert.ok(tokens.length > 5);
  });

  it('emits INDENT and DEDENT', () => {
    const types = new Lexer('if x\n    print "y".\n', '<test>').tokenize().map((t) => t.type);
    assert.ok(types.includes('INDENT'));
    assert.ok(types.includes('DEDENT'));
  });
});

// ---------------------------------------------------------------------------
// 3. Names, assignment, print
// ---------------------------------------------------------------------------

describe('3. Names, assignment, print', () => {
  it('declares and assigns a number', () => {
    const { interpreter } = runCode('a number named x exists.\nset x to 42.\n');
    const val = interpreter.env.lookup('x');
    assert.ok(val instanceof NumberValue);
    assert.equal(val.value, 42);
  });

  it('prints text', () => {
    assert.equal(runCode('print "Hello, World!".\n').output, 'Hello, World!');
  });

  it('increase mutates a number', () => {
    const { interpreter } = runCode('a number named x exists.\nset x to 10.\nincrease x by 5.\n');
    assert.equal(interpreter.env.lookup('x').value, 15);
  });
});

// ---------------------------------------------------------------------------
// 4. Numbers and operators
// ---------------------------------------------------------------------------

describe('4. Numbers and operators', () => {
  it('> in if', () => {
    assert.equal(runCode('set x to 10.\nif x > 5\n    print "yes".\n').output, 'yes');
  });

  it('+ adds numbers', () => {
    assert.equal(runCode('print 2 + 3.\n').output, '5');
  });
});

// ---------------------------------------------------------------------------
// 5. Strings, quotes, heredoc, concat
// ---------------------------------------------------------------------------

describe('5. Strings, quotes, heredoc, concat', () => {
  it('followed by concatenates', () => {
    assert.equal(runCode('print "Hello" followed by " World".\n').output, 'Hello World');
  });

  it('+ concatenates text', () => {
    assert.equal(runCode('print "Hello" + " World".\n').output, 'Hello World');
  });

  it('chevron heredoc', () => {
    assert.match(runCode('set msg to <<end\n    hi\nend\nprint msg.\n').output, /hi/);
  });

  it('uppercase, length, substr', () => {
    assert.equal(
      runCode('print uppercase("hi").\nprint length("hello").\nprint substr("abcdef", 1, 3).\n')
        .output,
      'HI\n5\nbcd'
    );
  });
});

// ---------------------------------------------------------------------------
// 6. Lists and dictionaries
// ---------------------------------------------------------------------------

describe('6. Lists and dictionaries', () => {
  it('join sort first', () => {
    assert.equal(
      runCode(
        'a list named xs exists.\nxs contains "b", "a", and "c".\nprint join(sort(xs), ",").\nprint first(xs).\n'
      ).output,
      'a,b,c\nb'
    );
  });

  it('transformed-by with a kebab list name', () => {
    assert.equal(
      runCode(
        'to double a number\n    return the number * 2.\na list named my-scores exists.\nmy-scores contains 1, 2, and 3.\nset out to map(my-scores, double).\nprint out.\n'
      ).output,
      '[2, 4, 6]'
    );
  });

  it('inside maps to / the value for', () => {
    assert.equal(
      runCode(
        'a dictionary named d exists.\ninside d, "key" maps to "value".\nprint dict-get(d, "key").\n'
      ).output,
      'value'
    );
  });

  it('haskey and dictsize', () => {
    assert.equal(
      runCode(
        'a dictionary named d exists.\ninside d, "k" maps to "v".\nprint haskey(d, "k").\nprint dictsize(d).\n'
      ).output,
      '1\n1'
    );
  });
});

// ---------------------------------------------------------------------------
// 7. Control flow
// ---------------------------------------------------------------------------

describe('7. Control flow', () => {
  it('if / otherwise', () => {
    assert.equal(
      runCode(
        'a number named x exists.\nset x to 10.\nif x is greater than 5\n    print "yes".\notherwise\n    print "no".\n'
      ).output,
      'yes'
    );
  });

  it('while', () => {
    assert.equal(
      runCode(
        'a number named c exists.\nset c to 0.\nwhile c is less than 3\n    print c.\n    increase c by 1.\n'
      ).output,
      '0\n1\n2'
    );
  });

  it('break in while', () => {
    assert.equal(
      runCode(
        'set n to 0.\nwhile true\n    increase n by 1.\n    if n == 2\n        break.\nprint n.\n'
      ).output,
      '2'
    );
  });

  it('if / otherwise on one line', () => {
    assert.equal(
      runCode('set x to 10.\nif x > 5 print "yes" otherwise print "no".\n').output,
      'yes'
    );
    assert.equal(runCode('set x to 1.\nif x > 5 print "yes" otherwise print "no".\n').output, 'no');
  });

  it('while on one line', () => {
    assert.equal(runCode('set n to 0.\nwhile n < 3 increase n by 1.\nprint n.\n').output, '3');
  });

  it('if / while without a colon, indented', () => {
    assert.equal(runCode('set x to 10.\nif x > 5\n    print "yes"\n').output, 'yes');
    assert.equal(runCode('set n to 0.\nwhile n < 2\n    increase n by 1\nprint n\n').output, '2');
  });

  it('numbered list is a goto label', () => {
    assert.equal(
      runCode(
        'a number named c exists.\nset c to 0.\n1. increase c by 1.\nif c is less than 2\n    jump to the label 1.\nprint c.\n'
      ).output,
      '2'
    );
  });
});

// ---------------------------------------------------------------------------
// 8. Verbs
// ---------------------------------------------------------------------------

describe('8. Verbs', () => {
  it('to sayHello with no arguments', () => {
    assert.equal(runCode('to sayHello\n    print "Hello".\nsayHello.\n').output, 'Hello');
  });

  it('to and for-every on one line', () => {
    assert.equal(
      runCode('to double a number return the number * 2.\nprint double(21).\n').output,
      '42'
    );
    assert.equal(
      runCode('a list named xs exists.\nxs contains 1, and 2.\nfor-every n in xs print n.\n')
        .output,
      '1\n2'
    );
  });

  it('to settle a client uses the client', () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and status is "active" and role is "admin" and name is "Alice" and balanceDue is 10.\ncall u1 the current client.\nto settle a client\n    set the client\'s balanceDue to 0.\n    print "Settled " followed by the client\'s name.\nsettle the current client.\nprint balanceDue of u1.\n'
      ).output,
      'Settled Alice\n0'
    );
  });
});

// ---------------------------------------------------------------------------
// 9. Fields and entities
// ---------------------------------------------------------------------------

describe('9. Fields and entities', () => {
  it("possessive field Ada's age", () => {
    const { interpreter } = runCode("a user named alice exists.\nset alice's age to 25.\n");
    const alice = interpreter.env.lookup('alice');
    assert.ok(alice instanceof EntityValue);
    assert.equal(alice.get('age').value, 25);
  });

  it('dot field Ada.age', () => {
    assert.equal(
      runCode("a user named ada exists.\nset ada's age to 36.\nprint ada.age.\n").output,
      '36'
    );
  });

  it('the active admin from the entity graph', () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and status is "active" and role is "admin" and name is "Alice" and balance is 10\nprint name of the active admin\ncall the active admin the current client\nset the current client\'s balance to 250\nprint balance of u1\n'
      ).output,
      'Alice\n250'
    );
  });

  it('the name of is the readable form of name of', () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and status is "active" and role is "admin" and name is "Alice"\nprint the name of the active admin\n'
      ).output,
      'Alice'
    );
  });

  it('the third admin from a list of dictionaries', () => {
    assert.equal(
      runCode(
        'a list named admins exists.\n' +
          'admins contains dictionary of type is "user" and role is "admin" and name is "Ada".\n' +
          'admins contains dictionary of type is "user" and role is "admin" and name is "Bob".\n' +
          'admins contains dictionary of type is "user" and role is "admin" and name is "Cara".\n' +
          'print the name of the first admin.\n' +
          'print the name of the third admin.\n' +
          'print the name of the last admin.\n'
      ).output,
      'Ada\nCara\nCara'
    );
  });

  it('the first splitted value after split', () => {
    assert.equal(
      runCode('split("a/b", "/").\nprint the first splitted value and the second splitted value.\n')
        .output,
      'a b'
    );
  });

  it('the split is the noun form of the last split result', () => {
    assert.equal(
      runCode('split("a/b", "/").\nprint the first split.\nprint the second split.\n').output,
      'a\nb'
    );
  });

  it('the doubled value after a taught verb', () => {
    assert.equal(
      runCode(
        'to double a number\n    return the number * 2.\ndouble 21.\nprint the doubled value.\n'
      ).output,
      '42'
    );
  });

  it('a bare verb uses the last value', () => {
    assert.equal(runCode('set x to "hello".\nuppercase().\nprint it.\n').output, 'HELLO');
  });

  it('then threads a verb without naming the value', () => {
    assert.equal(
      runCode('split("a/b", "/") then uppercase() then join("-").\nprint it.\n').output,
      'A-B'
    );
  });

  it('the first with no noun is the first of those', () => {
    assert.equal(runCode('split("a/b", "/").\nprint the first and the second.\n').output, 'a b');
  });

  it('a point-free taught verb composes then', () => {
    assert.equal(
      runCode('to shout a text\n    return uppercase(trim(the text)).\nprint shout("  hi  ").\n')
        .output,
      'HI'
    );
  });

  it('pipe | is the same as then', () => {
    assert.equal(runCode('"hello" | uppercase() | reverse().\nprint it.\n').output, 'OLLEH');
  });

  it('is divisible by', () => {
    assert.equal(
      runCode('if 10 is divisible by 5\n    print "yes".\notherwise\n    print "no".\n').output,
      'yes'
    );
    assert.equal(
      runCode('if 10 is divisible by 3\n    print "yes".\notherwise\n    print "no".\n').output,
      'no'
    );
  });

  it('a multi-word verb is-divisible-by', () => {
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

  it('a taught verb used infix', () => {
    assert.equal(
      runCode(
        'to is-ready-for a number using a number\n' +
          '    return the number is equal to the using number.\n' +
          'if 3 is ready for 3\n    print "yes".\notherwise\n    print "no".\n'
      ).output,
      'yes'
    );
  });

  it('print with no argument prints it', () => {
    assert.equal(runCode('uppercase("hello").\nprint.\n').output, 'HELLO');
  });

  it('the third admin from the entity graph when there is no admins list', () => {
    assert.equal(
      runCode(
        'set a1 to dictionary of role is "admin" and name is "Ada".\n' +
          'set a2 to dictionary of role is "admin" and name is "Bob".\n' +
          'set a3 to dictionary of role is "admin" and name is "Cara".\n' +
          'print the name of the third admin.\n'
      ).output,
      'Cara'
    );
  });
});

// ---------------------------------------------------------------------------
// 10. Anaphora
// ---------------------------------------------------------------------------

describe('10. Anaphora', () => {
  it('it and the number', () => {
    assert.equal(runCode('set x to 42\nprint it\nprint the number\n').output, '42\n42');
  });

  it('keep those and others', () => {
    assert.equal(
      runCode(
        'a list named ns exists.\nns contains 1, 2, and 3.\nkeep ns where _ > 1.\nprint those.\nprint others.\n'
      ).output,
      '[2, 3]\n[1]'
    );
  });

  it('set here to the current folder', () => {
    assert.ok(runCode('print here.\n').output.length > 0);
  });

  it("it's field and there after write", () => {
    assert.equal(
      runCode(
        'set u1 to dictionary of type is "user" and name is "Bob"\nprint it\'s name\nwrite "z" to the file "_a_there.txt"\nprint cat(there)\ndelete the file there\n'
      ).output,
      'Bob\nz'
    );
  });
});

// ---------------------------------------------------------------------------
// 11. Files and shell
// ---------------------------------------------------------------------------

describe('11. Files and shell', () => {
  it('write, fileexists, cat, delete', () => {
    assert.equal(
      runCode(
        'write "xyz" to the file "_t_esh.txt".\nprint fileexists("_t_esh.txt").\nprint cat("_t_esh.txt").\ndelete the file "_t_esh.txt".\n'
      ).output,
      '1\nxyz'
    );
  });

  it('backtick command in print', () => {
    assert.match(runCode('print `echo esh-shell`.\n').output, /esh-shell/);
  });

  it('bare backtick command', () => {
    assert.match(runCode('`echo bare-ok`.\n').output, /bare-ok/);
  });
});
