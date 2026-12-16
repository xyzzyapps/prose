# Contributing

Prose is a small sentence-oriented language with one surface over one runtime. Keep changes focused and keep the docs honest.

## Requirements

- Node.js 20 or newer
- npm

## Setup

```bash
npm install
npm test
npm run lint
npm run format
```

CI runs lint, the format check, and tests on Node 20, 22, and 24 for Linux and Windows.

## Layout

| Path               | What lives there                                                       |
| ------------------ | ---------------------------------------------------------------------- |
| `src/lexer/`       | Tokens and the indentation-aware tokenizer                             |
| `src/parser/`      | AST nodes, verb signatures/phrases, concurrency forms, and the parser  |
| `src/interpreter/` | Builtin verbs, sync evaluator, async runtime/evaluator, worker threads |
| `src/core/`        | Values, scopes, discourse/anaphora, vocabulary, errors                 |
| `src/shell/`       | REPL and terminal UI                                                   |
| `test/`            | `node:test` suites, including `test_async.js`                          |

## Adding an async or concurrency feature

1. Add AST nodes in `src/parser/AST.js` and parsing under `src/parser/` (see `ConcurrencyForms.js`).
2. Add async runtime helpers in `src/interpreter/AsyncRuntime.js` and evaluation in `AsyncEvaluator.js`; keep synchronous subtrees on the sync evaluator so existing programs stay synchronous.
3. Guard main-thread-only operations with `assertMainThread` and route worker-visible operations through the `WorkerRuntime`/`WorkerEntry` bridge.
4. Update `containsAsync` detection for new async AST node classes and add cancellation/cleanup tests.
5. Keep `SPEC.md`, `README.md`, and `TUTORIAL.md` in sync.

## Adding a builtin or verb feature

1. Register native verbs in `src/interpreter/Builtins.js`.
2. For a built-in comparator verb whose spaced infix phrase should be recognized at parse time, add its arity to `BUILTIN_COMPARATOR_SIGNATURES` in `src/core/Vocabulary.js`, and add a test that exercises the spaced form.
3. Function calls use canonical verb names only (`parse-json(text)`, `transfer-money(...)`); do not add spaced function-call syntax.
4. For a new language form, add pattern parsing under `src/parser/`, execution under `src/interpreter/`, and a test in the matching `test/test_*.js` suite.
5. Keep docstrings and comments in sync with behavior.

## Expectations

- All tests pass, and ESLint and Prettier are clean.
- New behavior needs a test; fixed bugs need a regression test.
- Keep `SPEC.md`, `README.md`, and `TUTORIAL.md` in sync with behavior.
- The version lives in `src/version.js` and must match `package.json`.
