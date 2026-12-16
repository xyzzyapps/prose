"""File runner and REPL support for the Python runtime."""

import asyncio
import inspect
import os

from .host import Runtime
from .errors import ProseError


class Shell:
    def __init__(self):
        self.runtime = Runtime()
        self.env = self.runtime.env
        self.interpreter = self.runtime.interpreter
        self.work_dir = self.env.get_cwd()
        self.history = []
        self.last_output = ""

    async def run_file(self, file_path):
        resolved = os.path.abspath(os.path.join(self.work_dir, file_path))
        if not os.path.exists(resolved):
            raise FileNotFoundError(f"File not found: {resolved}")
        with open(resolved, "r", encoding="utf-8") as fh:
            source = fh.read()
        self.work_dir = os.path.dirname(resolved)
        try:
            program = self.runtime.parse(source, resolved)
            result = self.interpreter.interpret(program)
            if inspect.isawaitable(result):
                result = await result
            self.last_output = result.output or ""
            return self.last_output
        except ProseError as exc:
            exc.prose_source = source
            raise
        except Exception as exc:
            try:
                exc.prose_source = source
            except Exception:
                pass
            raise

    async def execute_code(self, code, filename="<repl>"):
        program = self.runtime.parse(code, filename)
        result = self.interpreter.interpret(program)
        if inspect.isawaitable(result):
            result = await result
        self.last_output = result.output or ""
        if self.last_output:
            for line in self.last_output.split("\n"):
                print("  " + line)
        return self.last_output

    def _cmd_show_env(self):
        print("Working dir:", self.work_dir)
        print("Variables:", len(self.env.variables))
        print("Verbs:", len(self.env.verbs))


def run_file_sync(file_path):
    return asyncio.run(Shell().run_file(file_path))
