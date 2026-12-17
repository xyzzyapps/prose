# Prose Language Specification (SPEC.md)

This document is the normative description of Prose for advanced users, implementers, and agents implementing, generating, or reviewing Prose. It covers the complete grammar, runtime semantics, architecture diagrams, error handling, host interop, and internal mechanisms. Prose has two reference runtimes that implement the same language: JavaScript/Node.js in `js/` and Python in `python/`. The shared Gherkin BDD suite in `features/` is the cross-runtime conformance suite.

## 1. Overview

Prose is a declarative, sentence-oriented programming language. Statements are sentences or commands. Blocks are indentation-based. There is one language surface: lowercase English sentences with explicit calls and grouping.

The JavaScript runtime (`js/`) runs on Node.js 20+ using ESM modules. The Python runtime (`python/`) targets Python 3.10+ using only the standard library. Both expose CLI/REPL entry points and explicit host bridges (`js/src/host.js`, `python/prose/host.py`) for registering host functions/values and calling Prose verbs from host code. Sync programs stay synchronous in both runtimes; programs containing async forms opt into each host's event loop (`Promise`/Node event loop in JS, coroutine/`asyncio` in Python).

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

Functions are first-class values in the shared namespace. A bare function name in value position produces a function value (e.g. `map(scores, double)`); if the name is overloaded, the value carries its overload set and dispatches on each call's argument types. Functions can be native or taught verbs; hyphenated function names do not contain spaces as values (`map(xs, is-divisible-by)`).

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
- Role labels are part of the command-call shape and body binding; slots are matched by declared role. Overload identity uses ordered slot types and arity (section 5.4).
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

#### Multiple dispatch

A verb name may have multiple `to` definitions (overloads). Overload identity is the slot count and ordered list of slot types; role labels remain part of command-call syntax and body binding. Redefining the same slot-type signature replaces that overload, while definitions with different types or arities are stored together.

```prose
to describe a number
    return "num ${number}".

to describe a text
    return "txt ${text}".

print describe(3).         # num 3
print describe("hi").       # txt hi
```

- Calls dispatch at runtime on evaluated argument types and arity. Command-style calls first select overloads compatible with the supplied role shape, then dispatch on argument types.
- Type matching uses the same rules as single-overload slot checks: builtins (`number`, `text`, `list`, `dictionary`), entity blueprints, dictionary `type` values, and discourse aliases.
- A unique matching overload runs. When multiple overloads match, the most specific match wins; if no unique most-specific match exists, the call fails with an ambiguous-overload `TypeError`. No match fails with a `TypeError` listing expected signatures.
- A single overload keeps the existing direct error messages and slot behavior.
- If no overload accepts a list as its first argument and the first argument is a list, the verb maps over the list item by item, dispatching each item independently. An explicit overload whose first slot is `list` is called directly.
- First-class function values carry the overload set, so `map`, `then`/`|`, host callbacks, and async calls also dispatch by argument type.
- Native/host definitions replace existing overloads for a name; the first user definition replaces a built-in or host definition of the same name (for example, a user `to is-divisible-by ...` replaces the built-in comparator).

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

- `worker VERB [slots]` defines a verb whose calls execute on a separate thread. Calling it returns a Task. The JavaScript runtime uses `worker_threads`; the Python runtime uses an isolated Python thread with its own interpreter, environment, and asyncio event loop.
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
- **Concurrency**: async forms run tasks on the host event loop. JavaScript propagates task context via `AsyncLocalStorage` and uses `AbortController`; Python uses `asyncio` tasks and `contextvars.ContextVar` with cooperative cancellation events. Both runtimes preserve the same semantics: cancelling a task aborts pending waits and child tasks, allows `finally` cleanup to settle, then raises `CancelledError`. `together` provides structured waiting/cancellation for child tasks. Host events are in-process and main-thread-only.
- **Host interop**: each runtime exposes a symmetric host bridge. Registered host functions become native Prose verbs; host primitives/lists/dictionaries are converted to Prose values and back; host code can call Prose verbs (sync or async), read/write variables, and receive Prose closures as callable values. JS async host functions return Promises; Python async host functions return awaitables/coroutines.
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
  -> JS runtime: Interpreter (sync)
     or AsyncEvaluator + AsyncRuntime (Node event loop, AsyncLocalStorage)
     or WorkerRuntime (worker_threads copy in/out)
  -> Python runtime: Interpreter (sync)
     or async_evaluator + async_runtime (asyncio, contextvars)
     or worker (isolated thread + main-thread bridge)
  -> Output
```

### 7.2 Component Diagram

The two runtimes mirror the same pipeline from lexer -> AST parser -> interpreter with shared language semantics. The JS component diagram below is representative; the Python package implements the same stages in `python/prose/` (`lexer.py`, `parser.py`, `ast_nodes.py`, `interpreter.py`, `async_runtime.py`, `async_evaluator.py`, `worker.py`, `builtins.py`, `host.py`, `shell.py`, `cli.py`).

```text
┌──────────────────────────────────────────────┐
│              src/index.js (JS CLI)            │
│              or prose/cli.py (Python CLI)     │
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

1. Two zero-dependency runtime cores (Node builtins in JS; Python standard library in Python); REPL UI deps are JS-shell-only.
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
12. Workers isolate environments with copied values; JS uses `worker_threads`, Python uses isolated threads. Main-thread-only operations are guarded by `ThreadAffinityError` and bridged explicitly with `on main thread`.
13. Host interop is explicit and symmetric in both runtimes; no arbitrary global evaluation is implied by default.
14. Cross-runtime conformance lives in shared Gherkin BDD files under `features/`, executed by both runtime test runners, while host-specific tests stay in each runtime's suite.

---

## 8. Error Handling

| Error Type            | Description                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `SyntaxError`         | Invalid syntax, unknown/missing role, capitalized keyword, reserved role as variable, unknown comparator phrase      |
| `RuntimeError`        | Execution error (division by zero, failed fetch, failed shell command, limits)                                       |
| `NameError`           | Undefined variable/verb, property/dictionary missing, namespace collision                                            |
| `TypeError`           | Slot type mismatch, no matching/ambiguous overload, or invalid operation target                                      |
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
5. **Concurrency is cooperative and single-process**: async forms are scheduled on the host event loop (Node.js in JS; `asyncio` in Python). A task only observes cancellation at `wait`/await/worker/timer suspension points; CPU-bound synchronous loops block the loop and cannot be interrupted.
6. **Worker value boundary**: values crossing workers are limited to number, text, list, dictionary, and `nothing`; entities/functions/handles are rejected and non-serializable worker locals are omitted from `on main thread` copies. Copies are snapshots, so mutations inside `on main thread` do not update worker locals. JS workers use `worker_threads`; Python workers use isolated threads subject to the GIL.
7. **Async forms in dynamic code**: `execute the text inside ...` and `include` run through the synchronous block executor, so async forms inside dynamically loaded code are not supported.
8. **HTTP fetch**: JS uses a Node subprocess with a 15 s timeout; Python uses `urllib.request` with a 15 s timeout.
9. **`every`**: caps at 100 iterations.
10. **Markdown scope**: decorative, single-line wrappers around words/phrases; blockquotes/fences/tables are comments; literal inside strings/commands/heredocs/braces.
11. **Legacy syntax removed**: `is` assignment, `=` assignment, `result is`, natural wrappers, parenthesized statement side-notes, `&fn` sigils, and the former compound lowering surface (`age-greater-than`, etc.) are not accepted.
12. **Verb phrase scope**: only declared user hyphenated verbs expand in command style, and two-slot `is-...` verbs expand infix. Function calls use canonical names. Variables/properties/types remain single identifiers. `each` is the contextual list/loop item variable; `_` is no longer an anaphor.
13. **Host interop is explicit**: only functions and values registered through `js/src/host.js` or `python/prose/host.py` are visible to Prose; both runtimes support sync and async host callables and Prose-callable callbacks.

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

See `js/examples/` and `python/examples/` for more.

---

## 11. Internal Mechanisms

### 11.1 Verb signature and phrase pre-pass

`collectVerbSignatures(tokens)` scans tokens for statement-start `to` headers, collecting slot types and role labels. Each verb name maps to an ordered list of overload signatures; definitions with the same ordered slot types replace the earlier signature entry. `collectVerbPhrases(signatures)` merges user-defined hyphenated verb names with `BUILTIN_COMPARATOR_SIGNATURES` (the seven `is-...` comparator verbs), splits each canonical name on `-` into phrase words, tracks the declared arities, and sorts longest phrases first. `Parser` keeps `commandPhrases` (spaced command calls from user definitions) and `infixPhrases` (`is-...` verbs with a two-slot overload). `parseVerbCall` parses the positional argument and role clauses, structurally matches overload signatures by arity and role set, rejects unknown/missing/duplicate roles and conflicting role orders, reorders arguments by the matched slot order, then emits a normal call whose runtime dispatch checks types. `matchVerbPhrase` performs greedy token matching without consuming tokens until the caller commits. Function-call expressions use only `WORD "(" ... ")"` and never match spaced phrases.

### 11.2 Single namespace runtime

Variables and function definitions are checked for collisions in each Environment scope. `Environment.verbs` maps each canonical verb name to an ordered overload array; `lookupVerbDefs(name)` returns the nearest scope's overloads (shadowing parent overloads), and `lookupVerb(name)` returns a representative definition for compatibility. `defineVerb` replaces native/host entries with a native definition, replaces any builtin/host entry with the first user definition, and otherwise replaces an existing user overload with the same ordered slot-type signature or appends a new overload.

Bare function names evaluate to `FunctionValue(name, def, defs)`: closures and single-overload verbs keep `def`, while overloaded verbs carry the overload array. `invokeVerb`, `invokeVerbDefs`, `invokeFunctionValue`, `invokeVerbDefsAsync`, and their Python `invoke_*` counterparts select an overload from evaluated argument types and arity, using per-slot match strength (exact builtin/blueprint, dictionary type marker, exact alias, alias suffix) to pick a dominating specific match or report ambiguity. Unmatched overloaded calls raise `TypeError` with expected signatures; single-definition calls pass through the existing `applyVerb`/`apply_verb` path. When no overload accepts a list first argument, overloaded calls map over a list and dispatch each item independently. `map`, `then`/`|`, infix comparators, workers, async calls, and host `callVerb`/`call_verb` all route through these helpers. Native builtins are registered once on the root environment, including the comparator verbs (`is-greater-than`, ..., `is-divisible-by`). A user `to is-divisible-by ...` definition replaces the built-in comparator of the same canonical name in the environment.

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

### 11.10 Python runtime

- `python/prose/` is a pure-standard-library implementation of the same language. `lexer.py` + `markdown.py` mirror the JS tokenizer and decorative markdown rules; `ast_nodes.py` + `parser.py` implement the same grammar, signature/phrase pre-pass, backtracking, and recover mode; `interpreter.py` implements the synchronous evaluator; `builtins.py` registers the same native verbs.
- `Interpreter.interpret(program)` returns a `Result` for synchronous programs and a coroutine for programs containing async forms; `interpret_async(program)` always returns an awaitable. The host API exposes `Runtime.run_sync(source)` and async `Runtime.run_async(source)` so embedding code has a canonical async path.
- `async_runtime.py` uses `asyncio` tasks, `contextvars.ContextVar` task contexts, cooperative `asyncio.Event` cancellation, and host-loop timers. `async_evaluator.py` mirrors the JS async evaluator (`await`, `start`, `together`, `wait`, `schedule`, `listen`, `on main thread`, `finally`) and delegates sync subtrees to the sync evaluator.
- `worker.py` runs worker definitions on isolated Python threads, each with its own interpreter, environment, and asyncio event loop. `copy_worker_value` deep-copies only number/text/list/dictionary/`nothing`; `on main thread` posts a coroutine request to the main event loop with a snapshot of serializable worker locals via `asyncio.run_coroutine_threadsafe`; main-thread-only guards use the same `ThreadAffinityError`.
- `shell.py` provides `Shell.run_file`/`execute_code` (source preservation on errors) and `cli.py` provides `python -m prose` (file execution, debug, basic REPL). Python workers are threads subject to the GIL; CPU parallelism is not guaranteed, but isolation and concurrency semantics match the JS model.

### 11.11 Host bridges

- **JavaScript (`js/src/host.js`)**: `toProseValue`/`fromProseValue` convert primitives, booleans, arrays, plain objects, functions, and Prose function/task values. `makeHostDefinition` wraps a JS function as a native verb; Promise-returning JS functions resolve to Prose values. `registerFunction`, `registerValue`, and `registerModule` register into an `Environment`; `ProseRuntime`/`createRuntime` manages an interpreter and exposes `run`, `runSync`, `runAsync`, `callVerb`, `callVerbAsync`, `getVariable`, and `setVariable`. Prose `FunctionValue`s passed to JS become callable JS functions that invoke the Prose verb and convert the result back.
- **Python (`python/prose/host.py`)**: `py_to_value`/`value_to_py` convert `None`, booleans, numbers, strings, lists/tuples/sets, dicts, callables, and Prose values; `make_host_definition` wraps Python callables as native verbs; awaitable results from async Python callables are awaited and converted. `register_function`, `register_value`, `register_module`, and `Runtime` mirror the JS API with `run_sync`, `run_async`, `call_verb`, `call_verb_async`, `get_variable`, and `set_variable`.
- Both bridges are explicit: only registered functions/values are visible to Prose. Host errors become Prose `RuntimeError` (Prose errors are preserved); async host functions require a host `await` or async API call. Conversion and interop scenarios live in `features/host.feature` and run in both runtimes.

### 11.12 Shared BDD feature suite

- `features/*.feature` is the single shared test suite. It contains Gherkin Feature/Scenario files using Given/When/Then steps with `"""` doc strings for multiline Prose programs and expected outputs. Both `js/test/test_bdd.js` (node:test) and `python/tests/test_bdd.py` (unittest) parse the same files and execute every scenario against their runtime; no mirrored per-runtime language unit suites are kept.
- Supported steps include: `Given a Prose program` (source and optional UTF-8 BOM), `Given a host bridge` / host function/value/module registration, `Given a temporary working directory` / file setup, `When the program runs` (normal, recover mode, step limit, debug tracing, synchronous host run), tokenization, REPL execution/completion, shell file runs, host verb calls, `Then the output is ...` / contains / does not contain, `Then the result is ...`, error assertions (`it fails with`, `it succeeds`), trace/completion/shell/file/process-cwd assertions, and version metadata checks.
- Scenarios cover shared language semantics, markdown, errors, closures, tasks, timers, events, cancellation, `finally`, workers, main-thread affinity, filesystem/shell behavior, REPL/completion, host interop, and engine limits. Runtime-specific step glue stays in the two BDD runners so scenarios remain non-duplicated; CI runs both runners so the two runtimes stay in parity.

---

## 12. Project Structure

```text
prose/
├── js/
│   ├── package.json          JS package metadata, scripts, and API main (src/host.js)
│   ├── src/
│   │   ├── index.js          JS CLI entry point (REPL or file)
│   │   ├── host.js           JS host bridge, ProseRuntime, createRuntime
│   │   ├── core/             Value.js, Environment.js, Errors.js, Discourse.js, Vocabulary.js, Logger.js
│   │   ├── lexer/            Token.js, Markdown.js, Lexer.js
│   │   ├── parser/           AST.js, Tokens.js, StatementLoop.js, ExpressionCore.js, Expressions.js, Phrases.js, VerbDefinitions.js, VerbCalls.js, Inline.js, Conditionals.js, Control.js, FileForms.js, ShellForms.js, MiscForms.js, CollectionForms.js, StateForms.js, Output.js, ConcurrencyForms.js, SimpleStatements.js, Parser.js
│   │   ├── interpreter/      Interpreter.js, State.js, Verbs.js, Builtins.js, AsyncRuntime.js, AsyncEvaluator.js, WorkerRuntime.js, WorkerEntry.js, WorkerCodec.js, Collections.js, Expressions.js, Access.js, Names.js, Literals.js, Operators.js, Calls.js, Control.js, Program.js, FileOps.js, ShellOps.js, Reactive.js, DiscourseOps.js, Signals.js
│   │   ├── shell/            Terminal.js, Shell.js
│   │   └── version.js
│   ├── test/                 test_bdd.js shared BDD runner and tutorial_all.prose fixture
│   ├── scripts/              fuzz.mjs, playground.mjs
│   └── examples/             Example .prose programs for the JS runtime
├── python/
│   ├── pyproject.toml        Python package metadata and prose-py console script
│   ├── prose/
│   │   ├── __init__.py       Public Python API exports
│   │   ├── __main__.py       python -m prose entry point
│   │   ├── cli.py            CLI and basic REPL
│   │   ├── shell.py          Shell file runner and REPL helper
│   │   ├── host.py           Runtime, run_source, py_to_value/value_to_py, host registration
│   │   ├── lexer.py          Indentation-aware tokenizer with decorative markdown
│   │   ├── markdown.py       Decorative GFM/HTML range detection
│   │   ├── token.py          Token types and helpers
│   │   ├── vocabulary.py     Shared grammar words, comparator manifest, role fillers, types
│   │   ├── ast_nodes.py      AST node classes
│   │   ├── parser.py         Recursive-descent parser and signature/phrase pre-pass
│   │   ├── interpreter.py    Sync evaluator, Result, verb application, file/shell/discourse ops
│   │   ├── builtins.py       Native verbs and comparators
│   │   ├── async_runtime.py  Asyncio TaskContext, cancellation, timers, events, closures, thread guard
│   │   ├── async_evaluator.py Async evaluator and structured together scopes
│   │   ├── worker.py         Isolated Python worker threads, value copying, main-thread bridge
│   │   ├── values.py         Runtime value types and handles
│   │   ├── environment.py    Lexical scopes and VerbDefinition
│   │   ├── discourse.py      Anaphora and entity graph
│   │   ├── errors.py         Prose error types
│   │   └── signals.py        goto/return/break/continue signals
│   ├── tests/                test_bdd.py shared BDD runner (unittest)
│   └── examples/             Example .prose programs for the Python runtime
├── features/                 Shared Gherkin BDD feature suite (language, control, verbs, discourse, markdown, errors, async)
├── README.md
├── SPEC.md
├── TUTORIAL.md
├── CONTRIBUTING.md
├── TODO.md
└── LICENSE
```

---

## 13. Build and Run

JavaScript runtime:

```bash
cd js
npm install
node src/index.js
node src/index.js examples/hello.prose
npm test
npm run lint
npm run format
npm run fuzz
```

Standalone JS executable (Bun):

```bash
cd js
npm run build        # Bun compile -> js/dist/prose.exe
./dist/prose.exe examples/hello.prose
```

Python runtime:

```bash
cd python
python -m prose
python -m prose examples/hello.prose
python -m venv .venv
.venv/Scripts/python -m unittest discover -s tests -t .   # Windows
.venv/bin/python -m unittest discover -s tests -t .       # Linux/macOS
```

Both `npm test` and the Python `unittest` discovery run the shared Gherkin suite in `features/` plus their runtime-specific suites. The REPL runs one statement per line, periods optional. Decorative markdown in REPL input is ignored by the parser while the typed source remains visible as entered.
