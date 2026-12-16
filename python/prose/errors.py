"""Error types for the Prose runtime."""


class ProseError(Exception):
    """Base error carrying line/column information."""

    def __init__(self, message, line=0, column=0):
        super().__init__(message)
        self.message = message
        self.line = line
        self.column = column
        self.committed = False

    @property
    def name(self):
        return type(self).__name__

    def __str__(self):
        if self.line and self.line > 0:
            return f"Error at line {self.line}, column {self.column}: {self.message}"
        return f"Error: {self.message}"


class SyntaxError(ProseError):
    pass


class RuntimeError(ProseError):
    pass


class NameError(ProseError):
    pass


class TypeError(ProseError):
    pass


class CoreferenceError(ProseError):
    pass


class CancelledError(ProseError):
    def __init__(self, message="Task was cancelled", line=0, column=0):
        super().__init__(message, line, column)


class ThreadAffinityError(ProseError):
    def __init__(self, message="Operation must run on the main thread", line=0, column=0):
        super().__init__(message, line, column)
