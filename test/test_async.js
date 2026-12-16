/**
 * Async and concurrency tests: closures, await/start, together, timers,
 * host events, cancellation, try/finally, and worker threads.
 *
 * run: node --test test/test_async.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { Environment } from '../src/core/Environment.js';
import { getRuntime } from '../src/interpreter/AsyncRuntime.js';
import { SyntaxError as ProseSyntaxError, ThreadAffinityError } from '../src/core/Errors.js';

function parse(source) {
  const tokens = new Lexer(source, '<test>').tokenize();
  return new Parser(tokens).parse();
}

async function runCode(source, options = {}) {
  const interpreter = options.interpreter || new Interpreter(options.env || null, options);
  const program = parse(source);
  const result = await interpreter.interpret(program);
  return { output: result.output, result: result.result, interpreter, program };
}

describe('closures with given', () => {
  it('creates a callable closure value', async () => {
    const { output } = await runCode(
      'set double to given a number\n' + '    return the number times 2.\n' + 'print double(21).\n'
    );
    assert.equal(output, '42');
  });

  it('captures the enclosing verb scope', async () => {
    const { output } = await runCode(
      'to tag a text\n' +
        '    return given a number\n' +
        '        return the text followed by the number.\n' +
        'set f to tag("v=").\n' +
        'print f(7).\n' +
        'print await f(8).\n'
    );
    assert.equal(output, 'v=7\nv=8');
  });

  it('supports zero-slot closures and assigned capture mutation', async () => {
    const { output } = await runCode(
      'set n to 0.\n' +
        'set inc to given\n' +
        '    increase n by 1.\n' +
        '    return n.\n' +
        'print inc().\n' +
        'print inc().\n'
    );
    assert.equal(output, '1\n2');
  });

  it('supports role-labeled closure slots', async () => {
    const { output } = await runCode(
      'set adder to given a number using a number\n' +
        '    return the number plus the using number.\n' +
        'print adder(2, 3).\n'
    );
    assert.equal(output, '5');
  });

  it('supports async closure bodies awaited by the caller', async () => {
    const { output } = await runCode(
      'set later to given a text\n' +
        '    wait 0.01 seconds.\n' +
        '    return "hi " + the text.\n' +
        'print await later("ada").\n'
    );
    assert.equal(output, 'hi ada');
  });
});

describe('await, start, and together', () => {
  it('awaits plain values without effect', async () => {
    const { output } = await runCode('print await 5.\n');
    assert.equal(output, '5');
  });

  it('runs start tasks concurrently and awaits their results', async () => {
    const { output } = await runCode(
      'to fast\n' +
        '    wait 0.02 seconds.\n' +
        '    print "fast".\n' +
        '    return 1.\n' +
        'to slow\n' +
        '    wait 0.06 seconds.\n' +
        '    print "slow".\n' +
        '    return 2.\n' +
        'set a to start slow().\n' +
        'set b to start fast().\n' +
        'print await a.\n' +
        'print await b.\n'
    );
    assert.equal(output, 'fast\nslow\n2\n1');
  });

  it('keeps synchronous programs synchronous', () => {
    const program = parse('set x to 1.\nprint x.\n');
    const result = new Interpreter().interpret(program);
    assert.equal(typeof result.then, 'undefined');
    assert.equal(result.output, '1');
  });

  it('returns a promise for programs with async forms', async () => {
    const program = parse('wait 0.01 seconds.\nprint "done".\n');
    const value = new Interpreter().interpret(program);
    assert.equal(typeof value.then, 'function');
    assert.equal((await value).output, 'done');
  });

  it('together waits for unawaited child tasks', async () => {
    const { output } = await runCode(
      'to one\n' +
        '    wait 0.02 seconds.\n' +
        '    print "one".\n' +
        'to two\n' +
        '    wait 0.03 seconds.\n' +
        '    print "two".\n' +
        'together\n' +
        '    set a to start one().\n' +
        '    set b to start two().\n' +
        'print "done".\n'
    );
    assert.equal(output, 'one\ntwo\ndone');
  });

  it('together cancels siblings on failure and runs their finally cleanup', async () => {
    const { output } = await runCode(
      'to boom\n' +
        '    wait 0.01 seconds.\n' +
        '    return 1 / 0.\n' +
        'to slow\n' +
        '    try\n' +
        '        wait 1 seconds.\n' +
        '    finally\n' +
        '        print "slow cleanup".\n' +
        'try\n' +
        '    together\n' +
        '        set a to start boom().\n' +
        '        set b to start slow().\n' +
        'catch the error into err\n' +
        '    print "caught".\n' +
        'print "after".\n'
    );
    assert.equal(output, 'slow cleanup\ncaught\nafter');
  });

  it('together reports an unawaited failed child task', async () => {
    const { output } = await runCode(
      'to boom\n' +
        '    wait 0.01 seconds.\n' +
        '    return 1 / 0.\n' +
        'try\n' +
        '    together\n' +
        '        set a to start boom().\n' +
        'catch the error into err\n' +
        '    print "caught".\n'
    );
    assert.equal(output, 'caught');
  });
});

describe('cancellation and finally', () => {
  it('cancels a task, waits for finally cleanup, then surfaces cancellation', async () => {
    const { output } = await runCode(
      'to slow\n' +
        '    try\n' +
        '        wait 1 seconds.\n' +
        '        return 1.\n' +
        '    finally\n' +
        '        print "cleanup".\n' +
        'set job to start slow().\n' +
        'wait 0.01 seconds.\n' +
        'print cancel(job).\n' +
        'print cancel(job).\n' +
        'try\n' +
        '    print await job.\n' +
        'catch the error into err\n' +
        '    print "caught".\n'
    );
    assert.equal(output, '1\n0\ncleanup\ncaught');
  });

  it('cancels children when a parent task is cancelled', async () => {
    const { output } = await runCode(
      'to child\n' +
        '    wait 0.05 seconds.\n' +
        '    print "child done".\n' +
        'to parent\n' +
        '    set c to start child().\n' +
        '    wait 1 seconds.\n' +
        '    return 0.\n' +
        'set p to start parent().\n' +
        'wait 0.01 seconds.\n' +
        'cancel(p).\n' +
        'wait 0.06 seconds.\n' +
        'print "end".\n'
    );
    assert.equal(output, 'end');
  });

  it('runs finally after return in sync and async verbs', async () => {
    const { output } = await runCode(
      'to f\n' +
        '    try\n' +
        '        return 1.\n' +
        '    finally\n' +
        '        print "sync finally".\n' +
        'to g\n' +
        '    try\n' +
        '        wait 0.01 seconds.\n' +
        '        return 2.\n' +
        '    finally\n' +
        '        print "async finally".\n' +
        'print f().\n' +
        'print await g().\n'
    );
    assert.equal(output, 'sync finally\n1\nasync finally\n2');
  });

  it('runs finally when catch returns', async () => {
    const { output } = await runCode(
      'to f\n' +
        '    try\n' +
        '        return 1 / 0.\n' +
        '    catch the error into err\n' +
        '        return 2.\n' +
        '    finally\n' +
        '        print "finally".\n' +
        'print f().\n'
    );
    assert.equal(output, 'finally\n2');
  });

  it('accepts try with finally and no catch', async () => {
    const { output } = await runCode(
      'try\n' +
        '    wait 0.01 seconds.\n' +
        '    print "try".\n' +
        'finally\n' +
        '    print "finally".\n'
    );
    assert.equal(output, 'try\nfinally');
  });
});

describe('timers', () => {
  it('runs a one-shot scheduled block', async () => {
    const { output } = await runCode(
      'schedule 0.02 seconds\n' + '    print "tick".\n' + 'wait 0.05 seconds.\n' + 'print "end".\n'
    );
    assert.equal(output, 'tick\nend');
  });

  it('cancels a repeating scheduled block and freezes its counter', async () => {
    const { output } = await runCode(
      'set count to 0.\n' +
        'set t to schedule every 0.01 seconds\n' +
        '    increase count by 1.\n' +
        'wait 0.04 seconds.\n' +
        'print cancel(t).\n' +
        'print cancel(t).\n' +
        'set frozen to count.\n' +
        'wait 0.03 seconds.\n' +
        'print frozen is equal to count.\n' +
        'print count is greater than 0.\n'
    );
    assert.equal(output, '1\n0\n1\n1');
  });

  it('rejects malformed wait and schedule forms', () => {
    assert.throws(() => parse('wait 2.\n'), ProseSyntaxError);
    assert.throws(() => parse('schedule 2\n    print "x".\n'), ProseSyntaxError);
  });
});

describe('host events', () => {
  it('emits events to handlers and returns the handler count', async () => {
    const { output } = await runCode(
      'listen to ping given an event\n' +
        '    print "a " + the event.\n' +
        'listen to ping given an event\n' +
        '    print "b " + the event.\n' +
        'print await emit-event("ping", "x").\n'
    );
    assert.equal(output, 'a x\nb x\n2');
  });

  it('matches possessive event names case-insensitively and normalizes spaces', async () => {
    const { output } = await runCode(
      "listen to button's click given an event\n" +
        '    print "click " + the event.\n' +
        'await emit-event("Button Click", "go").\n'
    );
    assert.equal(output, 'click go');
  });

  it('cancels an event subscription', async () => {
    const { output } = await runCode(
      'set a to listen to ping given an event\n' +
        '    print "a " + the event.\n' +
        'set b to listen to ping given an event\n' +
        '    print "b " + the event.\n' +
        'print cancel(a).\n' +
        'print cancel(a).\n' +
        'await emit-event("ping", "x").\n'
    );
    assert.equal(output, '1\n0\nb x');
  });

  it('passes a list payload across multiple handler slots', async () => {
    const { output } = await runCode(
      'list named payload exists.\n' +
        'payload contains 8, 9.\n' +
        'listen to "compute job" given a number using a number\n' +
        '    print the number times the using number.\n' +
        'await emit-event("compute job", payload).\n'
    );
    assert.equal(output, '72');
  });

  it('rejects malformed listen forms', () => {
    assert.throws(() => parse('listen to\n    print "x".\n'), ProseSyntaxError);
  });
});

describe('worker threads', () => {
  it('runs a worker definition on a worker thread and returns its result', async () => {
    const { output } = await runCode(
      'worker compute a number\n' +
        '    return the number times 2.\n' +
        'set job to start compute(21).\n' +
        'print await job.\n'
    );
    assert.equal(output, '42');
  });

  it('passes list arguments to workers', async () => {
    const { output } = await runCode(
      'worker total a list\n' +
        '    return sum(the list).\n' +
        'list named xs exists.\n' +
        'xs contains 1, 2, 3.\n' +
        'print await total(xs).\n'
    );
    assert.equal(output, '6');
  });

  it('isolates workers from enclosing variables', async () => {
    await assert.rejects(
      runCode(
        'set outer to 5.\n' +
          'worker read-outer\n' +
          '    return outer.\n' +
          'set job to start read-outer().\n' +
          'print await job.\n'
      ),
      /Variable "outer" does not exist/
    );
  });

  it('allows explicit main-thread blocks to run output and events', async () => {
    const { output } = await runCode(
      'listen to ping given an event\n' +
        '    print "heard " + the event.\n' +
        'worker ping-main\n' +
        '    set n to await on main thread\n' +
        '        print "from main".\n' +
        '        return await emit-event("ping", "worker").\n' +
        '    return n.\n' +
        'print await ping-main().\n'
    );
    assert.equal(output, 'from main\nheard worker\n1');
  });

  it('copies serializable worker locals into on main thread blocks', async () => {
    const { output } = await runCode(
      'worker announce a text\n' +
        '    return await on main thread\n' +
        '        print "worker said " + the text.\n' +
        '        return length(the text).\n' +
        'print await announce("hello").\n'
    );
    assert.equal(output, 'worker said hello\n5');
  });

  it('on main thread runs inline on the main runtime and yields a block value', async () => {
    const { output } = await runCode(
      'set x to await on main thread\n' + '    return 5.\n' + 'print x.\n'
    );
    assert.equal(output, '5');
  });

  it('rejects main-thread-only operations inside workers', async () => {
    for (const body of [
      'print "bad".\n    return 0.\n',
      'set s to listen to ping given an event\n        return the event.\n    return 0.\n',
      'await emit-event("ping", 1).\n    return 0.\n',
    ]) {
      await assert.rejects(
        runCode(
          'worker bad\n' + '    ' + body + 'set job to start bad().\n' + 'print await job.\n'
        ),
        (e) => e instanceof ThreadAffinityError && /main thread/.test(e.message)
      );
    }
  });

  it('on main thread without a host bridge raises ThreadAffinityError', async () => {
    const env = new Environment();
    getRuntime(env).isWorker = true;
    const interpreter = new Interpreter(env);
    const program = parse('set x to await on main thread\n    return 1.\n');
    await assert.rejects(
      async () => interpreter.interpret(program),
      (e) => e instanceof ThreadAffinityError && /bridge/.test(e.message)
    );
  });

  it('propagates worker errors to the awaiting task', async () => {
    await assert.rejects(
      runCode(
        'worker boom\n' +
          '    return 1 / 0.\n' +
          'set job to start boom().\n' +
          'print await job.\n'
      ),
      /Division by zero/
    );
  });

  it('cancels a running worker task', async () => {
    const started = Date.now();
    const { output } = await runCode(
      'worker slow\n' +
        '    wait 2 seconds.\n' +
        '    return 1.\n' +
        'set job to start slow().\n' +
        'wait 0.01 seconds.\n' +
        'print cancel(job).\n' +
        'try\n' +
        '    print await job.\n' +
        'catch the error into err\n' +
        '    print "cancelled".\n'
    );
    assert.equal(output, '1\ncancelled');
    assert.ok(Date.now() - started < 1500, 'worker cancellation should not wait for worker sleep');
  });
});
