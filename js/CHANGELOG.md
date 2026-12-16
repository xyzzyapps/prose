# Changelog

All notable changes to Prose are recorded here. The format follows Keep a Changelog, and versions follow Semantic Versioning.

## [3.0.0] - 2026-12-14

Hyphen becomes the primary surface; the Prose sentence surface stays fully supported.

### Added

- Execution step budget (1,000,000 steps per run by default, shared across nested interpreters, configurable with `new Interpreter(env, { maxSteps })`).
- Debug tracing: `prose --debug <file>` prints each statement to stderr.
- Fuzz harness: `npm run fuzz` runs generated programs in timed child processes and reports crashes or hangs.
- Local web playground: `npm run playground` serves a browser REPL at `http://127.0.0.1:4321`.
- Hyphen front end (`src/hyphen/`) that lowers compound-word syntax to Prose, with `--show` to inspect the lowered text.
- CLI support for `.hyphen` files (with or without the extension) and a Hyphen-first REPL that falls back to Prose.
- Source line mapping: errors in lowered Prose are reported against the `.hyphen` line that produced them.
- Shared vocabulary module (`src/core/Vocabulary.js`) used by both front ends.
- Hyphen statements: `try`/`catch`/`catch-into`, `include`, `call ... as`, `keep ... where`, `with ... then`, `label`/`jump`, `execute`, `after`/`every`, `run`/`pipe-to`, and raw `using ... { ... }` DSL blocks.
- `HYPHEN.md` as the primary language guide.
- ESLint, Prettier, coverage script, and GitHub Actions CI (Node 20/22/24 on Linux and Windows).
- Regression test suite (`test/test_regressions.js`).

### Changed

- The language is just Prose: `.prose` files are read in compound style first and fall back to English sentences. A separate `.hyphen` file is no longer needed (the extension is still accepted as an alias). `HYPHEN.md` is now `COMPOUNDS.md`, and the compound examples live in `examples/`.
- Watchers fire only when a value actually changes, across nested scopes, and for dictionary entries, indexed assignment, and plain-variable mutations.
- The entity graph is identity-indexed (O(1) registration) and bounded, evicting the oldest records.
- `Shell.runFile` throws instead of exiting the process, so the interpreter can be embedded.
- The interpreter keeps its own working directory (`Change directory`, `here`, shell commands, and file operations share it) instead of calling `process.chdir`.
- Version is single-sourced in `src/version.js`; `package.json` must match (enforced by a test).
- `engines`, `repository`, and `files` fields added to `package.json`.
- Prettier applied across the codebase.
- `Interpreter.js` split into cohesive modules under `src/interpreter/` (FileOps, ShellOps, Verbs, Signals, Expressions, Operators, Collections, Literals, Access, Names, Calls, Control, Program, Reactive, DiscourseOps, State); `Interpreter` extends `StateStatements` and keeps the core loop and dispatch.
- File and directory statements moved to `src/interpreter/FileOps.js`, shell statements to `ShellOps.js`, verb calling to `Verbs.js`, operator semantics to `Operators.js`, collection operations to `Collections.js`, literals to `Literals.js`, access expressions to `Access.js`, name resolution to `Names.js`, calls to `Calls.js`, control flow to `Control.js`, program statements to `Program.js`, watchers and timed blocks to `Reactive.js`, discourse statements to `DiscourseOps.js`, and JSON/env/fetch expressions to `Expressions.js`; control-flow signals live in `Signals.js`. Noun-phrase parsing moved to `src/parser/Phrases.js`, verb headers to `VerbDefinitions.js`, conditional headers to `Conditionals.js`, verb calls to `VerbCalls.js`, and inline side-notes to `Inline.js`; `Print`/`Result` live in `Output.js`, simple statement forms in `SimpleStatements.js`, control headers in `Control.js`, shell forms in `ShellForms.js`, file forms in `FileForms.js`, misc forms in `MiscForms.js`, declarations/assignment/mutation in `StateForms.js`, and dictionary/list/query forms in `CollectionForms.js`, and unary/postfix expressions in `Expressions.js`, and token-stream primitives in `Tokens.js`, and the statement loop in `StatementLoop.js`; `ExpressionCore.js` holds the binary operator chain and primary expressions, and `Parser.js` is a thin entry class; the shared phrase vocabulary and type rules live in `src/core/Vocabulary.js`.
- `README.md` and `SPEC.md` restructured around the two surfaces.

### Fixed

- `the using number` was unreachable as a role reference, and `the Number modulo ...` was greedily read as a noun phrase (two failing tests).
- `the Number` (type slot) was indistinguishable from the `the number` anaphor.
- A whitespace-only line inside an indented block emitted DEDENT and broke the block.
- UTF-8 BOMs in files were lexer errors.
- `the fetched content of the url ...` never parsed.
- URL text was interpolated into a `node -e` script, allowing code injection; the URL is now passed through the environment and must start with `http://` or `https://`.
- `After`/`Every` failed when stdin was redirected on Windows; delays now use `Atomics.wait`, and `Every` honors `Break`.
- REPL `.env` crashed on a nonexistent `env.labels`.
- Native builtin failures leaked raw Node errors instead of Prose errors.
- `examples/new_features.prose` left its scratch file behind.

### Security

- Fixed the figlet denial-of-service advisory (`npm audit` is clean).

[3.0.0]: https://github.com/xyzzyapps/prose/releases/tag/v3.0.0
