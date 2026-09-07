# TODO.md

- [x] Interactive REPL (`prose` / `prose --repl`). One statement per line; periods optional.
- [x] Execution step budget: 1,000,000 steps per run, shared by the run, configurable via `new Interpreter(env, { maxSteps })`; runaway programs raise a Prose error
- [x] Fuzz harness with a per-program child-process timeout (`npm run fuzz`; 150 seeded token-soup programs: 0 crashes, 0 hangs)
- [x] Debug tracing: `prose --debug <file>` prints each statement to stderr
- [ ] Interactive step-through debugger (breakpoints, step, inspect)
- [x] Source-mapped dynamic errors: a failure in `Execute` reports the Execute line and the dynamic detail
- [ ] Compile to JavaScript (transpiler)
- [x] Web playground: `npm run playground` serves a browser REPL at http://127.0.0.1:4321
- [x] Pipe support: `|` / `then` thread verbs (point-free). Shell `and pipe to` is separate.
- [ ] Redirect support: `>` and `>>` for file output
- [x] Environment variable access (`the environment variable "HOME"`)
- [ ] Tab completion for variables and verbs
- [ ] Multi-line editing with cursor movement

## v3 production readiness (audit 2026-12-14)

Correctness (verified)

- [x] `test_basic.js` "a multi-word verb Is Divisible By" and "a taught verb used infix" fail: `the using number` is unreachable (PHRASE_STOP stops at role fillers) and `the Number modulo` is greedily read as a noun phrase
- [x] Whitespace-only line inside an indented block emits DEDENT and breaks the block
- [x] UTF-8 BOM in a file is a lexer error (only the REPL strips it)
- [x] `If x is 5` parses as equality when the right side is a literal (a bare word still means a taught infix verb)
- [x] `Every N seconds` blocks with an OS sleep; `timeout` fails when stdin is redirected on Windows
- [x] REPL `.env` command crashes (`env.labels` does not exist)
- [x] Watchers: fire only on value changes, across nested scopes, and for dictionary entries and plain-variable mutations
- [x] Native builtins leak raw Node errors instead of Prose errors
- [x] `Print` surfaces the real parse error instead of a generic leftover-token error

Security

- [x] `the fetched content of the url` interpolates the URL into a `node -e` script; a URL containing `\"` can inject code
- [x] `npm audit`: 1 high-severity advisory (figlet)

Architecture

- [x] One grammar source of truth: `src/core/Vocabulary.js` now owns the hyphen joints, role fillers, and anaphor words shared by both front ends
- [x] Interpreter split complete: all statements and expressions live in FileOps, ShellOps, Verbs, Signals, Expressions, Operators, Collections, Literals, Access, Names, Calls, Control, Program, Reactive, DiscourseOps, and State; `Interpreter.js` is the core loop and dispatch
- [x] Parser split: `Parser.js` is a ~8 KB entry class; forms live in 16 modules over `TokenStream` -> `StatementLoop` -> `ExpressionCore`
- [x] Builtins are registered once on the root environment; child scopes inherit them
- [x] Entity graph is identity-indexed (O(1) registration) and bounded (oldest records evicted)
- [x] Scoping verified lexical: a verb cannot see its caller's locals, and assignment updates captured variables (tests added)
- [x] Embeddable API: `Shell.runFile` no longer exits the process, and the interpreter keeps its own working directory (no `process.chdir`)

Tooling and release

- [x] CI (GitHub Actions) on Node 20/22/24, Windows and Linux
- [x] ESLint + Prettier config and `lint` script
- [x] Coverage reporting; expand tests (151 tests, ~79% line coverage)
- [x] `engines` field
- [x] Single-source version (`src/version.js`, enforced by a test)
- [x] Repo hygiene: pruned the stale worktree, deleted `experiment/rag`
- [x] Release tags and changelog (`CHANGELOG.md`, tag `v3.0.0`)
- [ ] Push `v3` and publish the release (the tag is local)
- [x] Docs: SPEC section order fixed (2.x and 4.32x)

Decided

- [x] Surface syntax for v3: compound style is primary (`prose file.prose`); English sentences remain supported

Hyphen-first work

- [x] Surface is called Prose: `.prose` files are compound-first (English sentences fall back), and `prose --show` lowers any Prose file
- [x] Renamed the Hyphen-named internals: `src/hyphen/` is now `src/compounds/`, the `.hyphen` alias is gone, and the compound examples live in `examples/`
- [x] Removed "Hyphen" as a language name from SPEC/COMPOUNDS/README/CONTRIBUTING (only the hyphen character remains)
- [x] CLI accepts `.prose` files directly and the REPL speaks compound style by default (with Prose fallback)
- [x] Share one grammar vocabulary between the Prose parser and the Hyphen translator (no drifting tables)
- [x] Extend Hyphen coverage: try/catch, include, alias/call, keep, with, jump/label, execute, timed blocks, pipe shell, DSL brace blocks, `then`/`|` threading, numbered labels, file management, env/fetch/JSON/list-files expressions
- [x] Extended compound coverage: dictionary literals (`dictionary-of type-is "User" and name-is "Ada"`) and `item N of X` (written `X-at N`)
- [x] Map lowered Prose lines back to Hyphen source lines for error reporting
- [x] Decide lowering strategy: emit Prose text with a source line map (revisit an AST lowering later)
- [ ] Make Hyphen the documented surface: COMPOUNDS.md and README are Hyphen-first; TUTORIAL and SPEC still need a full rewrite
- [x] Tests for the Hyphen statements plus a lowering line-map test

## Lowercase language and GFM markdown styling (2026-12-16)

Lowercase keywords (case-sensitive)

- [x] Make parser keyword/grammar matching exact lowercase; capitalized keyword spellings are not keywords
- [x] Lowercase keywords, types, verbs, builtins, `true`/`false`/`not`; hyphenate multi-word verb names (`is-divisible-by`)
- [x] Keep lowercase-starting camelCase variable names; update type checks so unknown lowercase types are entity blueprints
- [x] Update compound lowering to emit lowercase Prose and allow hyphenated `to-...` verb definitions
- [x] Rewrite examples, docs, tutorial sample, and tests to lowercase; add case-sensitivity tests

GFM markdown styling (parser-level only, decorative)

- [x] Ignore inline markdown around single-line words/phrases: emphasis, strong, strikethrough, links (visible text), inline HTML `span`, `b`, `i`, `em`, `strong`, `mark`, `a`
- [x] Skip blockquotes (`>`), fenced code blocks (` ``` `), and tables as comments; keep `#` heading lines as comments
- [x] Apply the same markdown ignoring in the compound front end; leave strings, backticks, heredocs, and `{...}` blocks untouched
- [x] Keep raw source for REPL/errors/tooling; styling has no runtime effect
- [x] Add markdown tests; update SPEC.md, README.md, TUTORIAL.md, COMPOUNDS.md and docstrings

## Prose grammar redesign: compositionality (2026-12-16)

- [x] Separate assignment from equality: assignment only `set <target> to <expr>.`; `=` dropped; `is`/`==` equality only; `result is` replaced with `return <expr>.`
- [x] Remove natural wrapper expressions: replaced with explicit calls `fetch`, `parse-json`, `env`, `list-files`, `dict-get`, `shell`, `sum`, `map`, `filter`
- [x] Add explicit expression syntax: parenthesized grouping, call arguments `name(arg1, arg2)`, strict argument parsing, no statement side-notes in parentheses
- [x] Make articles consistent: `a`/`an` only optional declaration/slot decoration; `the` only for explicit reference phrases; removed semantic `the` from operation names
- [x] Give role words specific meaning: role labels are declared parameter labels (`using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, `on`); first slot positional; later slots require distinct roles; command-style calls match declared roles in any order; function-call syntax is positional; body access by type and role; `and` removed from roles
- [x] Add parse-time verb-signature pre-pass (forward verb definitions, role validation) and single function/variable namespace with collision checks
- [x] Isolate anaphora/coreference into a dedicated reference primitive parser, separate from expression/call parsing
- [x] Update compound lowering to emit the redesigned Prose syntax; update parser, interpreter, tests, examples, SPEC.md, README.md, TUTORIAL.md, COMPOUNDS.md, and docstrings

## Hyphenated verb phrases, one-line errors, and removal of the compound front end (2026-12-16)

- [x] Remove the compound/lowering front end entirely: delete `src/compounds/`, `COMPOUNDS.md`, compound examples/tests, `JOINTS`/`KEBAB_OPERATORS`, `--show`, compound REPL/playground/index/fuzz paths, and stale docs
- [x] Use declared hyphenated verb names as the source of spaced verb phrases: user-defined verbs plus built-in hyphenated verbs (`parse-json`, `list-files`, `dict-get`, comparators); longest phrase match in command calls, expression calls, and `is-...` infix expressions
- [x] Register built-in comparator verbs (`is-greater-than`, `is-less-than`, `is-greater-than-or-equal-to`, `is-less-than-or-equal-to`, `is-equal-to`, `is-not-equal-to`, `is-divisible-by`) and remove the one-off `divisible_by` operator special case
- [x] Support same-line `try <statement> and catch ... <statement>.` (optional `and` before `catch`)
- [x] Make failed shell command statements (`execute`/`run` and pipes) raise `RuntimeError` so `try`/`catch` catches them and binds `err`
- [x] Add tests for user-defined/built-in spaced verb phrases, comparator overrides, longest match, same-line try/catch, and caught shell failures
- [x] Update SPEC.md, README.md, TUTORIAL.md, CONTRIBUTING.md, examples, and docstrings; run format, lint, format check, tests, and fuzz
- [x] Switch the license to PolyForm Noncommercial 1.0.0 with copyright/notice details from git config (`Xyzzy Apps <xyzzyapps@gmail.com>`)
