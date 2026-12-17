"""Python host bridge: register Python callables/values and call Prose."""

import inspect
import os

from .async_runtime import await_value
from .environment import Environment, VerbDefinition
from .errors import ProseError, RuntimeError
from .interpreter import Interpreter, Result, invoke_function_value, invoke_verb_defs
from .lexer import Lexer
from .parser import Parser
from .values import (
    NULL,
    DictionaryValue,
    EntityValue,
    FunctionValue,
    ListValue,
    NumberValue,
    TaskValue,
    TextValue,
    Value,
)


def py_to_value(value, name="host-function"):
    if isinstance(value, Value):
        return value
    if value is None:
        return NULL
    if isinstance(value, bool):
        return NumberValue(1 if value else 0)
    if isinstance(value, (int, float)):
        return NumberValue(value)
    if isinstance(value, str):
        return TextValue(value)
    if isinstance(value, (list, tuple, set)):
        lst = ListValue()
        for item in value:
            lst.push(py_to_value(item, name))
        return lst
    if isinstance(value, dict):
        d = DictionaryValue()
        for key, item in value.items():
            d.set(str(key), py_to_value(item, name))
        return d
    if callable(value):
        return FunctionValue(getattr(value, "__name__", name), make_host_definition(name, value))
    entity = EntityValue(type(value).__name__.lower(), getattr(value, "name", str(value)))
    if hasattr(value, "__dict__"):
        for key, item in vars(value).items():
            try:
                entity.set(key, py_to_value(item, name))
            except Exception:
                pass
    return entity


def value_to_py(value, interp=None):
    if not isinstance(value, Value):
        return value
    if value is NULL:
        return None
    if isinstance(value, NumberValue):
        return value.value
    if isinstance(value, TextValue):
        return value.value
    if isinstance(value, ListValue):
        return [value_to_py(item, interp) for item in value.items]
    if isinstance(value, DictionaryValue):
        return {key: value_to_py(item, interp) for key, item in value.entries.items()}
    if isinstance(value, EntityValue):
        out = {"type": value.blueprint, "name": value.name}
        for key, item in value.properties.items():
            out[key] = value_to_py(item, interp)
        return out
    if isinstance(value, FunctionValue) and interp is not None:
        def call_prose(*args):
            prose_args = [py_to_value(arg) for arg in args]
            result = invoke_function_value(interp, value, prose_args, 0, 0)
            if isinstance(result, TaskValue) or inspect.isawaitable(result):
                return result
            return value_to_py(result, interp)

        return call_prose
    if isinstance(value, TaskValue):
        return value
    return value


def make_host_definition(name, fn, env=None):
    definition = VerbDefinition(name, ["arg"], None, env)
    definition.native = True
    definition.host = True

    def execute(args, env_obj, interp):
        py_args = [value_to_py(arg, interp) for arg in args]
        try:
            try:
                import inspect as _inspect

                signature = _inspect.signature(fn)
                positional = [
                    p
                    for p in signature.parameters.values()
                    if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)
                ]
                has_varargs = any(
                    p.kind == p.VAR_POSITIONAL for p in signature.parameters.values()
                )
                if not has_varargs and len(py_args) > len(positional):
                    py_args = py_args[: len(positional)]
            except (TypeError, ValueError):
                pass
            result = fn(*py_args)
        except ProseError:
            raise
        except Exception as exc:
            raise RuntimeError(str(exc))

        if inspect.isawaitable(result):
            async def awaited():
                try:
                    resolved = await result
                except ProseError:
                    raise
                except Exception as exc:
                    raise RuntimeError(str(exc))
                return py_to_value(resolved, name)

            return awaited()
        return py_to_value(result, name)

    definition.execute = execute
    return definition


def register_function(env, name, fn, maps_over_list=False):
    definition = make_host_definition(name, fn, env)
    definition.maps_over_list = maps_over_list is True
    env.define_verb(name, definition)
    return definition


def register_value(env, name, value):
    value_obj = py_to_value(value, name)
    if env.lookup(name) is None:
        env.define(name, value_obj)
    else:
        env.set(name, value_obj)
    return value_obj


def register_module(env, module, prefix="", names=None):
    candidates = names if names is not None else [n for n in dir(module) if not n.startswith("_")]
    registered = {}
    for attr in candidates:
        if not hasattr(module, attr):
            continue
        value = getattr(module, attr)
        name = f"{prefix}{attr}"
        if callable(value):
            register_function(env, name, value)
        elif isinstance(value, (str, int, float, bool, list, tuple, dict)) or value is None:
            register_value(env, name, value)
        else:
            continue
        registered[attr] = name
    return registered


class Runtime:
    def __init__(self, environment=None, options=None):
        self.env = environment or Environment()
        self.interpreter = Interpreter(self.env, options or {})

    def register_function(self, name, fn, maps_over_list=False):
        return register_function(self.env, name, fn, maps_over_list)

    def register_value(self, name, value):
        return register_value(self.env, name, value)

    def register_module(self, module, prefix="", names=None):
        return register_module(self.env, module, prefix, names)

    def get_variable(self, name):
        return value_to_py(self.env.lookup(name), self.interpreter)

    def set_variable(self, name, value):
        value_obj = py_to_value(value, name)
        if self.env.lookup(name) is None:
            self.env.define(name, value_obj)
        else:
            self.env.set(name, value_obj)
        return value_to_py(value_obj, self.interpreter)

    def parse(self, source, filename="<input>"):
        return Parser(Lexer(source, filename).tokenize()).parse()

    def run(self, source, filename="<input>"):
        return self.interpreter.interpret(self.parse(source, filename))

    def run_sync(self, source, filename="<input>"):
        result = self.run(source, filename)
        if inspect.isawaitable(result):
            if inspect.iscoroutine(result):
                result.close()
            raise RuntimeError("Program uses async features; use run_async() instead")
        return result

    async def run_async(self, source, filename="<input>"):
        result = self.run(source, filename)
        if inspect.isawaitable(result):
            result = await result
        return result

    def call_verb(self, name, *args):
        definitions = self.env.lookup_verb_defs(name)
        if not definitions:
            raise RuntimeError(f'Verb "{name}" is not defined')
        prose_args = [py_to_value(arg, name) for arg in args]
        result = invoke_verb_defs(self.interpreter, name, definitions, prose_args, 0, 0)
        return value_to_py(result, self.interpreter)

    async def call_verb_async(self, name, *args):
        from .async_evaluator import invoke_verb_defs_async

        definitions = self.env.lookup_verb_defs(name)
        if not definitions:
            raise RuntimeError(f'Verb "{name}" is not defined')
        prose_args = [py_to_value(arg, name) for arg in args]
        result = await invoke_verb_defs_async(self.interpreter, name, definitions, prose_args, 0, 0)
        if isinstance(result, TaskValue) or inspect.isawaitable(result):
            result = await await_value(self.interpreter, result)
        return value_to_py(result, self.interpreter)


def run_source(source, filename="<input>", environment=None):
    return Runtime(environment).run(source, filename)


async def run_source_async(source, filename="<input>", environment=None):
    return await Runtime(environment).run_async(source, filename)
