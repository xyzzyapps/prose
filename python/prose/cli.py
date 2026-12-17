"""Command-line interface for the Python Prose runtime."""

import asyncio
import os
import sys

from .errors import ProseError
from .host import Runtime

VERSION = "3.0.0"


def print_help():
    print(
        f"""
Prose v{VERSION} (Python runtime)
A programming language that reads like English.

Usage:
  python -m prose                  Start the interactive REPL
  python -m prose <file.prose>     Run a Prose file
  python -m prose --debug <file>   Trace each statement to stderr
  python -m prose --run <file>     Run a file explicitly
  python -m prose --help, -h       Show this help
  python -m prose --version, -v    Show version
""".strip()
    )


def run_file(path, debug=False, runtime=None):
    if not os.path.exists(path):
        raise FileNotFoundError(f"File not found: {path}")
    runtime = runtime or Runtime()
    if debug:
        runtime.interpreter.debug = True
    with open(path, "r", encoding="utf-8") as fh:
        source = fh.read()
    result = asyncio.run(runtime.run_async(source, path))
    if result.output:
        for line in result.output.split("\n"):
            print(line)
    return result


def repl():
    runtime = Runtime()
    print(f"Prose v{VERSION} (Python runtime). Type .exit to leave.")
    while True:
        try:
            line = input("prose> ")
        except EOFError:
            break
        except KeyboardInterrupt:
            print()
            continue
        trimmed = line.strip()
        if not trimmed:
            continue
        if trimmed in (".exit", ".quit", ".q"):
            break
        if trimmed == ".help":
            print("Commands: .help .exit .run <file> .load <file> .vars .verbs .reset .pwd")
            continue
        if trimmed == ".vars":
            for name, value in runtime.env.variables.items():
                print(f"{name} ({value.type_name()}) = {value}")
            continue
        if trimmed == ".verbs":
            for name, definitions in runtime.env.verbs.items():
                for definition in definitions:
                    kind = "native" if definition.native else "user"
                    print(f"{name} ({kind})")
            continue
        if trimmed == ".pwd":
            print(runtime.env.get_cwd())
            continue
        if trimmed == ".reset":
            runtime = Runtime()
            print("Environment reset.")
            continue
        if trimmed.startswith(".run ") or trimmed.startswith(".load "):
            _, _, file_path = trimmed.partition(" ")
            target = os.path.abspath(os.path.join(runtime.env.get_cwd(), file_path.strip()))
            try:
                run_file(target, runtime=runtime)
            except Exception as exc:
                print(f"Error: {exc}")
            continue
        try:
            result = runtime.run(trimmed + "\n")
            if hasattr(result, "__await__"):
                result = asyncio.run(result)
            if result.output:
                print(result.output)
        except Exception as exc:
            print(f"Error: {exc}")


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    if not args:
        repl()
        return 0
    first = args[0]
    if first in ("--help", "-h"):
        print_help()
        return 0
    if first in ("--version", "-v"):
        print(f"Prose v{VERSION}")
        return 0
    if first == "--repl":
        repl()
        return 0
    debug = False
    if first == "--debug":
        if len(args) < 2:
            print("Error: --debug requires a file argument", file=sys.stderr)
            return 1
        debug = True
        path = args[1]
    elif first == "--run":
        if len(args) < 2:
            print("Error: --run requires a file argument", file=sys.stderr)
            return 1
        path = args[1]
    else:
        path = first
    if not path.endswith(".prose") and os.path.exists(path + ".prose"):
        path = path + ".prose"
    try:
        run_file(os.path.abspath(path), debug=debug)
        return 0
    except ProseError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
