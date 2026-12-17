# Prose

Prose is a small programming language that reads like English. You write sentences, indent blocks instead of braces, and let the structure show what belongs together.

```prose
set greeting to "Hello, World".
print greeting.
```

Everything in code is lowercase.

Prose has two independent runtimes that implement the same language:

- `js/` - the JavaScript/Node.js runtime and CLI
- `python/` - the Python runtime and CLI

A shared Gherkin BDD suite in `features/` runs against both runtimes.

## Install and run

### JavaScript runtime

You need [Node.js](https://nodejs.org/) 20 or newer.

```bash
cd js
npm install
node src/index.js examples/hello.prose
```

You can also run Prose in an interactive shell:

```bash
node src/index.js
```

Type one statement per line. Periods are optional. Type `.exit` to leave.

If you use [Bun](https://bun.sh), you can build a standalone executable:

```bash
npm run build
./dist/prose.exe examples/hello.prose
```

### Python runtime

You need Python 3.10 or newer.

```bash
cd python
python -m prose examples/hello.prose
```

Or use a virtual environment for development:

```bash
python -m venv .venv
.venv/Scripts/python -m prose examples/hello.prose   # Windows
.venv/bin/python -m prose examples/hello.prose       # Linux/macOS
```

The Python runtime also provides an interactive shell:

```bash
python -m prose
```

Runtime code in the Python package is pure standard library.

## Your first program

Create a file called `hello.prose`:

```prose
a text named name exists.
set name to "Ada".

if name is equal to "Ada"
    print "Hello, Ada!".
otherwise
    print "Hello, stranger.".
```

Run it from the `js/` folder:

```bash
node src/index.js hello.prose
```

Or from the `python/` folder:

```bash
python -m prose hello.prose
```

## Variables and values

Declare a variable and give it a value with `exists` and `set`:

```prose
a number named age exists.
set age to 36.

a text named name exists.
set name to "Ada".
```

You can also let the first assignment create a variable:

```prose
set score to 0.
set score to 10.
increase score by 5.
lower score by 2.
```

Values can be numbers, text, lists, dictionaries, people/objects, and `nothing`.

```prose
set message to "Hello".
print message.
```

Use `"Hello, ${name}"` to insert a variable into text.

## Decisions and loops

Use `if`, `otherwise if`, and `otherwise`:

```prose
if score is greater than 80
    print "Great".
otherwise if score is greater than 50
    print "Good".
otherwise
    print "Keep trying".
```

Repeat while something is true:

```prose
set count to 0.
while count is less than 3
    print count.
    increase count by 1.
```

Walk through a list:

```prose
list named colors exists.
colors contains "red", "green", and "blue".

for every color in colors
    print color.
```

You can also loop over a number range:

```prose
for every number from 1 to 5
    print each.
```

Inside a range loop, `each` is the current number. `break` leaves a loop early and `continue` skips to the next turn.

## Lists and dictionaries

Lists keep items in order:

```prose
list named scores exists.
scores contains 10, 20, and 30.

print first(scores).
print last(scores).
print sum(scores).
print filter(scores, each > 15).
```

`each` means the current item in `filter`, `keep`, and `for every` loops.

`keep` splits a list into matching (`those`) and non-matching (`others`) items:

```prose
keep scores where each > 15.
print those.
print others.
```

Dictionaries store key/value pairs:

```prose
dictionary named capitals exists.
inside capitals, "France" maps to "Paris".
inside capitals, "Japan" maps to "Tokyo".

print dict-get(capitals, "France").
```

## Functions (verbs)

Define your own verbs with `to`:

```prose
to greet a person
    print "Hello, " followed by the person's name.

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

Verbs can also have named roles:

```prose
to charge a person using a number
    print "Charging " followed by the person's name.
    print "Amount: " followed by the using number.

person named ada exists.
set ada's name to "Ada".
charge ada using 50.
```

A verb name can have multiple overloads that dispatch by argument types and arity:

```prose
to describe a number
    return "num ${number}".

to describe a text
    return "txt ${text}".

print describe(3).
print describe("hi").
```

Overloads with different arities or role shapes work as command calls as well (`total 5.` versus `total 5 using 3.`), and overloaded function values dispatch under `map` and host callbacks. Redefining the same slot-type signature replaces that overload. If no overload accepts a list directly, the verb maps over the list item by item.

Useful built-in functions include `uppercase`, `lowercase`, `trim`, `split`, `join`, `sort`, `length`, `map`, `filter`, and `sum`.

```prose
list named scores exists.
scores contains 10, 20, and 30.
print map(scores, double).
```

## Comparisons and logic

Comparisons read naturally:

```prose
if age is greater than 18
    print "Adult".
```

You can use `is greater than`, `is less than`, `is equal to`, `is not equal to`, `is greater than or equal to`, `is less than or equal to`, `is divisible by`, or shorthand symbols such as `>`, `<`, `==`, and `!=`.

Combine tests with `and`, `or`, and `not`.

## Files, shell, and web

```prose
write "hello" to the file "note.txt".
read the file "note.txt" into text.
print text.
append " more" to the file "note.txt".
delete the file "note.txt".
```

Run a shell command:

```prose
execute the shell command `echo hello`.
```

Save command output:

```prose
set listing to `dir`.
print listing.
```

Read environment variables, files, and JSON:

```prose
set home to env("HOME").
set files to list-files(".").
set data to parse-json("{\"name\": \"Ada\"}").
print dict-get(data, "name").
```

Fetch a web page:

```prose
set page to fetch("https://example.com").
```

## Handling errors

Catch errors with `try` and `catch`. You can write it in a block or on one line:

```prose
try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".
```

```prose
try
    execute the shell command `no-such-command`.
catch the error into err
    print "Caught: ${err}".
```

## Tasks, timers, and workers

Code runs one statement at a time until you use async forms. A program with async forms uses the event loop; ordinary programs stay synchronous.

Make a closure with `given`:

```prose
set double to given a number
    return the number times 2.
print double(21).
```

Start work concurrently with `start`, pause with `wait`, and collect results with `await`:

```prose
to fetch-name a text
    wait 0.05 seconds.
    return "Hello, " + the text.

set a to start fetch-name("Ada").
set b to start fetch-name("Grace").
print await a.
print await b.
```

Use `together` to wait for all tasks started inside it. If one fails, the others are cancelled and their `finally` blocks run:

```prose
together
    set a to start fetch-name("Ada").
    set b to start fetch-name("Grace").
```

Closures run with `await` too:

```prose
set later to given a text
    wait 0.01 seconds.
    return "Hi, " + the text.
print await later("Ada").
```

Timers are explicit handles and can be cancelled:

```prose
set ticker to schedule every 1 seconds
    print "tick".
cancel(ticker).

schedule 2 seconds
    print "Time is up".
```

Host events use `listen to` and `emit-event`:

```prose
set sub to listen to button's click given an event
    print "Clicked: " + the event.

print await emit-event("button click", "save").
cancel(sub).
```

`try` / `catch` accepts `finally` for cleanup. It runs on normal completion, errors, returns, and cancellation:

```prose
try
    print await later("Ada").
finally
    print "Cleanup".
```

Run work on a separate thread with `worker`:

```prose
worker compute a number
    return the number times 2.

print await compute(21).
```

Workers copy arguments in and results out (numbers, text, lists, dictionaries, and `nothing`). They do not see outer variables. `print`, `listen to`, and `emit-event` are main-thread operations; a worker can use them inside an `on main thread` block, which receives copies of the worker's serializable local variables:

```prose
worker show a text
    return await on main thread
        print "Worker said: " + the text.
        return 1.

print await show("hello").
```

## Calling JavaScript or Python from Prose

Each runtime has an explicit host bridge for registering host functions and values and for calling Prose verbs from host code. Prose values map to host primitives/lists/dictionaries; host functions can be sync or async.

JavaScript:

```js
import { createRuntime } from './js/src/host.js';

const runtime = createRuntime();
runtime.registerFunction('js-add', (a, b) => a + b);
runtime.registerValue('config', { name: 'Ada', scores: [1, 2, 3] });
runtime.registerModule(Math, 'math-', ['max']);

const result = runtime.runSync('print js-add(2, 3).\n');
// or: const result = await runtime.runAsync(source);
runtime.callVerb('double', 21);
await runtime.callVerbAsync('slow-verb', 41);
```

Python:

```python
from prose.host import Runtime
import math

runtime = Runtime()
runtime.register_function("py-add", lambda a, b: a + b)
runtime.register_value("config", {"name": "Ada", "scores": [1, 2, 3]})
runtime.register_module(math, prefix="math-", names=["sqrt"])

result = runtime.run_sync('print py-add(2, 3).\n')
# or: result = asyncio.run(runtime.run_async(source))
runtime.call_verb("double", 21)
asyncio.run(runtime.call_verb_async("slow-verb", 41))
```

Prose can call host functions with canonical calls (`js-add(2, 3)`, `py-add(2, 3)`). Host code can call Prose verbs (`callVerb`/`call_verb`, `callVerbAsync`/`call_verb_async`), read/write variables, and receive Prose closures as host callables. See `features/host.feature` and the shared BDD suite in `features/`.

## Comments and decoration

Lines starting with `#` are comments:

```prose
# This is a comment.
print "Hello".
```

You can also wrap code in decorative markdown, which the parser ignores:

```prose
**print** "Hello".
```

Markdown inside strings and commands is kept as literal text.

## Learn more

- [TUTORIAL.md](TUTORIAL.md) - a beginner-friendly step-by-step tour
- [SPEC.md](SPEC.md) - the complete language reference and internals for advanced users and agents
- [features/](features/) - shared Gherkin BDD feature suite run by both runtimes
- [js/examples/](js/examples/) - JavaScript runtime example programs
- [python/examples/](python/examples/) - Python runtime example programs

## Development

JavaScript runtime:

```bash
cd js
npm install
npm test
npm run lint
npm run format
```

Python runtime (standard library only):

```bash
cd python
python -m venv .venv
.venv/Scripts/python -m unittest discover -s tests -t .   # Windows
.venv/bin/python -m unittest discover -s tests -t .       # Linux/macOS
```

Both test suites execute the same shared BDD scenarios in `features/`; there is no duplicated language test suite per runtime. Only the thin runners and runtime-specific step adapters differ.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE). Noncommercial use only.

Copyright (c) 2026 Xyzzy Apps <xyzzyapps@gmail.com>.
