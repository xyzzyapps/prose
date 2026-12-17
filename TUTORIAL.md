# Prose Tutorial for Beginners

This tutorial teaches Prose from scratch. You do not need any previous programming experience.

Prose is a language that reads like English. You write one sentence per statement. Indentation shows which statements belong to a block, like `if` or `while`. Everything in code is lowercase.

There are two runtimes: the JavaScript runtime in `js/` and the Python runtime in `python/`. The language is the same in both.

## 1. Running a program

Using the JavaScript runtime, open a terminal in `js/` and start the interactive shell:

```bash
node src/index.js
```

Using the Python runtime, open a terminal in `python/` and run:

```bash
python -m prose
```

Type a statement and press Enter:

```prose
print "Hello, World".
```

Type `.exit` to leave the shell.

To run a file, save your code in a file ending with `.prose` and run one of:

```bash
node src/index.js my-program.prose   # from js/
python -m prose my-program.prose     # from python/
```

Periods at the end of statements are optional, but they make code easier to read.

## 2. Comments

Lines starting with `#` are ignored:

```prose
# This is a comment.
print "Hello".
```

Comments always go on their own line; there are no inline comments.

## 3. Variables

A variable is a named box that holds a value.

```prose
a text named name exists.
set name to "Ada".
print name.
```

`set ... to ...` is how you put a value in a box. You can also create a variable by assigning to it immediately:

```prose
set score to 10.
print score.
```

Variable names start with a lowercase letter. You can write `myScore`, `my_score`, or `my-score`.

### Numbers and text

```prose
set age to 30.
set greeting to "Hello".
```

Join text with `followed by` or `+`:

```prose
print "Hello, " followed by "Ada".
print "Hello, " + "Ada".
```

Put a variable inside text with `${...}`:

```prose
set name to "Ada".
print "Hello, ${name}!".
```

Change a number:

```prose
set score to 10.
increase score by 5.
lower score by 2.
print score.
```

## 4. Making choices

Use `if` to run code only when something is true. Indent the code inside the `if`.

```prose
set age to 20.
if age is greater than 18
    print "You are an adult.".
```

Add `otherwise` for the other choice:

```prose
set age to 15.
if age is greater than 18
    print "Adult".
otherwise
    print "Minor".
```

You can use `otherwise if` for more choices:

```prose
set score to 75.
if score is greater than or equal to 80
    print "A".
otherwise if score is greater than or equal to 70
    print "B".
otherwise
    print "Keep going".
```

Common comparisons:

- `is greater than` (`>`)
- `is less than` (`<`)
- `is greater than or equal to` (`>=`)
- `is less than or equal to` (`<=`)
- `is equal to` (`==`)
- `is not equal to` (`!=`)
- `is divisible by`

Combine conditions with `and`, `or`, and `not`.

```prose
if score is greater than 50 and score is less than 90
    print "Good score".
```

## 5. Repeating things

### While loops

Repeat while a condition is true:

```prose
set count to 0.
while count is less than 3
    print count.
    increase count by 1.
```

### Looping through a list

```prose
list named colors exists.
colors contains "red", "green", and "blue".

for every color in colors
    print color.
```

Inside the loop, `color` holds the current item. You can also use `each` as another name for the current item.

### Counting with numbers

```prose
for every number from 1 to 5
    print each.
```

Use `break` to leave a loop early and `continue` to skip the rest of the current turn.

## 6. Lists

A list holds many values in order.

```prose
list named scores exists.
scores contains 10, 20, and 30.

print scores.
print first(scores).
print last(scores).
```

Use `map` to change every item. First define what changing means:

```prose
to double a number
    return the number times 2.

print map(scores, double).
```

Use `filter` to keep only some items. `each` means the current item:

```prose
print filter(scores, each > 15).
```

`keep` puts matching items in `those` and the rest in `others`:

```prose
keep scores where each > 15.
print those.
print others.
```

`sum` adds all the numbers in a list:

```prose
print sum(scores).
```

## 7. Dictionaries

A dictionary stores values under keys.

```prose
dictionary named capitals exists.
inside capitals, "France" maps to "Paris".
inside capitals, "Japan" maps to "Tokyo".
```

Read a value with `dict-get`:

```prose
print dict-get(capitals, "France").
```

You can build a dictionary directly:

```prose
set user to dictionary of name is "Ada" and role is "admin".
print dict-get(user, "name").
```

## 8. Writing functions (verbs)

A function is a reusable piece of code. In Prose, functions are called verbs.

```prose
to greet a person
    print "Hello, " followed by the person's name.
```

To use a verb, create an object (called a person here) and call it:

```prose
person named ada exists.
set ada's name to "Ada".
greet ada.
```

A verb can return a value:

```prose
to double a number
    return the number times 2.

print double(21).
```

### Verbs with named roles

Add role words to give later arguments clear names:

```prose
to charge a person using a number
    print "Charging " followed by the person's name.
    print "Amount: " followed by the using number.

person named ada exists.
set ada's name to "Ada".
charge ada using 50.
```

The main role words are `using`, `with`, `into`, `from`, `by`, `as`, `to`, `at`, and `on`.

### Overloaded verbs

You can give the same verb name several definitions with different slot types or arities. Prose picks the matching definition when you call it, based on the values you pass:

```prose
to describe a number
    return "num ${number}".

to describe a text
    return "txt ${text}".

print describe(3).
print describe("hi").
```

Command-style calls dispatch too, using the supplied roles and argument types:

```prose
to total a number
    return the number.

to total a number using a number
    return the number plus the using number.

total 5.
print it.
total 5 using 3.
print it.
```

Defining the same slot types again replaces that overload. If no overload accepts a list directly, it maps over the list and picks an overload for each item.

## 9. Doing things at the same time

Some programs need to wait or run work alongside other work. Prose has a few lowercase keywords for this. Ordinary programs stay simple and run one step at a time; using any of these forms switches the program to the event loop automatically.

### Closures

A closure is a function value stored in a variable. Write `given` with the types it expects, then an indented body:

```prose
set double to given a number
    return the number times 2.

print double(21).
```

A closure remembers the scope where it was created, so it can use variables from around it.

### Start, wait, and await

Use `start` to begin work without stopping the current code. `await` waits for that work and gets its result:

```prose
to slow-greeting a text
    wait 0.05 seconds.
    return "Hello, " + the text.

set job to start slow-greeting("Ada").
print "Started".
print await job.
```

`wait 0.05 seconds.` pauses only the current task, letting other tasks run.

A closure can be async too:

```prose
set later to given a text
    wait 0.01 seconds.
    return "Hi, " + the text.

print await later("Ada").
```

`together` waits for every task started inside it. If one task fails, the rest are cancelled:

```prose
together
    set a to start slow-greeting("Ada").
    set b to start slow-greeting("Grace").
print "Both finished".
```

Timers are handles you can cancel. `schedule` runs a block once, and `schedule every` repeats it:

```prose
set count to 0.
set ticker to schedule every 0.05 seconds
    increase count by 1.
wait 0.12 seconds.
cancel(ticker).
print count.
```

Host events let one part of a program notify another. `listen to` registers a block, `emit-event` runs the matching blocks, and `cancel` removes a listener:

```prose
set sub to listen to button's click given an event
    print "Clicked: " + the event.

await emit-event("button click", "save").
cancel(sub).
```

`finally` runs cleanup whether the block succeeds, fails, or is cancelled:

```prose
try
    wait 0.01 seconds.
    print "working".
finally
    print "cleanup".
```

### Worker threads

A `worker` definition runs its body on a separate thread. Arguments go in, the return value comes out, and the worker does not see your other variables:

```prose
worker double a number
    return the number times 2.

print await double(21).
```

Output and events belong to the main thread. Inside a worker, wrap them in `on main thread`. The block receives copies of the worker's serializable local variables:

```prose
worker announce a text
    return await on main thread
        print "Worker says: " + the text.
        return 1.

print await announce("hello").
```

## 10. Repeating actions when something changes

`whenever` runs a block when a value changes:

```prose
a number named balance exists.
set balance to 100.

whenever balance changes
    print "New balance: ${balance}".

set balance to 80.
```

`after` runs code after a delay, and `every` runs code repeatedly:

```prose
after 2 seconds
    print "Time is up".

every 5 seconds
    print "Still running".
```

## 11. Files and shell commands

Write and read files:

```prose
write "Hello, file!" to the file "note.txt".
read the file "note.txt" into text.
print text.
append " More text." to the file "note.txt".
delete the file "note.txt".
```

Run a shell command:

```prose
execute the shell command `echo Hello from the shell`.
```

Capture the command's output:

```prose
set output to `echo captured`.
print output.
```

## 12. Errors

Some mistakes happen while the program runs, such as a missing file or a failed shell command. Use `try` and `catch` to handle them:

```prose
try
    execute the shell command `no-such-command`.
catch the error into err
    print "Something went wrong: ${err}".
```

You can write the same thing on one line:

```prose
try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".
```

Add `finally` when something must always run, even after a failure or cancellation:

```prose
try
    print "doing work".
finally
    print "always runs".
```

## 13. Environment, JSON, and the web

Read an environment variable:

```prose
print env("HOME").
```

Read and parse JSON:

```prose
set data to parse-json("{\"name\": \"Ada\"}").
print dict-get(data, "name").
```

Fetch a web page:

```prose
set page to fetch("https://example.com").
print page.
```

List files in a folder:

```prose
print list-files(".").
```

## 14. Organising code

You can include another Prose file:

```prose
include "helpers.prose".
```

You can give a value an alias:

```prose
person named ada exists.
set ada's name to "Ada".
call ada the current client.
print the name of the current client.
```

Use `label` and `jump` for simple jumps:

```prose
label "again".
print "once".
jump to the label "again".
```

Be careful: this can loop forever unless you add a condition to stop it.

## 15. Decorative markdown

You can add markdown styling around code. It is ignored when the program runs:

```prose
**print** "Hello".
```

## 16. Interactive shell commands

Inside the interactive shell, commands starting with a dot change settings:

| Command           | What it does                          |
| ----------------- | ------------------------------------- |
| `.help`           | Show help                             |
| `.exit` / `.quit` | Leave the shell                       |
| `.run <file>`     | Run a file in a fresh environment     |
| `.load <file>`    | Run a file in the current environment |
| `.vars`           | List variables                        |
| `.verbs`          | List verbs                            |
| `.reset`          | Clear the session                     |
| `.clear`          | Clear the screen                      |
| `.pwd`            | Show the working directory            |

## Quick reference

| You want         | Write                                                                  |
| ---------------- | ---------------------------------------------------------------------- |
| String           | `"Hello"`                                                              |
| Command          | `` `echo hello` ``                                                     |
| Assignment       | `set name to "Ada".`                                                   |
| Return           | `return value.`                                                        |
| Print            | `print name.`                                                          |
| Interpolate      | `"${name}"`                                                            |
| Math             | `set x to 5 plus 3.`                                                   |
| If / otherwise   | `if x is greater than 5` … `otherwise`                                 |
| While            | `while x is less than 5`                                               |
| Count            | `for every number from 1 to 10`                                        |
| Define a verb    | `to greet a person` … `the person` in the body                         |
| Call a verb      | `greet ada.` or `greet(ada).`                                          |
| Long verb name   | `is-divisible-by(9, 3)` … `is divisible by`                            |
| List             | `scores contains 1, 2, and 3.`                                         |
| Map              | `map(scores, double)`                                                  |
| Filter           | `filter(scores, each > 15)`                                            |
| Sum              | `sum(scores)`                                                          |
| Keep             | `keep scores where each > 15.`                                         |
| File             | `write "hi" to the file "f.txt".`                                      |
| Capture command  | ``set out to `dir`.``                                                  |
| Last value       | `print it.`                                                            |
| Last file        | `print there.`                                                         |
| Entity by fields | `print the name of the active admin.`                                  |
| Nth in a list    | `print the name of the third admin.`                                   |
| Thread verbs     | `split("a/b", "/") then uppercase().`                                  |
| Include          | `include "lib.prose".`                                                 |
| Dictionary value | `dict-get(d, "key")`                                                   |
| Environment      | `env("HOME")`                                                          |
| Fetch            | `fetch("https://example.com")`                                         |
| JSON             | `parse-json(text)`                                                     |
| File list        | `list-files(".")`                                                      |
| One-line try     | `try execute ... and catch the error into err print "Caught: ${err}".` |
| Closure          | `given a number` block with `return the number times 2.`               |
| Start task       | `set job to start work(1).`                                            |
| Await task       | `print await job.`                                                     |
| Pause            | `wait 0.25 seconds.`                                                   |
| Together         | `together` … tasks waited on scope exit                                |
| Timer            | `schedule every 1 seconds` … `cancel(ticker).`                         |
| Event            | `listen to ping given an event` … `emit-event("ping", 1).`             |
| Finally          | `try` … `finally`                                                      |
| Worker           | `worker compute a number` … `await compute(21).`                       |
| Main thread      | `await on main thread` …                                               |

When you're ready for the full reference, see [SPEC.md](SPEC.md). For host-language integration, see the JavaScript `js/src/host.js` and Python `prose/host.py` APIs and the shared BDD feature suite in `features/`.
