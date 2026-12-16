# Prose Language Specification (SPEC.md)

This document is the normative description of Prose for advanced users, implementers, and agents implementing, generating, or reviewing Prose. It covers the complete grammar, runtime semantics, architecture diagrams, error handling, and internal mechanisms. The implementation in `src/` is the reference.

## 1. Overview

Prose is a declarative, sentence-oriented programming language. Statements are sentences or commands. Blocks are indentation-based. There is one language surface: lowercase English sentences with explicit calls and grouping.

Multi-word verb names are hyphenated (`is-divisible-by`, `transfer-money`). Because verb signatures are collected before parsing, a declared user hyphenated verb can also be written as its spaced phrase in command-call position (`transfer money 5 from 1 to 2.`), and a two-slot `is-...` verb forms an infix comparison (`is divisible by`). Function calls keep their canonical hyphenated names (`transfer-money(5, 1, 2)`). The longest matching declared phrase wins.

### Design Principles

1. **Readable sentences**: statement keywords are lowercase English words.
2. **Compositional expressions**: values, calls, and grouping have explicit boundaries.
3. **One namespace**: functions and variables share a namespace; functions are first-class values.
4. **Explicit roles**: verb arguments after the first are named with role labels in command style.
5. **Hyphenated verbs expand by word**: declared `is-...` verbs form infix comparisons; other user-defined hyphenated verbs form spaced command calls. Function calls use canonical hyphenated names.
6. **Decorative markdown**: GFM styling is ignored at parse time, never at runtime.
7. **Everything is text-compatible**: values can be rendered as strings; commands and interpolation are built in.
8. **Explicit concurrency**: tasks, timers, events, and worker threads use explicit keywords (`start`, `await`, `together`, `schedule`, `listen`, `worker`) with cooperative cancellation and structured `finally` cleanup.

---

## 2. Lexical Structure

### 2.1 Tokens

| Token Type              | Description                                               | Example                     |
| ----------------------- | --------------------------------------------------------- | --------------------------- |
| `WORD`                  | Identifiers, keywords, types, verb/role words             | `alice`, `print`, `exists`  |
| `NUMBER`                | Integers and decimals                                     | `42`, `3.14`, `1.5e2`       |
| `TEXT`                  | Double-quoted strings                                     | `"Hello, World!"`           |
| `COMMAND`               | Backtick-quoted OS command                                | `` `echo hello` ``          |
| `HEREDOC`               | Multiline text block                                      | (see 2.6)                   |
| `POSSESSIVE`            | Possessive marker                                         | `'s`                        |
| `PERIOD`                | Sentence terminator                                       | `.`                         |
| `COMMA`                 | Argument / list separator                                 | `,`                         |
| `LPAREN` / `RPAREN`     | Grouping and call delimiters                              | `(` `)`                     |
| `BRACEBLOCK`            | Raw text between `{ }`                                    | DSL content                 |
| `DOT`                   | Field access when `.` is immediately followed by a letter | `ada.age`                   |
| `BULLET`                | Markdown list marker at line start                        | `- `, `* `, `+ `            |
| `OPERATOR`              | Symbolic operators                                        | `+ - * / % > < >= <= == !=` |
| `LBRACKET` / `RBRACKET` | Index delimiters                                          | `xs[0]`                     |
| `INDENT` / `DEDENT`     | Indentation change (virtual)                              |                             |
| `NEWLINE`               | End of a source line                                      | `\n`                        |
| `EOF`                   | End of file (virtual)                                     |                             |
| `INTERPOLATED`          | String with `${var}` interpolation                        | `"Hello, ${name}"`          |

### 2.2 Case (normative)

- Keywords and grammar words are exact lowercase and case-sensitive: `print`, `if`, `otherwise`, `while`, `for`, `every`, `to`, `set`, `return`, `not`, `true`, `false`, `try`, `catch`, `finally`, `keep`, `call`, `using`, `include`, `whenever`, `after`, `read`, `write`, `delete`, `make`, `change`, `copy`, `rename`, `touch`, `append`, `run`, `execute`, `break`, `continue`, `label`, `jump`, `inside`, `find`, `given`, `await`, `start`, `wait`, `together`, `schedule`, `listen`, `worker`, `main`, `thread`, `a`, `an`. `result` is an ordinary identifier, not a keyword. `on` is a role word and grammar keyword.
- Verb names, builtins, and types are lowercase.
- Variables start with a lowercase letter or `_`; the rest may use camelCase, snake_case, or kebab-case: `score`, `myScore`, `my_score`, `my-score`. `Age is 30.` and `set Age to 30.` are syntax errors.
- Capitalized keyword spellings (`Print`, `If`, `Set`, ...) are not keywords and raise a syntax error with the lowercase spelling suggested.
- Runtime name lookup is case-sensitive: `myScore` and `myscore` are different names.

### 2.3 Statement terminators

A statement ends at the first of: `PERIOD`, `NEWLINE`, `DEDENT`, `EOF`, or `RPAREN` inside an argument/group. A missing period at line end is valid.

A `.` immediately followed by a letter is `DOT` (field access: `ada.age`), not a terminator. `1. print "one"` is a numbered list item. `3.14` is a number.

### 2.4 Indentation

Spaces or tabs (1 tab = 4 spaces). `INDENT`/`DEDENT` tokens are emitted Python-style. Blank lines and whitespace-only lines do not change indentation.

### 2.5 Comments and markdown blocks

- `#` starts a line comment. Lines whose first non-space character is `#` are skipped.
- GFM blockquotes (lines starting with `>`) are skipped as comments.
- Fenced code blocks (` ``` ` or `~~~`, three or more) are skipped entirely, from opening fence through closing fence, including body.
- GFM tables (header row, delimiter row, body rows) are skipped entirely.
- `#` headings remain line comments.

### 2.6 Heredocs

```prose
a text named x exists as follows until TERMINATOR
    content lines
TERMINATOR
```

Also supported as a chevron heredoc expression:

```prose
set msg to <<TERMINATOR
    content lines
TERMINATOR
```

The terminator is a custom word. Content is verbatim until a line starting with the terminator. The lexer emits `HEREDOC`; the declaration consumes it.

### 2.7 Quotes and commands

| Form            | Meaning                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------- |
| `"text"`        | **String** (Text). Escapes: `\"`, `\\`, `\n`, `\t`, `\r`. Interpolation: `"Hello, ${name}"`.      |
| `` `command` `` | **Command**. Never a string. As a statement it runs; as an expression it captures stdout as Text. |

Commands may not span lines; backslash escapes `` \` `` and `\\`.

### 2.8 Articles and references

- `a` and `an` are optional decoration only in declarations and verb slot types:
  - `a person named ada exists.` / `person named ada exists.`
  - `to greet a person`
- `the` is a reserved reference determiner and is not skipped as noise. It introduces reference phrases and property references:
  - `the active admin`, `the number`, `the third admin`
  - `the name of x`, `the from number` (role-typed slot in a verb body)
- `the` is not part of any builtin operation name.

### 2.9 Identifiers, types, verbs, roles, verb phrases

- **Types**: builtins `number`, `text`, `list`, `dictionary`, `account`, `system`; custom types are lowercase names of at least two letters (`person`, `client`). Unknown custom types create entity blueprints.
- **Verb names**: lowercase single words; multi-word verb names are hyphenated (`is-divisible-by`, `transfer-money`).
- **Built-in hyphenated verbs**: `parse-json`, `list-files`, `dict-get`, `emit-event`, and the comparison verbs `is-greater-than`, `is-less-than`, `is-greater-than-or-equal-to`, `is-less-than-or-equal-to`, `is-equal-to`, `is-not-equal-to`, `is-divisible-by`.
- **Async built-in verbs**: `cancel(handle)` and `emit-event(event, payload)` (section 4.3).
- **Spaced verb phrases**: a declared user hyphenated verb name can also be written as its words separated by spaces in command-call position.
  - A two-slot user-defined `to is-...` verb (or a built-in comparator) forms an infix comparison: `left is ... right`.
  - Other user-defined hyphenated verbs form prefix command calls: `transfer money 5 from 1 to 2.`
  - Function-call syntax always uses the canonical hyphenated name: `transfer-money(5, 1, 2)`, `parse-json(text)`, `dict-get(d, "key")`, `list-files(".")`. Spaced function calls such as `transfer money(5, 1, 2)` or `parse json(text)` are not supported.
  - Matching uses declared user verb signatures collected before parsing plus the built-in comparator signatures. The longest matching phrase wins.
  - Only user verb names and built-in comparators expand. Variables, properties, entities, aliases, types, and non-comparator built-ins keep their canonical spelling.
- **Role words**: fixed reserved set `using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, `on`. `and` is not a role word; it is boolean/list conjunction. Role words cannot be variable names.
- **Word grammar**: hyphens bind inside one word (`my-score`, `is-divisible-by`). Put spaces around `-` for subtraction: `x - y`.

### 2.10 GFM markdown styling (decorative)

GFM markdown and inline HTML are decorative source styling. They are ignored at parse time only: the original source is retained for tooling, REPL display, and error context. Styling has no runtime effect.

**Inline markup** (around single-line words or phrases):

- Emphasis/strong: `*em*`, `_em_`, `**strong**`, `__strong__`
- Strikethrough: `~~strike~~`
- Links: `[text](url)` is parsed as `text`
- Inline HTML tags are skipped (opening, closing, self-closing, with attributes): `span`, `b`, `i`, `em`, `strong`, `mark`, `a`

**Block constructs** are skipped as comments:

- `>` blockquote lines
- Entire fenced code blocks
- Entire GFM tables
- `#` lines (comments)

Markup does not pair across lines. It is not interpreted inside double-quoted strings, backtick commands, heredocs, or `{...}` brace blocks. Skipped markup is zero-width in the token stream, preserving original line/column positions.

### 2.11 Numeric literals and operators

Integers, decimals, scientific notation (`1.5e2`, `1e-3`). Symbolic operators have no precedence in Prose expressions: evaluation is left-to-right; use parentheses to group. Equality is `is`, `is equal to`, or `==`; inequality is `is not equal to` or `!=`. `=` is rejected with a hint to use `set ... to ...` for assignment.

---

## 3. Data Types

### 3.1 Number

Integer/floating values; truthy if non-zero.

```prose
number named age exists.
set age to 30.
```

### 3.2 Text

String values, double quotes only; truthy if non-empty. Interpolation `${name}` where name starts lowercase.

```prose
text named name exists.
set name to "Alice".
```

### 3.3 Entity

Instances of a blueprint; created by any lowercase custom type. Properties use `x's field`, `field of x`, or `x.field`.

```prose
person named ada exists.
set ada's age to 36.
print ada.age.
```

### 3.4 List

Ordered collection; created explicitly or via `contains`.

```prose
list named staff exists.
staff contains alice, bob, and charlie.
```

### 3.5 Dictionary

Key-value map; keys stringified. Literal form kept:

```prose
set d to dictionary of type is "user" and name is "Ada".
```

A dictionary assigned to a name is registered on the entity graph. Value lookup uses `dict-get(dict, key)`.

### 3.6 Null

`nothing`; falsy.

### 3.7 Function

Functions are first-class values in the shared namespace. A bare function name in value position produces a function value (e.g. `map(scores, double)`). Functions can be native or taught verbs; hyphenated function names do not contain spaces as values (`map(xs, is-divisible-by)`).

A `given [slots]` block creates an anonymous closure, also a function value. It captures the lexical environment where it was created and follows the same slot and role rules as verb definitions (section 5.4). A closure whose body contains async forms returns a task when called, or is awaited via `await`.

### 3.8 ShellResult

Result of a statement command: fields `stdout`, `stderr`, `code`; stringifies to stdout; truthy iff exit code 0. A backtick expression yields Text stdout. Failed statement commands raise a runtime error rather than returning a failed result (section 5.8).

### 3.9 Task

A cancellable async task handle returned by `start`, by calling an async verb/closure without `await`, or by `emit-event` before it is awaited. Fields: `state` (`running`, `done`, `failed`, `cancelled`), `result`, `error`, `handled`. Truthy while running or done; stringifies as `<task STATE>`. Awaiting a task yields its result, rethrows its error, or raises `CancelledError`. `cancel(task)` cooperatively cancels the task and its child tasks (section 5.11).

### 3.10 Timer

A cancellable timer handle returned by `schedule`. Truthy while active; stringifies as `<timer active>` or `<timer cancelled>`. `cancel(timer)` stops future fires and returns 1 if it was active, 0 otherwise.

### 3.11 Subscription

A cancellable host-event subscription handle returned by `listen to`. Truthy while active; stringifies as `<subscription active>` or `<subscription cancelled>`. `cancel(subscription)` removes the listener and returns 1 if it was active, 0 otherwise.

---

## 4. Expressions

### 4.1 Core expression grammar

```text
expr        := unary (binary-op expr)*       # left-to-right in Prose
unary       := ("not" | "!" | "-" | "await" | "start") unary | postfix
postfix     := primary (index | "." FIELD)*
primary     := NUMBER | TEXT | "true" | "false"
             | STRING/INTERPOLATED/HEREDOC/BRACEBLOCK/COMMAND
             | VARIABLE
             | CALL
             | "(" expr ")"                  # grouping only
             | REFERENCE
             | DICTIONARY-LITERAL
             | "item" unary "of" primary
             | "given" [SLOTS] BLOCK          # closure literal
             | "schedule" ["every"] expr "second"|"seconds" BLOCK
             | "listen" "to" EVENT ["given" SLOTS] BLOCK
             | "on" "main" "thread" BLOCK      # main-thread block
CALL        := WORD "(" [ expr ("," expr)* ] ")"
index       := "[" expr "]" | "at" unary
```

- Parentheses are **only grouping and call argument delimiters**. Parenthesized statement side-notes (`(print ...)`) are not part of the language.
- Call arguments are comma-separated; boundaries are explicit. There are no natural noun-phrase wrapper expressions.
- Function calls use the canonical verb name before `(` including hyphenated names (`parse-json(text)`, `transfer-money(5, 1, 2)`). Spaced function-call spelling is not part of the language.
- Property access: `entity's field`, `field of atom-or-grouped-expr`, and `entity.field`.
- Indexing: `xs[index]`, `xs at index`, `item index of xs`.
- `not`/`!` are logical negation; `-` unary minus. `await` and `start` are prefix expression operators binding tighter than binary operators.
- `given`, `schedule`, `listen`, and `on main thread` are block-bearing expressions; the indented block is part of the expression (section 5.11).

### 4.2 Removed wrappers and replacements (normative)

The following old wrapper expressions are removed. Use explicit calls:

| Removed form                        | Replacement                              |
| ----------------------------------- | ---------------------------------------- |
| `the fetched content of the url X`  | `fetch(X)`                               |
| `the parsed json of X`              | `parse-json(X)`                          |
| `the environment variable X`        | `env(X)`                                 |
| `the list of files in X`            | `list-files(X)`                          |
| `the output of the shell command X` | backtick capture `` `X` `` or `shell(X)` |
| `the value for K inside D`          | `dict-get(D, K)`                         |
| `the sum of X`                      | `sum(X)`                                 |
| `every item in X transformed by V`  | `map(X, V)`                              |
| `X filtered-by condition`           | `filter(X, condition)`                   |
| `every item in X where condition`   | `filter(X, condition)`                   |

### 4.3 Builtin function calls

- `fetch(url)` — HTTP GET, returns response body Text; requires `http://` or `https://`; timeout 15 s; runs in a Node subprocess.
- `env(name)` — environment variable value or empty Text.
- `parse-json(text)` — parses JSON into Dictionary/List/scalars; invalid JSON raises RuntimeError.
- `list-files(dir)` — List of directory entries as Text.
- `dict-get(dict, key)` — value or empty Text when missing; works on dictionaries/entities.
- `shell(command)` — ShellResult (stringifies to stdout); backtick capture returns Text stdout.
- `sum(list)` — numeric sum.
- `map(list, fn)` — returns list with `fn` applied to each item; `fn` is a function value.
- `filter(list, condition)` — returns items where condition is truthy; condition is evaluated per item with `each` bound to the item.
- `cancel(handle)` — cancels a task, timer, or subscription; returns 1 if the handle was active, 0 otherwise. Cancellation is cooperative; awaiting a cancelled task lets its `finally` blocks run before raising `CancelledError`.
- `emit-event(event, payload)` — emits a host event and returns a Task resolving to the number of active handlers that ran. `payload` may be omitted (bound as `nothing`). Requires the main thread.
- `each` is the contextual current item variable in `filter`, `keep`, and `for every` bodies. `_` is no longer a special anaphor.

### 4.4 Expanded comparators and comparisons

Comparisons are built-in hyphenated verb functions plus user-defined `to is-...` verbs. A two-slot `is-...` verb definition becomes an infix comparator whose spaced phrase comes directly from the hyphenated name:

```prose
to is-a-multiple-of a number using a number
    return the number modulo the using number is equal to 0.

if 15 is a multiple of 5
    print "yes".
```

Built-in comparator verbs and their phrases:

| Verb name                     | Spaced phrase                 |
| ----------------------------- | ----------------------------- |
| `is-greater-than`             | `is greater than`             |
| `is-less-than`                | `is less than`                |
| `is-greater-than-or-equal-to` | `is greater than or equal to` |
| `is-less-than-or-equal-to`    | `is less than or equal to`    |
| `is-equal-to`                 | `is equal to`                 |
| `is-not-equal-to`             | `is not equal to`             |
| `is-divisible-by`             | `is divisible by`             |

Matching is longest declared phrase first. User definitions overwrite built-in signatures by canonical name. Plain equality with a literal right side is also accepted: `x is 5`, `name is "Ada"`, and symbols `==` / `!=`. Comparisons also accept symbolic forms `>`, `<`, `>=`, `<=`, `==`, `!=`. Logical operators are `and`, `or`, `not`. `=` is not assignment and raises a syntax hint. An unknown `is <word> ...` phrase is a parse error suggesting a `to is-...` definition.

### 4.5 Arithmetic and concatenation

`plus`, `minus`, `times`, `divided by`, `modulo`, and symbols `+ - * / %`; `followed by` concatenates text. Prose has no operator precedence; parenthesize to group.

### 4.6 References and anaphora

Reference resolution is isolated in a dedicated reference primitive; references are opaque atoms in expressions and never consume operators or calls:

- `it`, `there`, `here`, `those`, `others`
- `the [phrase]` — coreference phrase (e.g. `the active admin`, `the number`, `the third admin`, `the using number`, `the from account`)
- `the field of x`, `x's field` — property references
- `the number` resolves to a local `number` slot when in a verb body, otherwise to the last mentioned number.
- `each` is a contextual variable bound to the current item in `filter`, `keep`, and `for every` bodies; it is not an anaphor. `_` is no longer an anaphor.
- `it` is last scalar/loop/keep value; `those`/`others` are keep results; `there` is last path; `here` is current directory.
- Phrase matching: a content word matches a field value case-insensitively, or exactly matches entity type, registered alias, or variable name. Ties in generation raise `CoreferenceError`.

---

## 5. Statements

### 5.1 Assignment and mutation

```prose
set TARGET to EXPR.
increase TARGET by EXPR.
lower TARGET by EXPR.
```

`TARGET` is a variable (auto-created if absent), an entity property (`ada's age`, `ada.age`), or an indexed list item (`xs[0]`, `xs at 1`). `is` is equality only.

### 5.2 Declaration

```prose
[A|AN] TYPE [named] NAME exists.
```

Article optional; `named` optional. Builtin defaults: number 0, text "", list [], dictionary {}, custom types create entities.

### 5.3 Print and return

```prose
print EXPR.                 # print value
print.                      # print `it`
print A and B.              # multiple values joined by space
print A, B.                 # comma separator also allowed
return EXPR.                # return from verb
```

Multiple print values require `and` or `,`; adjacent expressions without a separator are a syntax error.

### 5.4 Verb definitions and role labels

```prose
to VERB [a TYPE] [ROLE a TYPE]...
    BODY
```

- First slot is positional and has no role label.
- Every later slot requires a distinct role word from `using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, `on`.
- A role name is part of the signature; slots are matched by declared role.
- Inside the body, parameters are accessible by type (`the number`, `the client`) and by role (`the using number`, `the from account`, `the to account`). A verb may only use a type/role in its signature.
- Forward references to verbs are supported by a parse-time signature pre-pass.

Command-style calls use the positional first expression, then declared role clauses in any order:

```prose
charge the current client using 50.
transfer 50 from checking to savings.
transfer 50 to savings from checking.
```

- Every declared role must be supplied exactly once for user-defined verbs.
- Unknown, missing, duplicate, or wrong roles are parse-time errors.
- Role words are reserved and cannot be variable names.
- Function-call syntax `verb(a1, a2, ...)` passes arguments positionally and is unambiguous in expressions/statements.

```prose
to transfer a number from a number to a number
    print the from number.
    print the to number.
```

### 5.5 Hyphenated verb phrase calls

- All declared hyphenated user verbs and built-in comparator verbs are collected in the parse-time phrase table.
- Longest matching phrase wins; overlapping names require the canonical hyphenated spelling to disambiguate.
- Two-slot `is-...` verbs are used infix: `left is phrase right` (`x is divisible by y`, `x is a multiple of y`).
- Other user-defined hyphenated verbs are used as prefix command calls: `transfer money 5 from 1 to 2.`
- Function calls keep canonical hyphenated names only: `transfer-money(5, 1, 2)`, `parse-json(text)`, `dict-get(d, "key")`, `list-files(".")`. Spaced function-call spelling is not supported.
- Function values still use the canonical hyphenated name (`map(xs, is-divisible-by)`).
- Unknown spaced phrases are not guessed; the parser requires a declaration.

### 5.6 Conditionals and loops

```prose
if COND
    ...
otherwise if COND
    ...
otherwise
    ...

while COND
    ...

for every NAME in LIST
    ...

for every TYPE from FROM to TO
    ...
```

`break`/`continue` work in loops. Same-line single-statement blocks are allowed (`if x > 5 print "yes" otherwise print "no"`).

### 5.7 Labels and jumps

```prose
label "name".
jump to the label "name".
```

`jump` targets top-level labels only.

### 5.8 Collections and queries

```prose
dictionary named d exists.
inside d, "key" maps to "value".
list named xs exists.
xs contains 1, 2, and 3.
find every TYPE in LIST whose FIELD is EXPR.
```

Query result stored in `query_result_TYPE`.

### 5.9 Verb/function calls, errors, and special statements

- Function-call syntax: `name(arg1, arg2)` as an expression or expression statement using the canonical verb name, including hyphenated names (`transfer-money(5, 1, 2)`, `parse-json(text)`). Spaced function calls are not supported.
- Command style for declared user verbs: `greet ada.`, `charge client using 50.`, and spaced hyphenated phrases (`transfer money 5 from 1 to 2.`).
- `then` / `|` threading threads the left value as the first argument: `split("a/b", "/") then uppercase().` or `"hello" | uppercase()`.
- `call TARGET the ALIAS PHRASE.` registers an alias and binds it as a variable.
- `keep SOURCE where CONDITION.` splits into `those`/`others`.
- `with TARGET then ...` sets `there` for a block.
- `include "file.prose".` executes another file in current scope.
- `try ... catch ...` handles Prose errors. Both indented and same-line forms are valid:
  - `try` body on the same line ends at `catch` or `and catch`.
  - `try execute the shell command \`no-such-command\` and catch the error into err print "Caught: ${err}".`
  - `try print missing catch the error into err print "Caught: ${err}".`
- `execute the text inside var.` dynamically lexes/parses/runs Prose.
- `using VERB parse { raw }` passes raw brace block to a verb.
- `whenever ENTITY changes ...`, `whenever VAR changes ...`, `after N seconds ...`, `every N seconds ...`.
- File verbs: `read the file P into V.`, `write E to the file P.`, `append E to the file P.`, `delete the file P.`, `make the directory P.`, `change directory to P.`, `copy the file A to B.`, `rename the file A to B.`, `touch the file P.`
- Shell verbs: `execute the shell command C.`, `run the shell command C.`, `run the shell command C and pipe to D.`, `` `cmd`. ``
- A shell statement (`execute`, `run`, or pipe form) that exits non-zero raises `RuntimeError` with the normalized stderr/stdout detail (or exit code). Successful commands print stdout/stderr as before. Backtick capture expressions return stdout Text without throwing.

### 5.10 Single namespace

Functions and variables share one namespace. A name cannot be both a variable and a function in the same scope (`"X" is already a function/variable`). Name lookup checks the current/outer variable then function values; bare function names in value position produce FunctionValue, so `map(scores, double)` works without `&`. Built-in comparator and collection names occupy that same namespace.

### 5.11 Concurrency, timers, events, and workers

Programs with no async forms run synchronously and `interpret(program)` returns `{ output, result }` immediately. A program is async if its AST contains any of: `await`, `start`, `given` expression, `schedule`, `listen`, `on main thread`, `wait`, `together`, or a `worker` definition. For async programs, `interpret(program)` returns a Promise of `{ output, result }`; the CLI, REPL, playground, and scripts await it. The runtime schedules tasks on the Node.js event loop and propagates task context through `AsyncLocalStorage`.

#### Closures

```prose
set double to given a number
    return the number times 2.
print double(21).
```

- `given [slots]` creates a closure value from an indented block. Slots follow verb/closure slot rules: first positional type, later distinct role labels with types.
- The closure captures the lexical environment where it is created; assignment inside the closure updates captured variables.
- Calling an async closure (or an async verb) returns a Task. Use `await` to wait for its result; without `await` the task runs concurrently.

#### Await and start

```prose
to work a number
    wait 0.02 seconds.
    return the number times 2.

set job to start work(21).
print await job.
```

- `await EXPR` waits for a Task or Promise and yields its value. Plain values pass through unchanged. Cancellation or failure of the awaited task raises `CancelledError` or the original Prose error.
- `start EXPR` evaluates the expression as a new task under the current task context and returns its Task handle immediately. Child tasks are cancelled when their parent task is cancelled.
- Calling `await` on a cancelled task waits for the task to settle so its `finally` blocks run, then raises `CancelledError`.

#### Structured tasks with together

```prose
together
    set a to start work(1).
    set b to start work(2).
```

- `together` creates a structured task scope. Tasks started (directly or through async calls) in the block are tracked by the scope.
- On leaving the block, `together` waits for all pending tracked tasks. If the block throws or an unawaited tracked task fails, remaining pending tasks are cancelled and drained (running their `finally` cleanup) before the first error is raised.
- Failures explicitly awaited and handled inside the block are considered handled and are not re-raised at scope exit.
- Control signals (`return`, `jump`, `break`, `continue`) cancel and drain pending tasks before propagating.

#### Time

```prose
wait 0.25 seconds.

set timer to schedule 0.1 seconds
    print "tick".
set ticker to schedule every 0.05 seconds
    increase count by 1.
cancel(ticker).
```

- `wait N second[s].` suspends the current task cooperatively until the delay elapses; cancellation rejects promptly. Seconds is a numeric expression evaluated at runtime.
- `schedule [every] N second[s]` returns a Timer handle. The block runs after N seconds once, or repeatedly after each callback completes when `every` is present.
- `return` inside a scheduled block ends that callback. Callback errors are logged and do not propagate to the scheduling task. `cancel(timer)` stops future fires; an already running callback may finish.
- `cancel(handle)` returns 1 when the handle was active and 0 when inactive, missing, or of an unknown handle type.

#### Host events

```prose
set sub to listen to button's click given an event
    print "clicked " + the event.
print await emit-event("button click", "go").
cancel(sub).
```

- `listen to EVENT [given slots]` registers a handler block and returns a Subscription handle. `EVENT` may be a quoted string or a possessive/word phrase such as `button's click`. Event names are normalized by trimming, lowercasing, and collapsing whitespace, so `"Button Click"` matches `button's click`.
- `emit-event(event, payload)` returns a Task resolving to the count of active handlers that ran, after all handlers settle. Handlers run sequentially in subscription order. A handler error fails the emit task with that error.
- Handler slots follow verb slot rules. With one slot, the payload is passed as that argument. With multiple slots and a List payload, list items fill slots in order; missing items become `nothing`. Handler `return` ends the handler without failing the emit.
- `cancel(subscription)` deactivates the listener; future emits skip it. Cancelling an inactive handle returns 0.

#### Try, catch, and finally

```prose
try
    wait 0.1 seconds.
    print "done".
catch the error into err
    print "failed: ${err}".
finally
    print "cleanup".
```

- `try` requires either `catch`, `finally`, or both; `catch` is optional when `finally` is present.
- `finally` always runs after the try block completes normally, after `catch` completes or fails, and before `return`/`jump`/`break`/`continue` control signals propagate. An error thrown by `finally` replaces the pending error or signal.
- `catch` does not catch control signals (`return`, `jump`, `break`, `continue`); those propagate through `finally` normally.

#### Workers and main-thread affinity

```prose
worker compute a number
    return the number times 2.

set job to start compute(21).
print await job.
```

- `worker VERB [slots]` defines a verb whose calls execute on a real `worker_threads` thread. Calling it returns a Task.
- Arguments are copied into the worker and the return value is copied back. Supported serialized values: number, text, list, dictionary, and `nothing`. Entities, functions, tasks, timers, and subscriptions raise `RuntimeError` when passed or returned.
- A worker starts with a fresh Prose environment containing builtins, sharing the parent's current working directory at call time. It cannot read or mutate enclosing variables or main-thread discourse state.
- Worker errors propagate to the awaiting task; errors raised inside the worker (including `ThreadAffinityError`) keep their kind where representable, otherwise as `RuntimeError` with `Worker "VERB" failed: ...`.
- Cancelling a worker task terminates the worker thread and rejects the task with `CancelledError`.

```prose
worker show a text
    return await on main thread
        print "from worker: " + the text.
        return 1.

print await show("hi").
```

- `on main thread` is a block expression. On the main runtime it executes inline and yields the block result; a `return` inside the block yields the block value. From a worker, it copies serializable worker-local variables, sends the block AST to the main thread, executes it against the main root environment, and returns the result to the worker. Main variables are visible through the root environment; worker local copies shadow same-named main variables inside the block and mutations to copies do not affect the worker. If no main-thread bridge exists, `ThreadAffinityError` is raised.
- Main-thread-only operations are `print`, `listen to`, and `emit-event`. Using them inside a worker raises `ThreadAffinityError` with a hint to use `on main thread`. Inside `on main thread` they are allowed because the block runs on the main runtime.
- Because `on main thread` executes on the main environment, it can read and update main variables and emit/register main host events.

---

## 6. Runtime Semantics

- **Values**: numbers, text, entities, lists, dictionaries, null, function, shell result, task, timer, subscription.
- **Stringification**: all values render as text; interpolation and `+`/`followed by` use string forms.
- **Scoping**: lexical scope chain; verb executions create child scopes; assignment updates captured variables; variables/functions cannot collide in a scope.
- **Truthiness**: number non-zero; text non-empty; list/dict non-empty; entity/function always true; shell result exit code 0; task running/done; timer/subscription active; null/cancelled handles false.
- **List mapping**: a verb whose first input is scalar maps element-wise when its first argument is a List. User verbs map when the first slot is neither `list` nor `dictionary`; native verbs opt in explicitly with `mapsOverList` metadata.
- **Concurrency**: async forms run tasks on the Node event loop with task context propagated via `AsyncLocalStorage`. Cancellation is cooperative: cancelling a task aborts its pending waits and child tasks, allows `finally` cleanup to settle, then raises `CancelledError`. `together` provides structured waiting/cancellation for child tasks. Host events are in-process and main-thread-only.
- **Reactive**: `whenever` fires synchronously on actual value changes in entity properties, dictionaries, or variables; recursion limited to 100.
- **Limits**: while loop 10,000 iterations; `every` 100; watcher nesting 100; execution steps 1,000,000 per run; shell timeout 30 s; fetch timeout 15 s; division by zero RuntimeError.

---

## 7. Architecture

### 7.1 Pipeline

```text
.prose source (raw retained)
  -> Lexer (skips decorative markdown/HTML; block comments)
  -> Tokens
  -> Parser (signature/phrase pre-pass + AST, including concurrency forms)
  -> Interpreter (sync evaluator)
     or AsyncEvaluator + AsyncRuntime (event-loop tasks, timers, events)
     or WorkerRuntime (worker_threads copy in/out)
  -> Output
```

### 7.2 Component Diagram

```text
┌──────────────────────────────────────────────┐
│                  src/index.js                 │
│              (Entry point / CLI)              │
└──────┬──────────────────────────┬────────────┘
       │                          │
       ▼                          ▼
┌──────────────┐          ┌──────────────┐
│ shell/       │          │ (file mode)  │
│  Shell.js    │          │              │
│  Terminal.js │          │              │
│  (REPL)      │          │              │
└──────┬───────┘          └──────┬───────┘
       │                         │
       └──────────┬──────────────┘
                  ▼
┌──────────────────────────────────────────────┐
│       lexer/Lexer.js + lexer/Markdown.js      │
│  Source text -> skip GFM/HTML -> Token stream │
└──────────────────┬───────────────────────────┘
                   ▼
┌──────────────────────────────────────────────┐
│  parser/Parser.js (signature + phrase pre-pass)│
│       Token stream -> AST (Program)           │
└──────────────────┬───────────────────────────┘
                   ▼
┌──────────────────────────────────────────────┐
│          interpreter/Interpreter.js           │
│        AST -> Execution -> Output             │
└──────────────────┬───────────────────────────┘
                   │
          ┌────────┴────────┐
          ▼                 ▼
┌──────────────┐   ┌──────────────┐
│ core/        │   │ core/        │
│  Value.js    │   │  Environment │
│  (data types)│   │  (scopes)    │
└──────────────┘   └──────────────┘
         │
         ▼
┌──────────────────────────────────────────────┐
│ interpreter/AsyncRuntime.js + AsyncEvaluator  │
│ TaskContext, cancellation, timers, events     │
│ AsyncLocalStorage task propagation            │
└──────────────┬───────────────────────────────┘
               ▼
┌──────────────────────────────────────────────┐
│ interpreter/WorkerRuntime.js + WorkerEntry.js │
│ worker_threads, AST/value codec, main bridge  │
└──────────────────────────────────────────────┘
```

### 7.3 Key Design Decisions

1. Core interpreter is zero-dependency (Node builtins only); REPL UI deps are shell-only.
2. Recursive-descent parser with statement pattern matching and error recovery (REPL only).
3. Python-style indentation via lexer INDENT/DEDENT.
4. One language surface; hyphenated verb names expand to spaced phrases through the parse-time signature table.
5. Parser pre-pass collects verb signatures (name, slots, roles) for forward calls and role validation, then builds the hyphenated phrase table.
6. Calls and grouping are explicit; no natural noun-phrase wrappers.
7. Functions and variables share one namespace; function values are first-class.
8. Markdown is parser-level decoration only; raw source is never rewritten.
9. Runtime state (cwd, step budget, discourse, async runtime, event listeners) lives on root Environment/discourse, not process globals.
10. Failed shell command statements throw Prose errors so `try`/`catch` handles them uniformly with other runtime errors.
11. Sync programs stay synchronous; async forms opt into the event-loop evaluator. Async evaluator delegates sync subtrees to the sync evaluator rather than duplicating every operator.
12. Workers always run real `worker_threads` with copied values; main-thread-only operations are guarded by `ThreadAffinityError` and bridged explicitly with `on main thread`.

---

## 8. Error Handling

| Error Type            | Description                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `SyntaxError`         | Invalid syntax, unknown/missing role, capitalized keyword, reserved role as variable, unknown comparator phrase      |
| `RuntimeError`        | Execution error (division by zero, failed fetch, failed shell command, limits)                                       |
| `NameError`           | Undefined variable/verb, property/dictionary missing, namespace collision                                            |
| `TypeError`           | Slot type mismatch or invalid operation target                                                                       |
| `CoreferenceError`    | Missing or ambiguous reference phrase                                                                                |
| `CancelledError`      | A task/timer/subscription was cancelled; cooperative cancellation finished cleanup                                   |
| `ThreadAffinityError` | Main-thread-only operation (`print`, `listen to`, `emit-event`) used in a worker, or `on main thread` without bridge |

Errors carry line/column. In file mode a parse error aborts. In REPL recover mode the parser skips to the next period/newline and continues. Committed errors (capitalized keywords, reserved role names, signature/role validation, unknown comparator phrases) always abort the current parse. Task failures propagate when awaited; `together` cancels and drains sibling tasks before raising the first unhandled failure.

---

## 9. Limitations

1. **No user-defined type/blueprint bodies**: custom types are nominal; fields are ad hoc.
2. **No first-class boolean type**: comparisons yield Number 1/0.
3. **Goto**: labels/jumps are top-level only.
4. **Parse-time variables**: the pre-pass collects verb signatures and phrase table; variable existence is resolved in lexical runtime scopes (unknown names raise runtime `NameError` unless used as reference phrases).
5. **Concurrency is cooperative and single-process**: async forms are scheduled on the Node.js event loop. A task only observes cancellation at `wait`/await/worker/timer suspension points; CPU-bound synchronous loops block the loop and cannot be interrupted.
6. **Worker value boundary**: values crossing worker threads are limited to number, text, list, dictionary, and `nothing`; entities/functions/handles are rejected and non-serializable worker locals are omitted from `on main thread` copies. Copies are snapshots, so mutations inside `on main thread` do not update worker locals.
7. **Async forms in dynamic code**: `execute the text inside ...` and `include` run through the synchronous block executor, so async forms inside dynamically loaded code are not supported.
8. **HTTP fetch via subprocess**: requires `node` on PATH; 15 s timeout.
9. **`every`**: caps at 100 iterations.
10. **Markdown scope**: decorative, single-line wrappers around words/phrases; blockquotes/fences/tables are comments; literal inside strings/commands/heredocs/braces.
11. **Legacy syntax removed**: `is` assignment, `=` assignment, `result is`, natural wrappers, parenthesized statement side-notes, `&fn` sigils, and the former compound lowering surface (`age-greater-than`, etc.) are not accepted.
12. **Verb phrase scope**: only declared user hyphenated verbs expand in command style, and two-slot `is-...` verbs expand infix. Function calls use canonical names. Variables/properties/types remain single identifiers. `each` is the contextual list/loop item variable; `_` is no longer an anaphor.

---

## 10. Example Program

```prose
number named count exists.
set count to 0.

to double a number
    return the number * 2.

to is-a-multiple-of a number using a number
    return the number modulo the using number is equal to 0.

list named scores exists.
scores contains 1, 2, and 3.
print map(scores, double).
print filter(scores, each > 1).
if 9 is a multiple of 3
    print "multiple".

to charge a client using a number
    print the client's name.
    print the using number.

person named ada exists.
set ada's name to "Ada".
charge ada using 50.

set later to given a text
    wait 0.05 seconds.
    return "Hello, " + the text.
print await later("Ada").

worker compute a number
    return the number times 2.
print await compute(21).

try
    print await compute(21).
finally
    print "done".
```

See `examples/` for more.

---

## 11. Internal Mechanisms

### 11.1 Verb signature and phrase pre-pass

`collectVerbSignatures(tokens)` scans tokens for statement-start `to` headers, collecting slot types and role labels. `collectVerbPhrases(signatures)` merges user-defined hyphenated verb names with `BUILTIN_COMPARATOR_SIGNATURES` (the seven `is-...` comparator verbs), splits each canonical name on `-` into phrase words, and sorts longest phrases first. `Parser` keeps `commandPhrases` (spaced command calls from user definitions) and `infixPhrases` (`is-...` verbs with arity 2). `matchVerbPhrase` performs greedy token matching without consuming tokens until the caller commits. Function-call expressions use only `WORD "(" ... ")"` and never match spaced phrases.

### 11.2 Single namespace runtime

Variables and function definitions are checked for collisions in each Environment scope. Bare function names evaluate to `FunctionValue(name, def)`; `map` applies function values through `applyVerb`. Native builtins are registered once on the root environment, including the comparator verbs (`is-greater-than`, ..., `is-divisible-by`). A user `to is-divisible-by ...` definition replaces the built-in comparator of the same canonical name in the environment.

### 11.3 Role binding

At verb execution, each slot binds in the child scope under its type name (first occurrence), role name, and `role type` composition (`using number`, `from account`). `the role type` references resolve through the dedicated phrase parser; `the type` resolves the unique/first slot of that type.

### 11.4 Markdown ignoring

`lexer/Markdown.js` computes inline markup ranges per line and block detection helpers. `Lexer` skips ranges without emitting tokens, preserving columns; `_skipMarkdownBlockLine` skips blockquote/fence/table/comment lines before indentation processing. Strings, commands, heredocs, and braces are handled by their own readers and remain literal.

### 11.5 Expression grouping, calls, and comparisons

`_parsePrimary` recognizes literals, variables, canonical calls, grouping `(expr)`, indexing/property access, dictionary literal, and reference primitives. Function calls parse `name(args)` using the canonical single-word (possibly hyphenated) name. `filter` is parsed specially so its condition is evaluated per item with `each` bound to the item; other calls evaluate arguments normally and look up a verb/function value. In `_parseBinaryOp`, `is` handles either literal equality (number/text/command/grouping) or longest `infixPhrases` match, building `InfixVerbExpr`; evaluation calls the canonical verb with `[left, right]`. `then`/`|` threading prepends the left value as the first argument.

### 11.6 Try/catch and shell failure signals

`TryStmt` catches execution errors from its try block, binds the formatted error text to the optional error variable, and executes the catch block in a child scope. `parseTry` accepts both indented blocks and same-line statements; `_isCatchBoundary()` in the token stream treats `catch` and `and catch` as statement/expression terminators so a same-line try body ends cleanly. `execShellStmt` and `execPipeShell` raise `RuntimeError` when a command result has a non-zero exit code; the message uses normalized stderr/stdout or the exit code. Backtick capture expressions remain non-throwing.

### 11.7 Control signals

`ReturnSignal` handles `return`; `GotoSignal` handles top-level jumps; `BreakSignal`/`ContinueSignal` handle loops. `try`/`catch` catches Prose errors and binds the formatted message to the optional error variable.

### 11.8 Parser recover mode

In file mode a parse error aborts. In REPL recover mode the parser skips to the next period/newline and continues. Committed errors (capitalized keywords, reserved role names, signature/role validation, unknown comparator phrases) always abort the current parse.

### 11.9 Concurrency runtime

- `AsyncRuntime.js` detects async AST nodes with a WeakMap-cached traversal (`containsAsync`), owns `TaskContext` state propagated via `AsyncLocalStorage`, and implements task creation (`createTask`), scoped handles (`createScope`), cooperative cancellation (`TaskContext.cancel` + `AbortController`), timers (`createTimer`), event subscription/emission helpers, closure construction, and `assertMainThread`. Runtime state (events, main context, worker flag) lives on the root Environment's `runtime` object.
- `AsyncEvaluator.js` provides `evalAsync`, `execAsync`, `execBlockAsync`, async verb application, async calls, and event emission. Nodes without async descendants delegate to the synchronous `Interpreter.evaluate`/`execute`; nodes with async descendants execute on the async path. `StartExpr` creates a task wrapping the expression promise; `AwaitExpr` awaits Task/Promise values with cancellation racing; `TogetherStmt` tracks child tasks in its scope, drains them, and cancels siblings on failure; `TryStmt` handles `finally` for normal completion, errors, and control signals.
- `Builtins.js` registers `cancel` and `emit-event`. Synchronous `State.js` also routes `finally` and shares the same `ThreadAffinityError` print guard. `throwIfCancelled`/`delay`/`awaitValue` check cancellation at suspension points.
- `WorkerRuntime.js` spawns `Worker` threads with `WorkerEntry.js`, serializes AST values through `WorkerCodec.js`, tracks main-thread request tasks, cancels/terminates workers on abort, and maps worker errors back to `RuntimeError`/`ThreadAffinityError`. `WorkerEntry.js` builds a fresh Interpreter/runtime with `isWorker = true`, resolves worker values, and exposes a `runtime.onMainThread` bridge that serializes the block AST plus copies of serializable worker-local variables, posts them to the main thread, and awaits responses.
- Main-thread request handlers instantiate an Interpreter over the main root environment (builtins already registered on root), optionally with a child scope holding copied worker variables, and share the main output buffer; `on main thread` blocks catch `ReturnSignal` as the block result on both sides.

---

## 12. Project Structure

```text
prose/
├── src/
│   ├── index.js              CLI entry point (REPL or file)
│   ├── core/
│   │   ├── Value.js          Values: number, text, entity, list, dictionary, null, function, shell result, task, timer, subscription
│   │   ├── Environment.js    Lexical scopes, single namespace collision checks
│   │   ├── Errors.js         SyntaxError, RuntimeError, NameError, TypeError, CoreferenceError, CancelledError, ThreadAffinityError
│   │   ├── Discourse.js      Anaphora and entity-graph state
│   │   ├── Vocabulary.js     Shared grammar words, built-in comparator manifest, role fillers, types
│   │   └── Logger.js         Structured console logger
│   ├── lexer/
│   │   ├── Token.js          Token types and helpers
│   │   ├── Markdown.js       Decorative GFM/HTML block and inline detection
│   │   └── Lexer.js          Indentation-aware tokenizer that skips markdown
│   ├── parser/
│   │   ├── AST.js            AST node classes
│   │   ├── Tokens.js         Token stream primitives
│   │   ├── StatementLoop.js  Parse loop and block consumption
│   │   ├── ExpressionCore.js Binary chain, calls, grouping, primary expressions
│   │   ├── Expressions.js    Unary/postfix parsing
│   │   ├── Phrases.js        Reference phrase parsing
│   │   ├── VerbDefinitions.js Verb headers, positional/role slots
│   │   ├── VerbCalls.js      Signature pre-pass, phrase table, command/role calls
│   │   ├── Inline.js         Parenthesized grouping / expression statement helpers
│   │   ├── Conditionals.js   if/otherwise/while headers
│   │   ├── Control.js        loops, watchers, timed headers
│   │   ├── FileForms.js      file/directory statements
│   │   ├── ShellForms.js     shell command statements
│   │   ├── MiscForms.js      alias, keep, with, using, include, try/finally, execute
│   │   ├── CollectionForms.js dictionary/list/query statements
│   │   ├── StateForms.js     declarations, assignment (set), mutation
│   │   ├── Output.js         print and return
│   │   ├── ConcurrencyForms.js closures, wait, together, schedule, listen, on main thread, worker headers
│   │   ├── SimpleStatements.js numbered items, break/continue, end, label, jump, bare command
│   │   └── Parser.js         Parser entry class (signature/phrase pre-pass)
│   ├── interpreter/
│   │   ├── Interpreter.js    Tree-walking evaluator
│   │   ├── State.js          declarations, set mutation, queries, print, try/catch/finally
│   │   ├── Verbs.js          verb lookup/application, role binding, function/infix calls
│   │   ├── Builtins.js       native verbs including fetch/env/parse-json/list-files/dict-get/sum/map, comparators, cancel, emit-event
│   │   ├── AsyncRuntime.js   task contexts, cancellation, timers, events, closures, thread-affinity guard
│   │   ├── AsyncEvaluator.js async expression/statement evaluator and structured together scopes
│   │   ├── WorkerRuntime.js  worker_threads launcher, main-thread request bridge, cancellation
│   │   ├── WorkerEntry.js    worker thread entry and main bridge
│   │   ├── WorkerCodec.js    AST and value serialization for worker messages
│   │   ├── Collections.js    filter/keep evaluation
│   │   ├── Expressions.js    JSON/env/fetch helpers
│   │   ├── Access.js         property/index/dictionary access
│   │   ├── Names.js          variable/function value/reference resolution
│   │   ├── Literals.js       literals and interpolation
│   │   ├── Operators.js      binary/logical/unary semantics
│   │   ├── Calls.js          call expression evaluation
│   │   ├── Control.js        conditionals/loops
│   │   ├── Program.js        labels, jumps, dynamic execution, DSL blocks, includes
│   │   ├── FileOps.js        file/directory operations
│   │   ├── ShellOps.js       OS shell commands and failure errors
│   │   ├── Reactive.js       watchers and timed blocks
│   │   ├── DiscourseOps.js   keep/alias/with
│   │   └── Signals.js        goto/return/break/continue signals
│   ├── shell/
│   │   ├── Terminal.js       REPL UI/completion (lowercase keywords)
│   │   └── Shell.js          REPL and file runner
│   └── version.js
├── examples/                 Example .prose programs
├── test/                     Tests (basic, language, markdown, redesign, verb phrases, regressions, async)
├── package.json
├── README.md
├── SPEC.md
├── TUTORIAL.md
└── TODO.md
```

---

## 13. Build and Run

```bash
npm install
node src/index.js
node src/index.js examples/hello.prose
npm test
npm run lint
npm run format
npm run fuzz
```

Standalone executable:

```bash
npm run build        # Bun compile -> dist/prose.exe
./dist/prose.exe examples/hello.prose
```

The REPL runs one statement per line, periods optional. Decorative markdown in REPL input is ignored by the parser while the typed source remains visible as entered.
