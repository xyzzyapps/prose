"""Built-in verbs for the Prose Python runtime."""

import fnmatch
import json
import math
import os
import pathlib
import re
import shutil
import stat
import sys

from .environment import VerbDefinition
from .errors import RuntimeError
from .errors import TypeError as ProseTypeError
from .interpreter import invoke_function_value, fetch_url, run_shell_command
from .values import (
    NULL,
    DictionaryValue,
    EntityValue,
    FunctionValue,
    ListValue,
    NumberValue,
    TextValue,
)
from .vocabulary import BUILTIN_COMPARATOR_SIGNATURES


def json_to_value(value):
    if value is None:
        return NULL
    if isinstance(value, bool):
        return TextValue("true" if value else "false")
    if isinstance(value, (int, float)):
        return NumberValue(value)
    if isinstance(value, str):
        return TextValue(value)
    if isinstance(value, list):
        lst = ListValue()
        for item in value:
            lst.push(json_to_value(item))
        return lst
    if isinstance(value, dict):
        d = DictionaryValue()
        for key, val in value.items():
            d.set(key, json_to_value(val))
        return d
    return TextValue(str(value))


def _sprintf_lite(fmt, values):
    idx = 0

    def repl(match):
        nonlocal idx
        token = match.group(0)
        if token == "%%":
            return "%"
        val = values[idx] if idx < len(values) else None
        idx += 1
        if token == "%s":
            return str(val if val is not None else "")
        if token == "%d":
            try:
                return str(int(float(val or 0)))
            except Exception:
                return "0"
        if token == "%f":
            try:
                return str(float(val or 0))
            except Exception:
                return "0.0"
        return token

    return re.sub(r"%%|%s|%d|%f", repl, fmt)


def _expand_glob(pattern, cwd):
    abs_path = os.path.abspath(os.path.join(cwd, pattern))
    if not any(ch in pattern for ch in "*?"):
        return [abs_path] if os.path.exists(abs_path) else []
    directory = os.path.dirname(abs_path)
    base = os.path.basename(abs_path)
    try:
        entries = os.listdir(directory)
    except OSError:
        return []
    regex = "^" + "".join(
        ".*" if c == "*" else "." if c == "?" else re.escape(c) for c in base
    ) + "$"
    rex = re.compile(regex, re.I)
    return [os.path.join(directory, e) for e in entries if rex.match(e)]


def _natural_key(text):
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", text)]


def register_builtins(env, _interpreter):
    def verb(name, params, execute, options=None):
        options = options or {}
        definition = VerbDefinition(name, params, None, env)
        definition.native = True
        definition.maps_over_list = options.get("mapsOverList") is True
        definition.execute = execute
        env.define_verb(name, definition)

    def scalar_verb(name, params, execute):
        verb(name, params, execute, {"mapsOverList": True})

    def at(p):
        s = str(p)
        return s if os.path.isabs(s) else os.path.abspath(os.path.join(env.get_cwd(), s))

    # Output
    def say(args, _env, interp):
        text = " ".join(interp.stringify(a) for a in args)
        interp._output(text)
        return TextValue(text)

    scalar_verb("say", ["text"], say)
    scalar_verb("greet", ["user"], lambda args: TextValue(f"Hello, {args[0] if args else 'unknown'}"))

    # Arithmetic
    verb("add", ["a", "to", "b"], lambda args, _e, i: NumberValue(i.to_number(args[0]) + i.to_number(args[2] if len(args) > 2 else args[1])))
    verb("subtract", ["a", "from", "b"], lambda args, _e, i: NumberValue(i.to_number(args[2] if len(args) > 2 else args[1]) - i.to_number(args[0])))
    verb("multiply", ["a", "b"], lambda args, _e, i: NumberValue(i.to_number(args[0]) * i.to_number(args[1])))
    verb("divide", ["a", "b"], lambda args, _e, i: _divide(i, args))
    verb("modulo", ["a", "b"], lambda args, _e, i: NumberValue(i.to_number(args[0]) % i.to_number(args[1])))
    scalar_verb("abs", ["n"], lambda args, _e, i: NumberValue(abs(i.to_number(args[0]))))
    scalar_verb("int", ["n"], lambda args, _e, i: NumberValue(int(i.to_number(args[0]))))

    # Comparisons
    def compare_test(kind):
        def test(i, a, b):
            if kind == "greater_than":
                return i.to_number(a) > i.to_number(b)
            if kind == "less_than":
                return i.to_number(a) < i.to_number(b)
            if kind == "greater_equal":
                return i.to_number(a) >= i.to_number(b)
            if kind == "less_equal":
                return i.to_number(a) <= i.to_number(b)
            if kind == "equal_to":
                return i.stringify(a) == i.stringify(b)
            if kind == "not_equal_to":
                return i.stringify(a) != i.stringify(b)
            if kind == "divisible_by":
                den = i.to_number(b)
                if den == 0:
                    raise RuntimeError("Division by zero")
                return i.to_number(a) % den == 0
            raise RuntimeError(f'Unknown comparator "{kind}"')

        return test

    for name, meta in BUILTIN_COMPARATOR_SIGNATURES.items():
        test = compare_test(meta["compare"])
        verb(name, ["left", "right"], lambda args, _e, i, t=test: NumberValue(1 if t(i, args[0], args[1]) else 0))

    # Strings
    verb("split", ["text", "delimiter"], _split, {"mapsOverList": True})
    verb("join", ["list", "delimiter"], _join)
    scalar_verb("replace", ["text", "old", "new"], lambda args, _e, i: TextValue(i.stringify(args[0]).replace(i.stringify(args[1]), i.stringify(args[2] if len(args) > 2 else ""))))
    scalar_verb("uppercase", ["text"], lambda args, _e, i: TextValue(i.stringify(args[0]).upper()))
    scalar_verb("lowercase", ["text"], lambda args, _e, i: TextValue(i.stringify(args[0]).lower()))
    verb("length", ["value"], _length)
    scalar_verb("substr", ["text", "start", "count"], _substr)
    verb("index", ["haystack", "needle"], lambda args, _e, i: NumberValue(i.stringify(args[0]).find(i.stringify(args[1]))))
    verb("rindex", ["haystack", "needle"], lambda args, _e, i: NumberValue(i.stringify(args[0]).rfind(i.stringify(args[1]))))
    scalar_verb("chop", ["text"], lambda args, _e, i: TextValue(i.stringify(args[0])[:-1] if i.stringify(args[0]) else ""))
    scalar_verb("chomp", ["text"], lambda args, _e, i: TextValue(re.sub(r"[\r\n]+$", "", i.stringify(args[0]))))
    scalar_verb("trim", ["text"], lambda args, _e, i: TextValue(i.stringify(args[0]).strip()))
    verb("reverse", ["value"], _reverse)
    scalar_verb("repeat", ["text", "count"], lambda args, _e, i: TextValue(i.stringify(args[0]) * max(0, int(i.to_number(args[1])))))
    verb("sprintf", ["format", "args"], _sprintf)
    scalar_verb("chr", ["n"], lambda args, _e, i: TextValue(chr(int(i.to_number(args[0])))))
    scalar_verb("ord", ["text"], lambda args, _e, i: NumberValue(ord(i.stringify(args[0])[0]) if i.stringify(args[0]) else 0))
    scalar_verb("startswith", ["text", "prefix"], lambda args, _e, i: NumberValue(1 if i.stringify(args[0]).startswith(i.stringify(args[1])) else 0))
    scalar_verb("endswith", ["text", "suffix"], lambda args, _e, i: NumberValue(1 if i.stringify(args[0]).endswith(i.stringify(args[1])) else 0))
    verb("contains", ["haystack", "needle"], _contains)

    # Lists
    verb("push", ["list", "item"], _push)
    verb("pop", ["list"], _pop)
    verb("shift", ["list"], _shift)
    verb("unshift", ["list", "item"], _unshift)
    verb("sort", ["list"], _sort)
    verb("first", ["list"], lambda args: _require_list(args[0], "first").items[0] if _require_list(args[0], "first").items else NULL)
    verb("last", ["list"], lambda args: _require_list(args[0], "last").items[-1] if _require_list(args[0], "last").items else NULL)
    verb("unique", ["list"], _unique)
    verb("slice", ["list", "start", "end"], _slice)
    verb("splice", ["list", "start", "count"], _splice)

    # Dictionaries
    verb("keys", ["dict"], lambda args: _keys(args))
    verb("values", ["dict"], lambda args: _values(args))
    verb("haskey", ["dict", "key"], lambda args, _e, i: NumberValue(1 if _require_dict(args[0], "haskey").has(i.stringify(args[1])) else 0))
    verb("deletekey", ["dict", "key"], _deletekey)
    verb("dictsize", ["dict"], lambda args: NumberValue(len(_require_dict(args[0], "dictsize").entries)))
    verb("merge", ["dest", "src"], _merge)

    # File tests and path ops
    verb("fileexists", ["path"], lambda args, _e, i: NumberValue(1 if os.path.exists(at(i.stringify(args[0]))) else 0))
    verb("isfile", ["path"], lambda args, _e, i: NumberValue(1 if os.path.isfile(at(i.stringify(args[0]))) else 0))
    verb("isdir", ["path"], lambda args, _e, i: NumberValue(1 if os.path.isdir(at(i.stringify(args[0]))) else 0))
    verb("isreadable", ["path"], lambda args, _e, i: NumberValue(1 if os.access(at(i.stringify(args[0])), os.R_OK) else 0))
    verb("iswritable", ["path"], lambda args, _e, i: NumberValue(1 if os.access(at(i.stringify(args[0])), os.W_OK) else 0))
    verb("isexecutable", ["path"], lambda args, _e, i: NumberValue(1 if os.access(at(i.stringify(args[0])), os.X_OK) else 0))
    verb("filesize", ["path"], _filesize)
    verb("isemptyfile", ["path"], _isemptyfile)
    verb("cat", ["path"], _cat)
    verb("touch", ["path"], _touch)
    verb("mkdir", ["path"], _mkdir)
    verb("rmdir", ["path"], _rmdir)
    verb("unlink", ["path"], _unlink)
    verb("rename", ["from", "to"], _rename_file)
    verb("copy", ["from", "to"], _copy_file)
    verb("chdir", ["path"], _chdir(env, at))
    verb("pwd", [], lambda: TextValue(env.get_cwd()))
    verb("chmod", ["path", "mode"], _chmod)
    verb("glob", ["pattern"], _glob(env))
    verb("which", ["cmd"], lambda args, _e, i: TextValue(_which(i.stringify(args[0]))) if _which(i.stringify(args[0])) else NULL)
    verb("basename", ["path"], lambda args, _e, i: TextValue(os.path.basename(i.stringify(args[0]))))
    verb("dirname", ["path"], lambda args, _e, i: TextValue(os.path.dirname(i.stringify(args[0]))))

    # External commands
    verb("system", ["command"], _system)
    verb("backtick", ["command"], _backtick)
    verb("shell", ["command"], _shell_result)


def _divide(interp, args):
    b = interp.to_number(args[1])
    if b == 0:
        raise RuntimeError("Division by zero")
    return NumberValue(interp.to_number(args[0]) / b)


def _split(args, _env, interp):
    text = interp.stringify(args[0])
    delim = interp.stringify(args[1]) if len(args) > 1 and args[1] is not None else ""
    parts = list(text) if delim == "" else text.split(delim)
    lst = ListValue()
    for part in parts:
        lst.push(TextValue(part))
    return lst


def _join(args, _env, interp):
    lst = args[0]
    delim = interp.stringify(args[1]) if len(args) > 1 and args[1] is not None else ""
    if not isinstance(lst, ListValue):
        raise RuntimeError("join requires a List")
    return TextValue(delim.join(interp.stringify(i) for i in lst.items))


def _length(args, _env, _interp):
    v = args[0]
    if isinstance(v, ListValue):
        return NumberValue(len(v.items))
    if isinstance(v, DictionaryValue):
        return NumberValue(len(v.entries))
    if isinstance(v, TextValue):
        return NumberValue(len(v.value))
    return NumberValue(len(str(v)) if v is not None else 0)


def _substr(args, _env, interp):
    text = interp.stringify(args[0])
    start = int(interp.to_number(args[1] if len(args) > 1 else NumberValue(0)))
    if len(args) < 3 or args[2] is None:
        return TextValue(text[start:])
    count = int(interp.to_number(args[2]))
    return TextValue(text[start : start + count])


def _reverse(args, _env, interp):
    v = args[0]
    if isinstance(v, ListValue):
        return ListValue(list(reversed(v.items)))
    return TextValue("".join(reversed(interp.stringify(v))))


def _sprintf(args, _env, interp):
    fmt = interp.stringify(args[0])
    values = []
    for a in args[1:]:
        if isinstance(a, NumberValue):
            values.append(a.value)
        else:
            values.append(interp.stringify(a))
    return TextValue(_sprintf_lite(fmt, values))


def _contains(args, _env, interp):
    hay = args[0]
    needle = args[1]
    if isinstance(hay, ListValue):
        target = interp.stringify(needle)
        return NumberValue(1 if any(interp.stringify(i) == target for i in hay.items) else 0)
    if isinstance(hay, DictionaryValue):
        return NumberValue(1 if hay.has(interp.stringify(needle)) else 0)
    return NumberValue(1 if interp.stringify(needle) in interp.stringify(hay) else 0)


def _require_list(val, name):
    if not isinstance(val, ListValue):
        raise RuntimeError(f"{name} requires a List")
    return val


def _require_dict(val, name):
    if not isinstance(val, DictionaryValue):
        raise RuntimeError(f"{name} requires a Dictionary")
    return val


def _push(args, _env, _interp):
    lst = _require_list(args[0], "push")
    for item in args[1:]:
        lst.push(item)
    return NumberValue(len(lst.items))


def _pop(args, _env, _interp):
    lst = _require_list(args[0], "pop")
    return lst.items.pop() if lst.items else NULL


def _shift(args, _env, _interp):
    lst = _require_list(args[0], "shift")
    return lst.items.pop(0) if lst.items else NULL


def _unshift(args, _env, _interp):
    lst = _require_list(args[0], "unshift")
    for item in reversed(args[1:]):
        lst.items.insert(0, item)
    return NumberValue(len(lst.items))


def _sort(args, _env, interp):
    lst = _require_list(args[0], "sort")
    return ListValue(sorted(lst.items, key=lambda x: _natural_key(interp.stringify(x))))


def _unique(args, _env, interp):
    lst = _require_list(args[0], "unique")
    seen = set()
    out = ListValue()
    for item in lst.items:
        key = interp.stringify(item)
        if key not in seen:
            seen.add(key)
            out.push(item)
    return out


def _slice(args, _env, interp):
    lst = _require_list(args[0], "slice")
    start = int(interp.to_number(args[1] if len(args) > 1 else NumberValue(0)))
    if len(args) > 2 and args[2] is not None:
        end = int(interp.to_number(args[2]))
        return ListValue(lst.items[start:end])
    return ListValue(lst.items[start:])


def _splice(args, _env, interp):
    lst = _require_list(args[0], "splice")
    start = int(interp.to_number(args[1] if len(args) > 1 else NumberValue(0)))
    if start < 0:
        start = max(0, len(lst.items) + start)
    if len(args) > 2 and args[2] is not None:
        count = int(interp.to_number(args[2]))
    else:
        count = len(lst.items) - start
    count = max(0, count)
    inserted = args[3:]
    removed = lst.items[start : start + count]
    lst.items[start : start + count] = inserted
    return ListValue(removed)


def _keys(args):
    return ListValue([TextValue(k) for k in _require_dict(args[0], "keys").entries.keys()])


def _values(args):
    return ListValue(list(_require_dict(args[0], "values").entries.values()))


def _deletekey(args, _env, interp):
    d = _require_dict(args[0], "deletekey")
    key = interp.stringify(args[1])
    prev = d.get(key)
    d.entries.pop(key, None)
    return prev if prev is not None else NULL


def _merge(args, _env, _interp):
    dest = _require_dict(args[0], "merge")
    src = _require_dict(args[1], "merge")
    for key, value in src.entries.items():
        dest.set(key, value)
    return dest


def _filesize(args, _e, i):
    try:
        import builtins as _b

        cwd = i.env.get_cwd()
        p = at_path(cwd, i.stringify(args[0]))
        return NumberValue(os.stat(p).st_size)
    except Exception:
        return NumberValue(-1)


def at_path(cwd, p):
    return p if os.path.isabs(p) else os.path.abspath(os.path.join(cwd, p))


def _isemptyfile(args, _e, i):
    try:
        p = at_path(i.env.get_cwd(), i.stringify(args[0]))
        return NumberValue(1 if os.stat(p).st_size == 0 else 0)
    except Exception:
        return NumberValue(0)


def _cat(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    try:
        with open(p, "r", encoding="utf-8") as fh:
            return TextValue(fh.read())
    except Exception as exc:
        raise RuntimeError(f'Cannot cat "{p}": {exc}')


def _touch(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    try:
        if os.path.exists(p):
            os.utime(p, None)
        else:
            open(p, "a", encoding="utf-8").close()
    except Exception as exc:
        raise RuntimeError(f'Cannot touch "{p}": {exc}')
    return TextValue(p)


def _mkdir(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    os.makedirs(p, exist_ok=True)
    return TextValue(p)


def _rmdir(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    os.rmdir(p)
    return TextValue(p)


def _unlink(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    os.unlink(p)
    return TextValue(p)


def _rename_file(args, _e, i):
    src = at_path(i.env.get_cwd(), i.stringify(args[0]))
    dst = at_path(i.env.get_cwd(), i.stringify(args[1]))
    os.rename(src, dst)
    return TextValue(dst)


def _copy_file(args, _e, i):
    src = at_path(i.env.get_cwd(), i.stringify(args[0]))
    dst = at_path(i.env.get_cwd(), i.stringify(args[1]))
    shutil.copyfile(src, dst)
    return TextValue(dst)


def _chdir(env, at_func):
    def fn(args, _e, interp):
        p = at_func(interp.stringify(args[0]))
        if not os.path.isdir(p):
            raise RuntimeError(f"Not a directory: {p}")
        env.set_cwd(p)
        return TextValue(env.get_cwd())

    return fn


def _chmod(args, _e, i):
    p = at_path(i.env.get_cwd(), i.stringify(args[0]))
    mode = int(i.to_number(args[1]))
    if mode > 511 and re.match(r"^[0-7]+$", str(int(mode))):
        mode = int(str(int(mode)), 8)
    os.chmod(p, mode)
    return NumberValue(mode)


def _glob(env):
    def fn(args, _e, i):
        matches = _expand_glob(i.stringify(args[0]), env.get_cwd())
        lst = ListValue()
        for match in matches:
            lst.push(TextValue(match))
        return lst

    return fn


def _which(cmd):
    if os.path.isabs(cmd) and os.path.exists(cmd):
        return cmd
    return shutil.which(cmd)


def _shell_result(args, _e, i):
    return run_shell_command(i, i.stringify(args[0]))


def _system(args, _e, i):
    result = run_shell_command(i, i.stringify(args[0]))
    if result.stdout:
        i._output(result.stdout.rstrip())
    if result.stderr:
        i._output(result.stderr.rstrip())
    return NumberValue(result.code)


def _backtick(args, _e, i):
    result = run_shell_command(i, i.stringify(args[0]))
    return TextValue((result.stdout or "").rstrip())


# Add a few remaining builtins by wrapping register_builtins with a second helper.
_original_register_builtins = register_builtins


def register_builtins(env, _interpreter):  # type: ignore[no-redef]
    _original_register_builtins(env, _interpreter)

    def verb(name, params, execute, options=None):
        options = options or {}
        definition = VerbDefinition(name, params, None, env)
        definition.native = True
        definition.maps_over_list = options.get("mapsOverList") is True
        definition.execute = execute
        env.define_verb(name, definition)

    def scalar_verb(name, params, execute):
        verb(name, params, execute, {"mapsOverList": True})

    def at(p):
        s = str(p)
        return s if os.path.isabs(s) else os.path.abspath(os.path.join(env.get_cwd(), s))

    # Override shell builtins with proper implementations.
    def shell_fn(args, _e, i):
        return run_shell_command(i, i.stringify(args[0]))

    env.define_verb("shell", _native_def(env, "shell", ["command"], shell_fn))
    env.define_verb("system", _native_def(env, "system", ["command"], _system))
    env.define_verb("backtick", _native_def(env, "backtick", ["command"], _backtick))

    # Async handles and host events.
    from .async_runtime import cancel_handle

    verb("cancel", ["handle"], lambda args: NumberValue(1 if cancel_handle(args[0]) else 0))
    verb("emit-event", ["event", "payload"], lambda args, _e, i: i._emit_event(i.stringify(args[0]), args[1] if len(args) > 1 else NULL, 0, 0))

    # Explicit-call builtins.
    def fetch_fn(args, _e, i):
        url = i.stringify(args[0])
        try:
            return fetch_url(url, i.env.get_cwd())
        except Exception as exc:
            raise RuntimeError(f'Cannot fetch "{url}": {exc}')

    verb("fetch", ["url"], fetch_fn)
    verb("env", ["name"], lambda args, _e, i: TextValue(os.environ.get(i.stringify(args[0]), "")))

    def parse_json_fn(args, _e, i):
        text = i.stringify(args[0])
        try:
            return json_to_value(json.loads(text))
        except Exception as exc:
            raise RuntimeError(f"Invalid JSON: {exc}")

    scalar_verb("parse-json", ["text"], parse_json_fn)

    def list_files_fn(args, _e, i):
        dir_path = i._resolve_path(args[0])
        try:
            lst = ListValue()
            for name in os.listdir(dir_path):
                lst.push(TextValue(name))
            return lst
        except Exception as exc:
            raise RuntimeError(f'Cannot list "{dir_path}": {exc}')

    verb("list-files", ["dir"], list_files_fn)

    def dict_get_fn(args, _e, i):
        d = args[0]
        key = i.stringify(args[1])
        if isinstance(d, DictionaryValue):
            val = d.get(key)
            return val if val is not None else TextValue("")
        if d is not None and hasattr(d, "get"):
            from .discourse import get_property

            val = get_property(d, key)
            return val if val is not None else TextValue("")
        raise ProseTypeError("dict-get requires a dictionary or entity")

    verb("dict-get", ["dict", "key"], dict_get_fn)

    def sum_fn(args, _e, i):
        lst = args[0]
        if not isinstance(lst, ListValue):
            raise RuntimeError("sum requires a list")
        total = 0
        for item in lst.items:
            total += i.to_number(item)
        return NumberValue(total)

    verb("sum", ["list"], sum_fn)

    def map_fn(args, _e, i):
        lst = args[0]
        fn = args[1]
        if not isinstance(lst, ListValue):
            raise RuntimeError("map requires a list")
        if not isinstance(fn, FunctionValue):
            raise RuntimeError("map requires a function")
        out = ListValue()
        for item in lst.items:
            out.push(invoke_function_value(i, fn, [item], 0, 0))
        return out

    verb("map", ["list", "fn"], map_fn)


def _native_def(env, name, params, execute):
    definition = VerbDefinition(name, params, None, env)
    definition.native = True
    definition.execute = execute
    return definition
