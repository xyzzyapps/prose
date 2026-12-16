/**
 * GFM markdown/HTML styling tests.
 *
 * Markdown is decorative and ignored at parse time only: inline wrappers
 * around words/phrases, inline HTML tags, links, and block comments
 * (blockquotes, fenced code blocks, tables) do not change runtime behavior.
 *
 * Run: node --test test/test_markdown.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { Shell } from '../src/shell/Shell.js';

function runCode(source) {
  const tokens = new Lexer(source, '<test>').tokenize();
  const program = new Parser(tokens).parse();
  const result = new Interpreter().interpret(program);
  return { output: result.output, program };
}

function parseOnly(source) {
  const tokens = new Lexer(source, '<test>').tokenize();
  return new Parser(tokens).parse();
}

describe('inline markdown', () => {
  it('ignores emphasis, strong, and strikethrough around words and phrases', () => {
    assert.equal(
      runCode(
        '**print** "a".\n' +
          'print *"b"*.\n' +
          'print __"c"__.\n' +
          'print _*"d"*_.\n' +
          'print ~~"e"~~.\n' +
          '**if** true\n' +
          '    *print* "phrase".\n' +
          '**print "wrapped phrase"**.\n' +
          '<span>if true print "span phrase"</span>.\n'
      ).output,
      'a\nb\nc\nd\ne\nphrase\nwrapped phrase\nspan phrase'
    );
  });

  it('ignores links and keeps the visible text', () => {
    assert.equal(runCode('[print](https://example.com) "linked".\n').output, 'linked');
    assert.equal(
      runCode('set x to "link".\nprint [**x**](https://example.com/a_(b)).\n').output,
      'link'
    );
  });

  it('ignores inline HTML tags, including spans with attributes', () => {
    assert.equal(
      runCode(
        '<span style="color: red">print</span> "span".\n' +
          '<b>print</b> "b".\n' +
          '<i>print</i> "i".\n' +
          '<em>print</em> "em".\n' +
          '<strong>print</strong> "strong".\n' +
          '<mark>print</mark> "mark".\n' +
          '<a href="https://x.test/?a=1>2">print</a> "a".\n'
      ).output,
      'span\nb\ni\nem\nstrong\nmark\na'
    );
  });

  it('ignores markup around values and preserves token columns', () => {
    assert.equal(runCode('print **"hi"**.\n').output, 'hi');
    const tokens = new Lexer('**print** "hi".\n', '<test>').tokenize();
    const printTok = tokens.find((t) => t.value === 'print');
    assert.equal(printTok.column, 3);
  });

  it('leaves quotes, commands, and inline code-like text verbatim', () => {
    assert.equal(
      runCode('print "**literal** <span>x</span> [a](b)".\n').output,
      '**literal** <span>x</span> [a](b)'
    );
    assert.equal(runCode('print `echo **ok**`.\n').output.trim(), '**ok**');
  });

  it('does not change arithmetic or underscore variables', () => {
    assert.equal(runCode('print 2 * 3.\nprint 2*3*4.\n').output, '6\n24');
    assert.equal(runCode('set my_var to 1.\nprint my_var.\n').output, '1');
    assert.equal(
      runCode('a list named xs exists.\nxs contains 1, 5, and 9.\nprint filter(xs, each > 4).\n')
        .output,
      '[5, 9]'
    );
  });

  it('does not strip markup across lines (single-line phrases only)', () => {
    assert.throws(() => parseOnly('*print "x".\n*"y".\n'));
  });
});

describe('block markdown comments', () => {
  it('ignores blockquote lines, including inside a block', () => {
    assert.equal(
      runCode(
        '> print "ignored".\n' +
          'if true\n' +
          '    > another comment\n' +
          '    print "inside".\n' +
          'print "after".\n'
      ).output,
      'inside\nafter'
    );
  });

  it('skips an entire fenced code block', () => {
    assert.equal(
      runCode(
        'print "before".\n' +
          '```text\n' +
          'print "ignored".\n' +
          'if true\n' +
          '    print "ignored too".\n' +
          '```\n' +
          'print "after".\n'
      ).output,
      'before\nafter'
    );
  });

  it('skips an entire table', () => {
    assert.equal(
      runCode(
        '**print** "before".\n' +
          '| name | value |\n' +
          '| --- | :---: |\n' +
          '| print | "ignored" |\n' +
          '| if | true |\n' +
          'print "after".\n'
      ).output,
      'before\nafter'
    );
  });

  it('keeps # heading lines as comments', () => {
    assert.equal(runCode('# heading\nprint "ok".\n').output, 'ok');
  });

  it('does not treat pipe threading as a table', () => {
    assert.equal(runCode('"hello" | uppercase.\nprint it.\n').output, 'HELLO');
  });
});

describe('markdown in heredocs and brace blocks', () => {
  it('leaves heredoc body markup verbatim', () => {
    const { output } = runCode(
      'set msg to <<end\n**raw** <span>x</span>\n> not a comment\nend\nprint msg.\n'
    );
    assert.match(output, /\*\*raw\*\* <span>x<\/span>/);
    assert.match(output, /> not a comment/);
  });

  it('leaves raw brace-block content verbatim', () => {
    const { output } = runCode(
      'to show a text\n    print the text.\nusing show parse {\n    **raw** <span>x</span>\n}\n'
    );
    assert.match(output, /\*\*raw\*\* <span>x<\/span>/);
  });
});

describe('raw source preservation', () => {
  it('keeps the original decorated source on errors', async () => {
    const file = 'prose_markdown_probe.prose';
    fs.writeFileSync(file, '**print** nope.\n');
    try {
      const shell = new Shell();
      await assert.rejects(
        () => shell.runFile(file),
        (err) => typeof err.proseSource === 'string' && err.proseSource.includes('**print**')
      );
    } finally {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });
});
