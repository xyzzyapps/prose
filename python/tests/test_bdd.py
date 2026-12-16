"""Shared Gherkin BDD feature suite runner (Python runtime)."""

import asyncio
import contextlib
import inspect
import io
import json
import math
import os
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from prose.async_runtime import get_runtime
from prose.cli import VERSION
from prose.discourse import DiscourseState
from prose.environment import Environment
from prose.host import Runtime
from prose.lexer import Lexer
from prose.parser import Parser
from prose.shell import Shell
from prose.terminal import completer
from prose.values import DictionaryValue, TextValue

FEATURES_DIR = Path(__file__).resolve().parents[2] / "features"


def parse_feature_file(text):
    lines = text.replace("\r\n", "\n").split("\n")
    feature = {"name": "", "scenarios": []}
    scenario = None
    last_step = None
    in_doc = False
    doc_indent = 0
    doc_lines = []
    for line in lines:
        trimmed = line.strip()
        if in_doc:
            if trimmed == '"""':
                in_doc = False
                if last_step is not None:
                    last_step["doc"] = "\n".join(doc_lines)
                doc_lines = []
                continue
            remove = 0
            while remove < doc_indent and remove < len(line) and line[remove] == " ":
                remove += 1
            doc_lines.append(line[remove:])
            continue
        if trimmed == '"""':
            in_doc = True
            doc_indent = len(line) - len(line.lstrip())
            doc_lines = []
            continue
        if not trimmed or trimmed.startswith("#") or trimmed.startswith("@"):
            continue
        if trimmed.startswith("Feature:"):
            feature["name"] = trimmed[len("Feature:") :].strip()
            scenario = None
            continue
        if trimmed.startswith("Scenario:"):
            scenario = {"name": trimmed[len("Scenario:") :].strip(), "steps": []}
            feature["scenarios"].append(scenario)
            continue
        if scenario is None:
            continue
        m = re.match(r"^(Given|When|Then|And|But)\s+(.*)$", trimmed)
        if m:
            last_step = {"keyword": m.group(1), "text": m.group(2).strip(), "doc": None}
            scenario["steps"].append(last_step)
    return feature


def load_features():
    features = []
    for path in sorted(FEATURES_DIR.glob("*.feature")):
        features.append(parse_feature_file(path.read_text(encoding="utf-8")))
    return features


def quoted_value(step, rest):
    if step["doc"] is not None:
        return step["doc"]
    m = re.match(r'^\s*("(?:\\.|[^"])*")\s*$', rest)
    if not m:
        raise AssertionError(f"Expected a quoted value or doc string for step: {step['text']}")
    return json.loads(m.group(1))


def parse_arg(text):
    t = text.strip()
    if re.match(r'^".*"$', t):
        return json.loads(t)
    if t in ("nothing", "null"):
        return None
    if t == "true":
        return True
    if t == "false":
        return False
    try:
        return int(t)
    except ValueError:
        try:
            return float(t)
        except ValueError:
            return t


def parse_args(text):
    if not text.strip():
        return []
    return [parse_arg(part) for part in text.split(",")]


def make_program_runtime(state):
    if state["runtime"] is None:
        state["runtime"] = Runtime()
    return state["runtime"]


async def execute_program(state, runtime, recover=False):
    state["error"] = None
    state["output"] = ""
    state["result"] = None
    state["was_async"] = False
    try:
        tokens = Lexer(state["source"], "<bdd>").tokenize()
        parser = Parser(tokens, {"recover": True} if recover else {})
        program = parser.parse()
        result = runtime.interpreter.interpret(program)
        state["was_async"] = inspect.isawaitable(result)
        if state["was_async"]:
            result = await result
        state["output"] = result.output
        state["result"] = result.result
    except Exception as exc:
        state["error"] = exc


async def run_program(state, options=None, recover=False):
    options = options or {}
    if options:
        runtime = Runtime(options=options)
    else:
        runtime = make_program_runtime(state)
    await execute_program(state, runtime, recover=recover)


def register_host_behavior(runtime, name, behavior):
    b = behavior.strip()
    if b == "adds numbers":
        runtime.register_function(name, lambda a, b: a + b)
    elif b == "prefixes text":
        runtime.register_function(name, lambda text: f"hello {text}")
    elif b == "sums a list":
        runtime.register_function(name, lambda items: sum(items))
    elif b == "echoes its argument":
        runtime.register_function(name, lambda value: value)
    elif b == "applies its first argument twice":
        runtime.register_function(name, lambda fn, value: fn(fn(value)))
    elif b == 'fails with "host boom"':
        def fail():
            raise Exception("host boom")

        runtime.register_function(name, fail)
    elif b == "returns a boolean true":
        runtime.register_function(name, lambda: True)
    elif b == "returns nothing":
        runtime.register_function(name, lambda: None)
    elif b == "doubles after a delay":
        async def later(value):
            await asyncio.sleep(0.005)
            return value * 2

        runtime.register_function(name, later)
    else:
        raise AssertionError(f"Unknown host function behavior: {behavior}")


async def run_scenario(scenario):
    state = {
        "source": "",
        "output": "",
        "result": None,
        "error": None,
        "was_async": False,
        "trace": "",
        "tokens": None,
        "completions": None,
        "repl_output": "",
        "temp_dir": None,
        "runtime": None,
        "shell": None,
        "host_result": None,
        "orig_cwd": None,
    }
    try:
        for step in scenario["steps"]:
            text = step["text"]
            if text == "a Prose program":
                state["source"] = step["doc"] if step["doc"] is not None else ""
            elif text == "a Prose program with a UTF-8 BOM":
                state["source"] = "\ufeff" + (step["doc"] if step["doc"] is not None else "")
            elif text == "a host bridge":
                make_program_runtime(state)
            elif text.startswith("a host value "):
                m = re.match(r'^a host value "([^"]+)"$', text)
                if not m:
                    raise AssertionError(f"Malformed host value step: {text}")
                make_program_runtime(state).register_value(m.group(1), json.loads(step["doc"] or "null"))
            elif text.startswith("a host function "):
                m = re.match(r'^a host function "([^"]+)" that (.+)$', text)
                if not m:
                    raise AssertionError(f"Malformed host function step: {text}")
                register_host_behavior(make_program_runtime(state), m.group(1), m.group(2))
            elif text == 'the host math module is registered with prefix "host-"':
                make_program_runtime(state).register_module(math, prefix="host-", names=["sqrt"])
            elif text == "a temporary working directory":
                state["temp_dir"] = tempfile.mkdtemp(prefix="prose-bdd-")
                state["orig_cwd"] = os.getcwd()
                env = Environment()
                env.set_cwd(state["temp_dir"])
                state["runtime"] = Runtime(env)
            elif text.startswith("a temporary directory "):
                m = re.match(r'^a temporary directory "([^"]+)"$', text)
                if not m:
                    raise AssertionError(f"Malformed temporary directory step: {text}")
                if state["temp_dir"] is None:
                    state["temp_dir"] = tempfile.mkdtemp(prefix="prose-bdd-")
                os.makedirs(os.path.join(state["temp_dir"], m.group(1)), exist_ok=True)
            elif text.startswith("a temporary file "):
                m = re.match(r'^a temporary file "([^"]+)"$', text)
                if not m:
                    raise AssertionError(f"Malformed temporary file step: {text}")
                if state["temp_dir"] is None:
                    state["temp_dir"] = tempfile.mkdtemp(prefix="prose-bdd-")
                Path(state["temp_dir"], m.group(1)).write_text(
                    step["doc"] if step["doc"] is not None else "", encoding="utf-8"
                )
            elif text == "a worker runtime without a main thread bridge":
                env = Environment()
                get_runtime(env)["is_worker"] = True
                state["runtime"] = Runtime(env)
            elif text == "the program runs":
                await run_program(state)
            elif text == "the program runs in recover mode":
                await run_program(state, recover=True)
            elif text.startswith("the program runs with step limit "):
                limit = int(text[len("the program runs with step limit ") :].strip())
                await run_program(state, options={"maxSteps": limit})
            elif text == "the program runs with debug tracing":
                trace = io.StringIO()
                with contextlib.redirect_stderr(trace):
                    await run_program(state, options={"debug": True})
                state["trace"] = trace.getvalue()
            elif text == "the source is tokenized":
                state["tokens"] = [
                    {"type": t.type, "value": t.value, "column": t.column}
                    for t in Lexer(state["source"], "<bdd>").tokenize()
                ]
            elif text.startswith("the REPL completes "):
                value = quoted_value({"doc": None, "text": text}, text[len("the REPL completes ") :])
                hits, _line = completer(value)
                state["completions"] = hits
            elif text.startswith("the shell runs the file "):
                m = re.match(r'^the shell runs the file "([^"]+)"$', text)
                if not m:
                    raise AssertionError(f"Malformed shell run step: {text}")
                state["shell"] = Shell()
                target = (
                    os.path.join(state["temp_dir"], m.group(1))
                    if state["temp_dir"]
                    else os.path.abspath(m.group(1))
                )
                state["error"] = None
                try:
                    state["output"] = await state["shell"].run_file(target)
                except Exception as exc:
                    state["error"] = exc
            elif text == "the REPL executes":
                if state["shell"] is None:
                    state["shell"] = Shell()
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    await state["shell"].execute_code(step["doc"] or "")
                state["repl_output"] += buf.getvalue()
            elif text == "the REPL shows environment info":
                if state["shell"] is None:
                    state["shell"] = Shell()
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    state["shell"]._cmd_show_env()
                state["error"] = None
            elif text == "the host runs the program synchronously":
                runtime = make_program_runtime(state)
                state["error"] = None
                try:
                    state["output"] = ""
                    result = runtime.run_sync(state["source"])
                    state["output"] = result.output
                    state["result"] = result.result
                except Exception as exc:
                    state["error"] = exc
            elif text.startswith("the host calls Prose verb ") and " asynchronously with " in text:
                m = re.match(r'^the host calls Prose verb "([^"]+)" asynchronously with (.*)$', text)
                if not m:
                    raise AssertionError(f"Malformed async host verb call step: {text}")
                runtime = make_program_runtime(state)
                state["host_result"] = await runtime.call_verb_async(m.group(1), *parse_args(m.group(2)))
            elif text.startswith("the host calls Prose verb "):
                m = re.match(r'^the host calls Prose verb "([^"]+)" with (.*)$', text)
                if not m:
                    raise AssertionError(f"Malformed host verb call step: {text}")
                runtime = make_program_runtime(state)
                state["host_result"] = runtime.call_verb(m.group(1), *parse_args(m.group(2)))
                if inspect.isawaitable(state["host_result"]):
                    state["host_result"] = await state["host_result"]
            elif text.startswith("the host sets variable "):
                m = re.match(r'^the host sets variable "([^"]+)" to (.*)$', text)
                if not m:
                    raise AssertionError(f"Malformed host set variable step: {text}")
                make_program_runtime(state).set_variable(m.group(1), parse_arg(m.group(2)))
            elif re.match(r"^\d+ entities are registered with capacity \d+$", text):
                m = re.match(r"^(\d+) entities are registered with capacity (\d+)$", text)
                count = int(m.group(1))
                capacity = int(m.group(2))
                d = DiscourseState()
                d.max_entities = capacity
                values = []
                for i in range(count):
                    v = DictionaryValue()
                    v.set("n", TextValue(str(i)))
                    values.append(v)
                    d.register_entity(v, f"v{i}")
                if len(d.entities) != capacity:
                    raise AssertionError(f"Entity graph length expected {capacity}, got {len(d.entities)}")
                if len(d.entity_index) != capacity:
                    raise AssertionError(f"Entity index length expected {capacity}, got {len(d.entity_index)}")
                if d.entity_for(values[count - 1])["var_name"] != f"v{count - 1}":
                    raise AssertionError("Latest entity record missing var_name")
                if d.entity_for(values[0]) is not None:
                    raise AssertionError("Evicted entity is still indexed")
            elif text.startswith("the output is"):
                if state["error"] is not None:
                    exc = state["error"]
                    raise AssertionError(
                        f"Unexpected program error: {getattr(exc, 'name', type(exc).__name__)}: {exc}"
                    )
                expected = quoted_value(step, text[len("the output is") :])
                if state["output"] != expected:
                    raise AssertionError(
                        f"{scenario['name']} :: {text}: expected {expected!r}, got {state['output']!r}"
                    )
            elif text.startswith("the output contains"):
                if state["error"] is not None:
                    exc = state["error"]
                    raise AssertionError(
                        f"Unexpected program error: {getattr(exc, 'name', type(exc).__name__)}: {exc}"
                    )
                needle = quoted_value(step, text[len("the output contains") :])
                if needle not in state["output"]:
                    raise AssertionError(
                        f"{scenario['name']} :: expected output to contain {needle!r}, got {state['output']!r}"
                    )
            elif text.startswith("the output does not contain"):
                if state["error"] is not None:
                    raise state["error"]
                needle = quoted_value(step, text[len("the output does not contain") :])
                if needle in state["output"]:
                    raise AssertionError(
                        f"{scenario['name']} :: expected output not to contain {needle!r}"
                    )
            elif text.startswith("the result is"):
                if state["error"] is not None:
                    exc = state["error"]
                    raise AssertionError(
                        f"Unexpected program error: {getattr(exc, 'name', type(exc).__name__)}: {exc}"
                    )
                expected = quoted_value(step, text[len("the result is") :])
                if str(state["result"]) != expected:
                    raise AssertionError(
                        f"{scenario['name']} :: {text}: expected {expected!r}, got {str(state['result'])!r}"
                    )
            elif text == "the program was synchronous":
                if state["was_async"]:
                    raise AssertionError(f"{scenario['name']} :: expected synchronous run")
            elif text == "the program was asynchronous":
                if not state["was_async"]:
                    raise AssertionError(f"{scenario['name']} :: expected asynchronous run")
            elif text.startswith("the trace contains"):
                needle = quoted_value(step, text[len("the trace contains") :])
                if needle not in state["trace"]:
                    raise AssertionError(f"{scenario['name']} :: trace missing {needle!r}")
            elif text.startswith("the REPL output contains"):
                needle = quoted_value(step, text[len("the REPL output contains") :])
                if needle not in state["repl_output"]:
                    raise AssertionError(f"{scenario['name']} :: REPL output missing {needle!r}")
            elif text == "completions are empty":
                if state["completions"] != []:
                    raise AssertionError(f"{scenario['name']} :: expected no completions")
            elif text.startswith("completions include"):
                needle = quoted_value(step, text[len("completions include") :])
                if needle not in (state["completions"] or []):
                    raise AssertionError(f"{scenario['name']} :: missing completion {needle!r}")
            elif re.match(r"^there are more than \d+ tokens$", text):
                n = int(re.match(r"^there are more than (\d+) tokens$", text).group(1))
                if len(state["tokens"]) <= n:
                    raise AssertionError(
                        f"{scenario['name']} :: expected >{n} tokens, got {len(state['tokens'])}"
                    )
            elif text.startswith("the token types include"):
                needle = quoted_value(step, text[len("the token types include") :])
                if not any(t["type"] == needle for t in state["tokens"]):
                    raise AssertionError(f"{scenario['name']} :: token type {needle!r} missing")
            elif text.startswith("the token values include"):
                needle = quoted_value(step, text[len("the token values include") :])
                if not any(t["value"] == needle for t in state["tokens"]):
                    raise AssertionError(f"{scenario['name']} :: token value {needle!r} missing")
            elif re.match(r'^the token ".*" is at column \d+$', text):
                m = re.match(r'^the token ("(?:\\.|[^"])*") is at column (\d+)$', text)
                value = json.loads(m.group(1))
                col = int(m.group(2))
                tok = next((t for t in state["tokens"] if t["value"] == value), None)
                if tok is None:
                    raise AssertionError(f"{scenario['name']} :: token {value!r} not found")
                if tok["column"] != col:
                    raise AssertionError(f"{scenario['name']} :: token column expected {col}, got {tok['column']}")
            elif text.startswith("the host result is"):
                expected = quoted_value(step, text[len("the host result is") :])
                if str(state["host_result"]) != expected:
                    raise AssertionError(
                        f"{scenario['name']} :: host result expected {expected!r}, got {str(state['host_result'])!r}"
                    )
            elif text.startswith("the host variable "):
                m = re.match(r'^the host variable "([^"]+)" is "([^"]*)"$', text)
                if not m:
                    raise AssertionError(f"Malformed host variable step: {text}")
                actual = str(make_program_runtime(state).get_variable(m.group(1)))
                if actual != m.group(2):
                    raise AssertionError(f"{scenario['name']} :: host variable expected {m.group(2)!r}, got {actual!r}")
            elif text.startswith("the shell error source contains"):
                needle = quoted_value(step, text[len("the shell error source contains") :])
                if state["error"] is None:
                    raise AssertionError(f"{scenario['name']} :: expected shell error")
                source = getattr(state["error"], "prose_source", "") or getattr(
                    state["error"], "proseSource", ""
                )
                if needle not in source:
                    raise AssertionError(f"{scenario['name']} :: shell error source missing {needle!r}")
            elif text.startswith("the file "):
                m = re.match(r'^the file "([^"]+)" contains "((?:\\.|[^"])*)"$', text)
                if not m:
                    raise AssertionError(f"Malformed file content step: {text}")
                target = os.path.join(state["temp_dir"] or os.getcwd(), m.group(1))
                content = Path(target).read_text(encoding="utf-8")
                needle = json.loads('"' + m.group(2) + '"')
                if needle not in content:
                    raise AssertionError(f"{scenario['name']} :: file {m.group(1)} missing {needle!r}")
            elif text == "the process working directory is unchanged":
                if os.getcwd() != state["orig_cwd"]:
                    raise AssertionError(f"{scenario['name']} :: process cwd changed")
            elif text == "the runtime version matches its package metadata":
                pyproject = Path(__file__).resolve().parents[1] / "pyproject.toml"
                m = re.search(r'^version\s*=\s*"([^"]+)"', pyproject.read_text(encoding="utf-8"), re.M)
                if not m or m.group(1) != VERSION:
                    raise AssertionError(f"{scenario['name']} :: Python version metadata mismatch")
            elif text.startswith("the error message does not contain"):
                needle = quoted_value(step, text[len("the error message does not contain") :])
                if state["error"] is None:
                    raise AssertionError(f"{scenario['name']} :: expected an error")
                message = getattr(state["error"], "message", None) or str(state["error"])
                if needle in message:
                    raise AssertionError(
                        f"{scenario['name']} :: error message unexpectedly contained {needle!r}"
                    )
            elif text == "it fails":
                if state["error"] is None:
                    raise AssertionError(f"{scenario['name']} :: expected the program to fail")
            elif text.startswith("it fails with"):
                m = re.match(
                    r'^it fails with\s+"([^"]+)"(?:\s+containing\s+"((?:\\.|[^"])*)")?$', text
                )
                if not m:
                    raise AssertionError(f"Malformed error assertion: {text}")
                expected_name = m.group(1)
                expected_substring = None
                if m.group(2) is not None:
                    expected_substring = json.loads('"' + m.group(2) + '"')
                if state["error"] is None:
                    raise AssertionError(
                        f"{scenario['name']} :: expected failure {expected_name}, but the program succeeded"
                    )
                exc = state["error"]
                actual_name = getattr(exc, "name", type(exc).__name__)
                if actual_name != expected_name:
                    raise AssertionError(
                        f"{scenario['name']} :: error name expected {expected_name}, got {actual_name}: {exc}"
                    )
                if expected_substring is not None:
                    message = getattr(exc, "message", None) or str(exc)
                    if expected_substring not in message:
                        raise AssertionError(
                            f"{scenario['name']} :: expected error message to contain {expected_substring!r}, got {message!r}"
                        )
            elif text == "it succeeds":
                if state["error"] is not None:
                    raise state["error"]
            else:
                raise AssertionError(f"Unknown BDD step: {step['keyword']} {text}")
    finally:
        if state["temp_dir"]:
            shutil.rmtree(state["temp_dir"], ignore_errors=True)


class BddFeatureTests(unittest.TestCase):
    pass


def _make_test(scenario):
    def test(self):
        asyncio.run(run_scenario(scenario))

    return test


def _install_tests():
    for feature in load_features():
        for index, scenario in enumerate(feature["scenarios"]):
            safe_feature = re.sub(r"\W+", "_", feature["name"]).strip("_")[:40]
            safe_scenario = re.sub(r"\W+", "_", scenario["name"]).strip("_")[:60]
            method_name = f"test_{safe_feature}_{index:03d}_{safe_scenario}"
            setattr(BddFeatureTests, method_name, _make_test(scenario))


_install_tests()


if __name__ == "__main__":
    unittest.main()
