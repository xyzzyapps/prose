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

| Path               | What lives there                                       |
| ------------------ | ------------------------------------------------------ |
| `src/lexer/`       | Tokens and the indentation-aware tokenizer             |
| `src/parser/`      | AST nodes, verb signatures/phrases, and the parser     |
| `src/interpreter/` | Builtin verbs and the tree-walking evaluator           |
| `src/core/`        | Values, scopes, discourse/anaphora, vocabulary, errors |
| `src/shell/`       | REPL and terminal UI                                   |
| `test/`            | `node:test` suites                                     |

## Adding a builtin or verb feature

1. Register native verbs in `src/interpreter/Builtins.js`.
2. For a hyphenated builtin whose spaced phrase should be recognized at parse time, add its arity to `BUILTIN_HYPHEN_VERB_SIGNATURES` in `src/core/Vocabulary.js`, and add a test that exercises the spaced form.
3. For a new language form, add pattern parsing under `src/parser/`, execution under `src/interpreter/`, and a test in the matching `test/test_*.js` suite.
4. Keep docstrings and comments in sync with behavior.

## Expectations

- All tests pass, and ESLint and Prettier are clean.
- New behavior needs a test; fixed bugs need a regression test.
- Keep `SPEC.md`, `README.md`, and `TUTORIAL.md` in sync with behavior.
- The version lives in `src/version.js` and must match `package.json`.
