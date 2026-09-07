# Prose

[![Built with Grok](https://img.shields.io/badge/Built_with-Grok-000000?style=flat&logo=xai&logoColor=white)](https://grok.com)

A programming language that reads like English. Statements are sentences. Blocks are indented. Everything in code is lowercase and case-sensitive.

```prose
set greeting to "Hello, World".
print greeting.
```

## Install and run

```bash
npm install
node src/index.js examples/hello.prose
```

With [Bun](https://bun.sh)

```bash
npm run build
./dist/prose.exe examples/hello.prose
```

```text
prose                        Interactive REPL
prose <file.prose>           Run a Prose file
prose --debug <file.prose>   Trace each statement to stderr
prose --help
```

The REPL runs one statement per line. Periods are optional. Same-line blocks work: `if x > 5 print "yes" otherwise print "no"`.

## The language

Keywords (`print`, `if`, `set`, `return`, `true`, `false`, `not`), types (`number`, `text`, `list`, `dictionary`, `person`), and verb names are lowercase. Variables start lowercase and may use camelCase, snake_case, or kebab-case: `score`, `myScore`, `my_score`, `my-score`. A capitalized keyword such as `Print` is a syntax error.

Assignment is `set ... to ...`; `is` and `==` are equality only. Return values with `return`.

```prose
number named age exists.
set age to 36.
if age is greater than 18
    print "Adult".
otherwise
    print "Minor".
```

### Hyphenated verbs and spaced phrases

A multi-word verb name is written with hyphens, such as `is-divisible-by` or `transfer-money`. Because the parser collects verb signatures before parsing, any declared hyphenated verb can also be written as its spaced phrase in call and comparison positions. The longest matching phrase wins.

```prose
to is-a-multiple-of a number using a number
    return the number modulo the using number is equal to 0.

if 15 is a multiple of 5
    print "yes".
```

```prose
to transfer-money a number from a number to a number
    return the number plus the from number plus the to number.

transfer money 5 from 10 to 20.
print transfer-money(5, 10, 20).
print transfer money(5, 10, 20).
```

The same rule covers built-in hyphenated functions:

```prose
set data to parse json("{\"a\": 1}").
print dict get(data, "a").
print list files(".").
```

The standard comparison verbs are `is-greater-than`, `is-less-than`, `is-greater-than-or-equal-to`, `is-less-than-or-equal-to`, `is-equal-to`, `is-not-equal-to`, and `is-divisible-by`. They provide the expanded comparators `is greater than`, `is less than`, `is greater than or equal to`, `is less than or equal to`, `is equal to`, `is not equal to`, and `is divisible by`. User-defined `to is-...` verbs add or override comparators.

Only declared verb names expand this way. Variable, property, entity, and type names such as `my-score` or `risk-registry` remain single words.

### Explicit values and calls

Function/verb calls use parentheses and comma-separated arguments. Parentheses group expressions; there are no parenthesized statement side-notes.

```prose
set page to fetch("https://example.com").
set data to parse-json(page).
set home to env("HOME").
set files to list-files(".").
set value to dict-get(dictionary, "key").
print uppercase(trim(name)).
if count > 0 and count < 10
    print "ok".
```

Use builtins instead of natural wrapper expressions:

| Operation            | Call                        |
| -------------------- | --------------------------- |
| Fetch a URL          | `fetch(url)`                |
| Parse JSON           | `parse-json(text)`          |
| Environment variable | `env(name)`                 |
| List files           | `list-files(dir)`           |
| Dictionary value     | `dict-get(dict, key)`       |
| Shell output         | `` `cmd` `` or `shell(cmd)` |
| Sum a list           | `sum(list)`                 |
| Transform a list     | `map(list, fn)`             |
| Filter a list        | `filter(list, condition)`   |

```prose
print map(scores, double).
print filter(scores, _ > 15).
```

### Verbs and role labels

Functions and variables share one namespace; functions are first-class values, so `map(scores, double)` passes the `double` function without a sigil.

A verb definition declares a positional first slot and role-labeled later slots. The fixed role vocabulary is:

`using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, `on`

`and` is not a role; it is the boolean/list conjunction.

```prose
to charge a client using a number
    print the client's name.
    print the using number.

to transfer a number from a number to a number
    print the from number.
    print the to number.
```

Role slots use their declared labels at command-style calls, in any order after the positional first argument:

```prose
charge the current client using 50.
transfer 50 from checking to savings.
transfer 50 to savings from checking.
```

Function-call style is positional:

```prose
charge(the current client, 50).
transfer(50, checking, savings).
```

Inside the body, parameters are accessible by type (`the number`) and by role (`the using number`, `the from number`). Role words are reserved and cannot be variable names.

### Entities, lists, dictionaries, and queries

```prose
person named ada exists.
set ada's age to 36.
print ada's age.

list named scores exists.
scores contains 1, 2, and 3.
print map(scores, double).

dictionary named capitals exists.
inside capitals, "France" maps to "Paris".
print dict-get(capitals, "France").

find every user in staff whose role is "admin".
print the name of the active admin.
```

`a` and `an` are optional decoration in declarations and verb slot types (`a person named ada exists`, `to greet a person`). `the` introduces reference phrases (`the active admin`, `the number`, `the name of x`), not noise words.

### Errors and shell commands

`try`/`catch` works as an indented block or on one line with `and catch` (the `and` is optional). A failed shell command statement raises an error that `catch` can handle and bind to a variable.

```prose
try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".
```

```prose
try
    execute the shell command `no-such-command`.
catch the error into err
    print "Caught: ${err}".
```

### Quotes and commands

| Write              | Meaning           |
| ------------------ | ----------------- |
| `"Hello"`          | A **string**      |
| `` `echo hello` `` | An **OS command** |

## Markdown styling

The parser accepts decorative GFM markdown around single-line words and phrases:

```prose
**print** "Hello, World".
<span style="color: red">if</span> age is greater than 18
    *print* "Adult".
```

The parser ignores emphasis, strong, strikethrough, links (keeping the visible text), and inline HTML tags (`span`, `b`, `i`, `em`, `strong`, `mark`, `a`). Blockquotes (`>`), fenced code blocks, and tables are skipped as comments; `#` lines remain comments. Markdown is decorative only: it has no runtime effect, inside `"..."`/backticks/heredocs/`{...}` it stays literal, and the original source is kept for tooling and error context.

## Learn the language

- [TUTORIAL.md](TUTORIAL.md) - a walk through Prose
- [SPEC.md](SPEC.md) - the normative reference, including the GFM markdown rules

Examples live in `examples/`.

## Development

```bash
npm test             # node:test suite
npm run test:coverage
npm run lint         # ESLint
npm run format       # Prettier
```

CI runs lint, format check, and tests on Node 20, 22, and 24 for Linux and Windows. See [CONTRIBUTING.md](CONTRIBUTING.md), and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE). Noncommercial use only.

Copyright (c) 2026 Xyzzy Apps <xyzzyapps@gmail.com>.
