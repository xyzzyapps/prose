# Prose Tutorial

Prose programs are English sentences. Statements end with a period or a newline. Comments start with `#`; GFM blockquotes, fenced code blocks, and tables are also ignored as comments. Blocks are indented. Do not write `:`.

Start the shell with `node src/index.js`. Run a file with `node src/index.js examples/hello.prose`. Type `.exit` to quit. Periods are optional.

Everything in code is lowercase and case-sensitive: keywords (`print`, `if`, `set`, `return`, `true`, `false`, `not`), types (`number`, `text`, `list`, `dictionary`, `person`), and verb names. Variables start lowercase and may be camelCase, snake_case, or kebab-case (`score`, `myScore`, `my_score`, `my-score`). A capitalized keyword such as `Print` is a syntax error.

Decorative GFM markdown around single-line words or phrases is ignored by the parser: `**print** "Hello".`, `*if* x > 5`, `[print](url)`, `<span style="color: red">print</span>`. Inline HTML tags (`span`, `b`, `i`, `em`, `strong`, `mark`, `a`) and emphasis/strong/strikethrough markers are skipped. Markup inside strings, backticks, heredocs, and `{...}` blocks stays literal; styling has no runtime effect.

`x-y` is one name. `x - y` subtracts. Always space around `-` `+` `*` `/` when they are operators.

Use parentheses for grouping. `print (2 + 3) * 4.` There is no hidden precedence.

`true` and `false` are `1` and `0`. `not` / `!` negate. `.` is a field (`ada.age`), never a method.

---

## 1. Quotes and commands

| Syntax             | Meaning       |
| ------------------ | ------------- |
| `"Hello"`          | String (text) |
| `` `echo hello` `` | OS command    |

```prose
print "Hello".
`echo hello`.
set listing to `dir`.
```

Interpolation works only in strings: `"Hello, ${name}"`.

---

## 2. Variables, types, and assignment

Assign with `set ... to ...`. `is` and `==` are equality, never assignment. `=` is not assignment.

```prose
set x to 42.
set name to "Alice".
number named age exists.
set age to 30.
```

`a` and `an` are optional decoration in declarations. `person named ada exists.` and `a person named ada exists.` are equivalent.

```prose
a text named warning exists as follows until EndMsg
    All actions monitored.
EndMsg
```

Print:

```prose
print name.
print "Hello, ${name}! You are ${age}".
print "Hello" + " world".
```

Mutate numbers:

```prose
increase age by 1.
lower age by 5.
set age to 21.
```

`set` handles properties and indexes too:

```prose
set ada's age to 36.
set xs[0] to "z".
```

---

## 3. Arithmetic and comparisons

```prose
set x to 5 plus 3.
set x to 10 minus 4.
set x to 3 times 7.
set x to 20 divided by 4.
print 2 + 3 * 4.
print (2 + 3) * 4.
```

Comparisons use the built-in hyphenated verbs `is-greater-than`, `is-less-than`, `is-equal-to`, `is-not-equal-to`, `is-greater-than-or-equal-to`, `is-less-than-or-equal-to`, and `is-divisible-by`. Their spaced phrases are `is greater than`, `is less than`, `is equal to`, `is not equal to`, `is greater than or equal to`, `is less than or equal to`, and `is divisible by`. Combine with `and` / `or`.

```prose
if score is greater than or equal to 80
    print "Grade: A".
otherwise if score is greater than or equal to 70
    print "Grade: B".
otherwise
    print "Grade: F".
```

`if score is 85` and `if score == 85` are equality too.

---

## 4. Hyphenated verbs and spaced phrases

A multi-word verb name is written with hyphens. In call and comparison positions the parser also accepts the same name written with spaces. The parse-time signature pre-pass makes this work for forward references and built-ins; the longest matching phrase wins.

```prose
to is-a-multiple-of a number using a number
    return the number modulo the using number is equal to 0.

if 15 is a multiple of 5
    print "yes".
```

Any other hyphenated verb gets a spaced command-call form and a spaced function-call form:

```prose
to transfer-money a number from a number to a number
    return the number plus the from number plus the to number.

transfer money 5 from 10 to 20.
print transfer money(5, 10, 20).
print transfer-money(5, 10, 20).
```

Built-in hyphenated names expand the same way:

```prose
set data to parse json("{\"a\": 1}").
print dict get(data, "a").
print list files(".").
```

Only declared verb names expand. Variables, properties, entities, and types such as `my-score` and `risk-registry` stay single words.

---

## 5. Loops

```prose
while counter is less than 5
    increase counter by 1.

for every number from 1 to 10
    print _index.

for every user in staff
    print user's name.
```

`break` and `continue` work inside loops.

---

## 6. Entities, references, and queries

```prose
person named alice exists.
set alice's age to 25.
set alice's role to "Administrator".
print alice's role.
```

`the` introduces a reference phrase:

```prose
print the name of the active admin.
print the name of the third admin.
print the first splitted value.
print the number.
```

`call u1 the current client.` adds an alias and binds it as a variable. `the active admin` finds the most recent entity matching those fields. Ordinals (`first`, `second`, `third`, `last`) select among matches or index a named list.

Query:

```prose
find every user in staff whose role is "Administrator".
print query_result_user.
```

---

## 7. Lists, dictionaries, and collections

```prose
list named scores exists.
scores contains 10, 20, and 30.
print scores.
```

Transform, filter, and sum with explicit calls. `double` is a function value from the same namespace as variables:

```prose
to double a number
    return the number times 2.

set doubled to map(scores, double).
set big to filter(scores, _ > 15).
set total to sum(scores).
```

`keep` splits a list into `those` and `others`:

```prose
keep scores where _ > 15.
print those.
print others.
```

Built-in verbs use function-call syntax:

```prose
print uppercase("hi").
print length("hello").
print substr("abcdef", 1, 3).
print join(sort(xs), ",").
print first(xs).
```

---

## 8. Dictionaries

```prose
dictionary named capitals exists.
inside capitals, "France" maps to "Paris".
inside capitals, "Japan" maps to "Tokyo".
print dict-get(capitals, "France").
print haskey(capitals, "France").
print dictsize(capitals).
```

Dictionary literals keep their form:

```prose
set d to dictionary of type is "user" and name is "Ada".
print dict-get(d, "name").
```

---

## 9. Verbs and role labels

A verb definition declares a positional first slot and role-labeled later slots. The fixed role words are `using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, `on`. `and` is not a role.

```prose
to greet a person
    print "Hello, " followed by the person's name.

person named ada exists.
set ada's name to "Ada".
greet ada.
```

With a role:

```prose
to charge a client using a number
    print the client's name.
    print the using number.

charge the current client using 50.
```

Roles may appear in any order after the first argument:

```prose
to transfer a number from a number to a number
    print the from number.
    print the to number.

transfer 50 from 1 to 2.
transfer 50 to 2 from 1.
```

Function-call style is positional:

```prose
transfer(50, 1, 2).
```

Body references: `the number` / `the client` by type, `the using number` / `the from number` by role. Role words are reserved; they cannot be variable names. Every slot after the first must have a distinct role label.

---

## 10. Anaphora and interpolation

`it` is the last value; `those` and `others` are the last `keep` lists; `there` is the last file or folder; `here` is the working directory.

```prose
set x to "hello".
print it.
print "x=${x}".
```

---

## 11. Errors and dynamic code

`try`/`catch` works as an indented block or on one line. On one line, `and catch` is accepted and the `and` is optional. Failed shell commands raise errors so `catch` can bind them.

```prose
try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".
```

```prose
try
    execute the shell command `no-such-command`.
catch the error into err
    print "Caught: ${err}".
```

```prose
set snippet to "print 1.".
execute the text inside snippet.
```

---

## 12. Files, shell, environment, fetch, JSON

```prose
write "hello" to the file "note.txt".
read the file "note.txt" into content.
print content.
append "more" to the file "note.txt".
delete the file "note.txt".
```

```prose
run the shell command `echo hello` and pipe to `findstr hello`.
set listing to `echo captured`.
print listing.
```

```prose
print env("USERPROFILE").
set page to fetch("https://example.com").
set data to parse-json("{\"a\": 1}").
print list-files(".").
```

---

## 13. `whenever`, timing, and DSL blocks

```prose
whenever primary's balance changes
    if primary's balance is less than 0
        print "overdraft".

whenever x changes
    print "x is now ${x}".

after 5 seconds
    print "Done".

every 2 seconds
    print "Tick".
```

Raw text for another verb:

```prose
to processRules a text
    print the text.

using processRules parse {
    build: main.o
        gcc -o build main.o
}
```

---

## 14. Interactive shell

| Command           | What it does                          |
| ----------------- | ------------------------------------- |
| `.help`           | Help                                  |
| `.exit` / `.quit` | Leave                                 |
| `.run <file>`     | Run a file in a fresh environment     |
| `.load <file>`    | Run a file in the current environment |
| `.vars`           | Variables                             |
| `.verbs`          | Verbs                                 |
| `.reset`          | Clear the session                     |
| `.clear`          | Clear the screen                      |
| `.pwd`            | Working directory                     |

The REPL is one statement per line. Same-line blocks work (`if x > 5 print "yes" otherwise print "no"`). Tab completes lowercase keywords. Up/down is history.

---

## Quick reference

| You want           | Write                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| String             | `"Hello"`                                                                                                |
| Command            | `` `echo hello` ``                                                                                       |
| Assignment         | `set name to "Ada".`                                                                                     |
| Return             | `return value.`                                                                                          |
| Print              | `print name.`                                                                                            |
| Interpolate        | `"${name}"`                                                                                              |
| Math               | `set x to 5 plus 3.`                                                                                     |
| `if` / `otherwise` | `if x is greater than 5` … `otherwise`                                                                   |
| `while`            | `while x is less than 5`                                                                                 |
| Count              | `for every number from 1 to 10`                                                                          |
| Verb               | `to greet a person` … `the person` in the body … `greet ada.`                                            |
| Long verb          | `to is-divisible-by a number using a number` … `is-divisible-by(9, 3).`                                  |
| Spaced comparator  | `if n is divisible by 3`                                                                                 |
| Custom comparator  | `to is-a-multiple-of a number using a number` … `if n is a multiple of 3`                                |
| Spaced verb call   | `to transfer-money a number from a number to a number` … `transfer money 5 from 1 to 2.`                 |
| Spaced builtin     | `parse json(text)`, `dict get(d, "key")`, `list files(".")`                                              |
| List               | `scores contains 1, 2, and 3.`                                                                           |
| Map                | `map(scores, double)`                                                                                    |
| Filter             | `filter(scores, _ > 15)`                                                                                 |
| Sum                | `sum(scores)`                                                                                            |
| `keep`             | `keep scores where _ > 1.`                                                                               |
| File               | `write "hi" to the file "f.txt".`                                                                        |
| Capture command    | ``set out to `dir`.``                                                                                    |
| Last value         | `print it.`                                                                                              |
| Last file          | `print there.`                                                                                           |
| Entity by fields   | `print the name of the active admin.`                                                                    |
| Nth in a list      | `print the name of the third admin.`                                                                     |
| Last verb result   | `print the first splitted value.`                                                                        |
| Thread verbs       | `split("a/b", "/") then uppercase().`                                                                    |
| Include            | `include "lib.prose".`                                                                                   |
| Dictionary value   | `dict-get(d, "key")`                                                                                     |
| Environment        | `env("HOME")`                                                                                            |
| Fetch              | `fetch("https://example.com")`                                                                           |
| JSON               | `parse-json(text)`                                                                                       |
| File list          | `list-files(".")`                                                                                        |
| One-line try       | `try execute the shell command \`no-such-command\` and catch the error into err print "Caught: ${err}".` |
