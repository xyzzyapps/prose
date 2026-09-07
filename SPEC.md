# Prose Language Specification (SPEC.md)

This document is the normative description of Prose for humans and agents implementing, generating, or reviewing Prose. The implementation in `src/` is the reference.

## 1. Overview

Prose is a declarative, sentence-oriented programming language. Statements are sentences or commands. Blocks are indentation-based. There is one language surface: lowercase English sentences with explicit calls and grouping.

Multi-word verb names are hyphenated (`is-divisible-by`, `transfer-money`). Because verb signatures are collected before parsing, a declared hyphenated verb can also be written as its spaced phrase in call and comparison positions (`is divisible by`, `transfer money`). The longest matching declared phrase wins.

### Design Principles

1. **Readable sentences**: statement keywords are lowercase English words.
2. **Compositional expressions**: values, calls, and grouping have explicit boundaries.
3. **One namespace**: functions and variables share a namespace; functions are first-class values.
4. **Explicit roles**: verb arguments after the first are named with role labels in command style.
5. **Hyphenated verbs expand by word**: declared `is-...` verbs form infix comparisons; other hyphenated verbs form spaced calls.
6. **Decorative markdown**: GFM styling is ignored at parse time, never at runtime.
7. **Everything is text-compatible**: values can be rendered as strings; commands and interpolation are built in.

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

- Keywords and grammar words are exact lowercase and case-sensitive: `print`, `if`, `otherwise`, `otherwise-if`, `while`, `for`, `for-every`, `every`, `to`, `set`, `return`, `not`, `true`, `false`, `try`, `catch`, `keep`, `call`, `using`, `include`, `whenever`, `after`, `read`, `write`, `delete`, `make`, `change`, `copy`, `rename`, `touch`, `append`, `run`, `execute`, `break`, `continue`, `label`, `jump`, `inside`, `find`, `find-every`, `a`, `an`. `result` is an ordinary identifier, not a keyword.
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
- **Built-in hyphenated verbs**: `parse-json`, `list-files`, `dict-get`, and the comparison verbs `is-greater-than`, `is-less-than`, `is-greater-than-or-equal-to`, `is-less-than-or-equal-to`, `is-equal-to`, `is-not-equal-to`, `is-divisible-by`.
- **Spaced verb phrases**: every declared hyphenated verb name can also be written as its words separated by spaces.
  - A user-defined `to is-...` verb (or built-in comparator) forms an infix comparison: `left is ... right`.
  - Other user-defined hyphenated verbs form prefix command calls and spaced function calls: `transfer money 5 from 1 to 2.`, `transfer money(5, 1, 2)`.
  - Built-in hyphenated functions form spaced function calls: `parse json(text)`, `dict get(d, "key")`, `list files(".")`.
  - Matching uses all declared verb signatures collected before parsing plus the built-in hyphenated manifest. The longest matching phrase wins.
  - Only verb names expand. Variables, properties, entities, aliases, and types retain their hyphenated spelling as single identifiers.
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

A dictionary assigned to a name is registered on the entity graph. Value lookup uses `dict-get(dict, key)` or `dict get(dict, key)`.

### 3.6 Null

`nothing`; falsy.

### 3.7 Function

Functions are first-class values in the shared namespace. A bare function name in value position produces a function value (e.g. `map(scores, double)`). Functions can be native or taught verbs; hyphenated function names do not contain spaces as values (`map(xs, is-divisible-by)`).

### 3.8 ShellResult

Result of a statement command: fields `stdout`, `stderr`, `code`; stringifies to stdout; truthy iff exit code 0. A backtick expression yields Text stdout. Failed statement commands raise a runtime error rather than returning a failed result (section 5.8).

---

## 4. Expressions

### 4.1 Core expression grammar

```text
expr        := unary (binary-op expr)*       # left-to-right in Prose
unary       := ("not" | "!" | "-") unary | postfix
postfix     := primary (index | "." FIELD)*
primary     := NUMBER | TEXT | "true" | "false"
             | STRING/INTERPOLATED/HEREDOC/BRACEBLOCK/COMMAND
             | VARIABLE
             | CALL
             | "(" expr ")"                  # grouping only
             | REFERENCE
             | DICTIONARY-LITERAL
             | "item" unary "of" primary
CALL        := (WORD | HYPHENATED-VERB-PHRASE) "(" [ expr ("," expr)* ] ")"
index       := "[" expr "]" | "at" unary
```

- Parentheses are **only grouping and call argument delimiters**. Parenthesized statement side-notes (`(print ...)`) are not part of the language.
- Call arguments are comma-separated; boundaries are explicit. There are no natural noun-phrase wrapper expressions.
- Hyphenated verb phrases are matched from declared signatures before `(` for spaced function calls (`parse json(text)`).
- Property access: `entity's field`, `field of atom-or-grouped-expr`, and `entity.field`.
- Indexing: `xs[index]`, `xs at index`, `item index of xs`.
- `not`/`!` are logical negation; `-` unary minus.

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
- `filter(list, condition)` — returns items where condition is truthy; condition is evaluated per item with `_` bound to the item.

Hyphenated builtins also accept their spaced phrases in call syntax: `parse json(text)`, `dict get(dict, key)`, `list files(dir)`.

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

- `it`, `there`, `here`, `those`, `others`, `_`
- `the [phrase]` — coreference phrase (e.g. `the active admin`, `the number`, `the third admin`, `the using number`, `the from account`)
- `the field of x`, `x's field` — property references
- `the number` resolves to a local `number` slot when in a verb body, otherwise to the last mentioned number.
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
return EXPR.                # return from verb
```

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

- All declared hyphenated user verbs and built-in hyphenated functions are collected in the parse-time phrase table.
- Longest matching phrase wins; overlapping names require the hyphenated canonical spelling to disambiguate.
- `is-...` two-slot verbs are used infix: `left is phrase right`.
- Other user verbs and hyphenated built-ins are used as prefix command calls (user verbs) or spaced function calls (`name phrase(args)`).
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

- Function-call syntax: `name(arg1, arg2)` as an expression or expression statement; spaced hyphenated phrases are allowed too (`transfer money(5, 1, 2)`).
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

---

## 6. Runtime Semantics

- **Values**: numbers, text, entities, lists, dictionaries, null, function, shell result.
- **Stringification**: all values render as text; interpolation and `+`/`followed by` use string forms.
- **Scoping**: lexical scope chain; verb executions create child scopes; assignment updates captured variables; variables/functions cannot collide in a scope.
- **Truthiness**: number non-zero; text non-empty; list/dict non-empty; entity/function always true; shell result exit code 0; null false.
- **Reactive**: `whenever` fires synchronously on actual value changes in entity properties, dictionaries, or variables; recursion limited to 100.
- **Limits**: while loop 10,000 iterations; `every` 100; watcher nesting 100; execution steps 1,000,000 per run; shell timeout 30 s; fetch timeout 15 s; division by zero RuntimeError.

---

## 7. Architecture

### 7.1 Pipeline

```text
.prose source (raw retained)
  -> Lexer (skips decorative markdown/HTML; block comments)
  -> Tokens
  -> Parser (signature/phrase pre-pass + AST)
  -> Interpreter -> Output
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
9. Runtime state (cwd, step budget, discourse) lives on root Environment/discourse, not process globals.
10. Failed shell command statements throw Prose errors so `try`/`catch` handles them uniformly with other runtime errors.

---

## 8. Error Handling

| Error Type         | Description                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `SyntaxError`      | Invalid syntax, unknown/missing role, capitalized keyword, reserved role as variable, unknown comparator phrase |
| `RuntimeError`     | Execution error (division by zero, failed fetch, failed shell command, limits)                                  |
| `NameError`        | Undefined variable/verb, property/dictionary missing, namespace collision                                       |
| `TypeError`        | Slot type mismatch or invalid operation target                                                                  |
| `CoreferenceError` | Missing or ambiguous reference phrase                                                                           |

Errors carry line/column. In file mode a parse error aborts. In REPL recover mode the parser skips to the next period/newline and continues. Committed errors (capitalized keywords, reserved role names, signature/role validation, unknown comparator phrases) always abort the current parse.

---

## 9. Limitations

1. **No user-defined type/blueprint bodies**: custom types are nominal; fields are ad hoc.
2. **No first-class boolean type**: comparisons yield Number 1/0.
3. **Goto**: labels/jumps are top-level only.
4. **Parse-time variables**: the pre-pass collects verb signatures and phrase table; variable existence is resolved in lexical runtime scopes (unknown names raise runtime `NameError` unless used as reference phrases).
5. **Single-threaded**: no concurrency.
6. **HTTP fetch via subprocess**: requires `node` on PATH; 15 s timeout.
7. **`every`**: caps at 100 iterations.
8. **Markdown scope**: decorative, single-line wrappers around words/phrases; blockquotes/fences/tables are comments; literal inside strings/commands/heredocs/braces.
9. **Legacy syntax removed**: `is` assignment, `=` assignment, `result is`, natural wrappers, parenthesized statement side-notes, `&fn` sigils, and the former compound lowering surface (`age-greater-than`, etc.) are not accepted.
10. **Verb phrase scope**: only declared hyphenated verb names expand to spaces; variables/properties/types remain single identifiers. Infix expansion requires a two-slot `is-...` verb.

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
print filter(scores, _ > 1).
if 9 is a multiple of 3
    print "multiple".

to charge a client using a number
    print the client's name.
    print the using number.

person named ada exists.
set ada's name to "Ada".
charge ada using 50.
```

See `examples/` for more.

---

## 11. Internal Mechanisms

### 11.1 Verb signature and phrase pre-pass

`collectVerbSignatures(tokens)` scans tokens for statement-start `to` headers, collecting slot types and role labels. `collectVerbPhrases(signatures)` merges user-defined hyphenated verb names with `BUILTIN_HYPHEN_VERB_SIGNATURES` (`parse-json`, `list-files`, `dict-get`, and comparator verbs), splits each canonical name on `-` into phrase words, and sorts longest phrases first. `Parser` keeps `callPhrases` (spaced expression calls), `commandPhrases` (spaced command calls from user definitions), and `infixPhrases` (`is-...` verbs with arity 2). `matchVerbPhrase` performs greedy token matching without consuming tokens until the caller commits.

### 11.2 Single namespace runtime

Variables and function definitions are checked for collisions in each Environment scope. Bare function names evaluate to `FunctionValue(name, def)`; `map` applies function values through `applyVerb`. Native builtins are registered once on the root environment, including the comparator verbs (`is-greater-than`, ..., `is-divisible-by`). A user `to is-divisible-by ...` definition replaces the built-in comparator of the same canonical name in the environment.

### 11.3 Role binding

At verb execution, each slot binds in the child scope under its type name (first occurrence), role name, and `role type` composition (`using number`, `from account`). `the role type` references resolve through the dedicated phrase parser; `the type` resolves the unique/first slot of that type.

### 11.4 Markdown ignoring

`lexer/Markdown.js` computes inline markup ranges per line and block detection helpers. `Lexer` skips ranges without emitting tokens, preserving columns; `_skipMarkdownBlockLine` skips blockquote/fence/table/comment lines before indentation processing. Strings, commands, heredocs, and braces are handled by their own readers and remain literal.

### 11.5 Expression grouping, calls, and comparisons

`_parsePrimary` recognizes literals, variables, calls, grouping `(expr)`, indexing/property access, dictionary literal, and reference primitives. Spaced calls are matched before `(` against `callPhrases` and build a `CallExpr` with the canonical verb name. `filter` is parsed specially so its condition is evaluated per item with `_`; other calls evaluate arguments normally and look up a verb/function value. In `_parseBinaryOp`, `is` handles either literal equality (number/text/command/grouping) or longest `infixPhrases` match, building `InfixVerbExpr`; evaluation calls the canonical verb with `[left, right]`. `then`/`|` threading prepends the left value as the first argument.

### 11.6 Try/catch and shell failure signals

`TryStmt` catches execution errors from its try block, binds the formatted error text to the optional error variable, and executes the catch block in a child scope. `parseTry` accepts both indented blocks and same-line statements; `_isCatchBoundary()` in the token stream treats `catch` and `and catch` as statement/expression terminators so a same-line try body ends cleanly. `execShellStmt` and `execPipeShell` raise `RuntimeError` when a command result has a non-zero exit code; the message uses normalized stderr/stdout or the exit code. Backtick capture expressions remain non-throwing.

### 11.7 Control signals

`ReturnSignal` handles `return`; `GotoSignal` handles top-level jumps; `BreakSignal`/`ContinueSignal` handle loops. `try`/`catch` catches Prose errors and binds the formatted message to the optional error variable.

### 11.8 Parser recover mode

In file mode a parse error aborts. In REPL recover mode the parser skips to the next period/newline and continues. Committed errors (capitalized keywords, reserved role names, signature/role validation, unknown comparator phrases) always abort the current parse.

---

## 12. Project Structure

```text
prose/
├── src/
│   ├── index.js              CLI entry point (REPL or file)
│   ├── core/
│   │   ├── Value.js          Values: number, text, entity, list, dictionary, null, function, shell result
│   │   ├── Environment.js    Lexical scopes, single namespace collision checks
│   │   ├── Errors.js         SyntaxError, RuntimeError, NameError, TypeError, CoreferenceError
│   │   ├── Discourse.js      Anaphora and entity-graph state
│   │   ├── Vocabulary.js     Shared grammar words, built-in hyphenated verb manifest, role fillers, types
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
│   │   ├── MiscForms.js      alias, keep, with, using, include, try, execute
│   │   ├── CollectionForms.js dictionary/list/query statements
│   │   ├── StateForms.js     declarations, assignment (set), mutation
│   │   ├── Output.js         print and return
│   │   ├── SimpleStatements.js numbered items, break/continue, end, label, jump, bare command
│   │   └── Parser.js         Parser entry class (signature/phrase pre-pass)
│   ├── interpreter/
│   │   ├── Interpreter.js    Tree-walking evaluator
│   │   ├── State.js          declarations, set mutation, queries, print, try/catch
│   │   ├── Verbs.js          verb lookup/application, role binding, function/infix calls
│   │   ├── Builtins.js       native verbs including fetch/env/parse-json/list-files/dict-get/sum/map and comparators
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
├── test/                     Tests (basic, language, markdown, redesign, verb phrases, regressions)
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
