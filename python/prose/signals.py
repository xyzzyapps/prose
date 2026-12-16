"""Control-flow signals raised during Prose execution."""


class GotoSignal(Exception):
    def __init__(self, label_name):
        self.label_name = label_name


class ReturnSignal(Exception):
    def __init__(self, value):
        self.value = value


class BreakSignal(Exception):
    pass


class ContinueSignal(Exception):
    pass
