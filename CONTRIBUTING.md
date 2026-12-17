# Contributing

Prose is a small sentence-oriented language with one surface over two runtimes: JavaScript/Node.js in `js/` and Python in `python/`. Keep changes focused, keep the runtimes in parity, and keep the docs honest.

## Requirements

- Node.js 20 or newer and npm (for `js/`)
- Python 3.10 or newer (for `python/`; standard library only at runtime)

## Setup and tests

JavaScript runtime:

```bash
cd js
npm install
npm test
npm run lint
npm run format
```

Python runtime:

```bash
cd python
python -m venv .venv
.venv/Scripts/python -m unittest discover -s tests -t .   # Windows
.venv/bin/python -m unittest discover -s tests -t .       # Linux/macOS
```

CI runs the JS lint, format check, and tests on Node 20, 22, and 24, and the Python test suite on Python 3.10, 3.12, and 3.13 for Linux and Windows.

## Layout

| Path | What lives there |
| --- | --- |
| `features/` | Shared Gherkin BDD scenarios executed by both runtimes |
| `js/src/lexer/` | JS tokens and indentation-aware tokenizer |
| `js/src/parser/` | JS AST, verb signatures/phrases, concurrency forms, parser |
| `js/src/interpreter/` | JS builtins, sync evaluator, async runtime/evaluator, worker threads |
| `js/src/core/` | JS values, scopes, discourse/anaphora, vocabulary, errors |
| `js/src/host.js` | JS host bridge and `ProseRuntime` API |
| `js/src/shell/` | JS REPL and terminal UI |
| `js/test/` | Thin JS `node:test` runner (`test_bdd.js`) for the shared features |
| `python/prose/` | Python runtime: tokenizer/parser, interpreter, async runtime, worker threads, host bridge, CLI, shell |
| `python/tests/` | Thin Python `unittest` runner (`test_bdd.py`) for the shared features |

## Single shared BDD test suite

The test suite lives in `features/*.feature` and uses Given/When/Then scenarios with Gherkin doc strings. Both `js/test/test_bdd.js` and `python/tests/test_bdd.py` parse and execute the same files against their runtime. There are no duplicated JS/Python language unit suites; runtime-specific behavior is covered by scenarios whose step implementations adapt to the host API.

Supported step groups:

- Prose source (`a Prose program`, optional UTF-8 BOM), normal/recover/step-limit/debug/synchronous-host runs
- Output, result, and error assertions (`it fails with "<ErrorName>"` optionally `containing "<text>"`, `it succeeds`)
- Tokenization assertions (token counts, types, values, columns)
- Filesystem/shell setup (`a temporary working directory`, temp directory/file, shell runs, file contents, process cwd unchanged, shell source preservation)
- REPL execution/env info and completion
- Host bridge setup and calls (host function/value/module registration, host verb calls, host variables, sync-run rejection)
- Engine assertions (entity graph capacity, version metadata, debug trace)

When adding behavior, add scenarios to `features/` first. Only add or adjust step glue in `js/test/test_bdd.js` and `python/tests/test_bdd.py` when an adapter is needed for the two runtime APIs.

## Adding a language feature in both runtimes

1. Add the AST nodes and parsing rules in `js/src/parser/` and `python/prose/parser.py` (plus `ast_nodes.py`).
2. Implement execution in the sync evaluator and, when needed, the async evaluator in both runtimes.
3. Keep sync programs synchronous and preserve `interpret()`/`interpret()` dual behavior (value/coroutine in Python, value/Promise in JS).
4. Update `containsAsync`/`contains_async` detection for new async node classes in both runtimes.
5. Add shared BDD scenarios for language semantics and runtime unit tests for bridge/platform-specific details.
6. Keep `SPEC.md`, `README.md`, and `TUTORIAL.md` in sync.

## Adding an async or concurrency feature

1. Add AST nodes in `AST.js` / `ast_nodes.py` and parsing under `parser/` / `parser.py`.
2. Add async runtime helpers in `AsyncRuntime.js` / `async_runtime.py` and evaluation in `AsyncEvaluator.js` / `async_evaluator.py`.
3. Guard main-thread-only operations with `assertMainThread` / `assert_main_thread` and route worker-visible operations through the worker bridge.
4. Cover cancellation, `finally` cleanup, and error propagation in the shared `features/async.feature` suite.

## Adding a builtin or verb feature

1. Register native verbs in `js/src/interpreter/Builtins.js` and `python/prose/builtins.py`.
2. For a built-in comparator verb whose spaced infix phrase should be recognized at parse time, add its arity to `BUILTIN_COMPARATOR_SIGNATURES` in both runtimes, and add a test that exercises the spaced form.
3. Function calls use canonical verb names only (`parse-json(text)`, `transfer-money(...)`); do not add spaced function-call syntax.
4. For a new language form, add parser, evaluator, tests, and host bridge support as appropriate.
5. Overloaded verbs share dispatch behavior across both runtimes: keep parser overload signatures, `Environment` overload storage, and the `invokeVerbDefs`/`invoke_verb_defs` resolution paths in sync (including async and host call paths).
6. Keep docstrings and comments in sync with behavior.

## Host interop

The JS bridge is `js/src/host.js`; the Python bridge is `python/prose/host.py`. Both provide explicit registration (`registerFunction`/`register_function`, `registerValue`/`register_value`, `registerModule`/`register_module`), host-to-Prose calls (`callVerb`/`call_verb`, async variants), and value conversion. Keep conversions symmetric and add host tests on both sides.

## Expectations

- All shared BDD tests and both runtime unit suites pass.
- JS ESLint and Prettier are clean.
- New behavior needs a test; fixed bugs need a regression test.
- Keep `SPEC.md`, `README.md`, and `TUTORIAL.md` in sync with behavior.
- Versions stay aligned: `js/src/version.js`, `js/package.json`, `python/prose/cli.py`, and `python/pyproject.toml`.
