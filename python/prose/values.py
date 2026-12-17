"""Runtime value types for Prose."""

import math


def normalize_number(value):
    if isinstance(value, bool):
        return 1 if value else 0
    if isinstance(value, (int, float)):
        n = value
    else:
        s = str(value).strip()
        try:
            n = int(s)
        except ValueError:
            n = float(s)
    if isinstance(n, float):
        if math.isnan(n):
            return n
        if math.isinf(n):
            return n
        if n.is_integer() and abs(n) < 1e21:
            return int(n)
    return n


class Value:
    def type_name(self):
        return "value"

    def is_truthy(self):
        return True

    def __str__(self):
        return "<value>"


class NumberValue(Value):
    def __init__(self, value):
        self.value = normalize_number(value)

    def type_name(self):
        return "number"

    def __str__(self):
        n = self.value
        if isinstance(n, float):
            if math.isnan(n):
                return "NaN"
            if math.isinf(n):
                return "Infinity" if n > 0 else "-Infinity"
            if n.is_integer() and abs(n) < 1e21:
                return str(int(n))
        return str(n)

    def is_truthy(self):
        return self.value != 0


class TextValue(Value):
    def __init__(self, value):
        self.value = str(value)

    def type_name(self):
        return "text"

    def __str__(self):
        return self.value

    def is_truthy(self):
        return len(self.value) > 0


class EntityValue(Value):
    def __init__(self, blueprint, name, properties=None):
        self.blueprint = blueprint
        self.name = name
        self.properties = dict(properties or {})

    def type_name(self):
        return self.blueprint

    def get(self, prop_name):
        return self.properties.get(prop_name)

    def set(self, prop_name, value):
        self.properties[prop_name] = value

    def __str__(self):
        props = ", ".join(f"{k}: {v}" for k, v in self.properties.items())
        return f"{self.blueprint}({self.name}){{{props}}}"

    def is_truthy(self):
        return True


class ListValue(Value):
    def __init__(self, items=None):
        self.items = list(items or [])

    def type_name(self):
        return "list"

    def __str__(self):
        return "[" + ", ".join(str(i) for i in self.items) + "]"

    def is_truthy(self):
        return len(self.items) > 0

    def push(self, item):
        self.items.append(item)

    @property
    def length(self):
        return len(self.items)


class DictionaryValue(Value):
    def __init__(self, entries=None):
        self.entries = dict(entries or {})

    def type_name(self):
        return "dictionary"

    def set(self, key, value):
        self.entries[str(key)] = value

    def get(self, key):
        return self.entries.get(str(key))

    def has(self, key):
        return str(key) in self.entries

    def __str__(self):
        pairs = ", ".join(f'"{k}" -> {v}' for k, v in self.entries.items())
        return "{" + pairs + "}"

    def is_truthy(self):
        return len(self.entries) > 0


class NullValue(Value):
    def type_name(self):
        return "null"

    def __str__(self):
        return "nothing"

    def is_truthy(self):
        return False


NULL = NullValue()


class ShellResultValue(Value):
    def __init__(self, stdout, stderr, code):
        self.stdout = stdout
        self.stderr = stderr
        self.code = code

    def type_name(self):
        return "shellresult"

    def __str__(self):
        return self.stdout

    def is_truthy(self):
        return self.code == 0


class FunctionValue(Value):
    def __init__(self, name, definition, defs=None):
        self.name = name
        self.def_ = definition
        self.defs = list(defs) if defs else None

    def type_name(self):
        return "function"

    def __str__(self):
        return f"<function {self.name}>"

    def is_truthy(self):
        return True


class TaskValue(Value):
    def __init__(self, task=None, cancel_fn=None, context=None):
        self.task = task
        self.state = "running"
        self.result = None
        self.error = None
        self.handled = False
        self.context = context
        self._cancel_fn = cancel_fn

    def cancel(self):
        if self.state in ("done", "failed", "cancelled"):
            return
        self.state = "cancelled"
        if self._cancel_fn:
            self._cancel_fn()

    def type_name(self):
        return "task"

    def __str__(self):
        return f"<task {self.state}>"

    def is_truthy(self):
        return self.state not in ("cancelled", "failed")


class TimerValue(Value):
    def __init__(self, cancel_fn):
        self.active = True
        self._cancel_fn = cancel_fn

    def cancel(self):
        if not self.active:
            return
        self.active = False
        self._cancel_fn()

    def type_name(self):
        return "timer"

    def __str__(self):
        return "<timer active>" if self.active else "<timer cancelled>"

    def is_truthy(self):
        return self.active


class SubscriptionValue(Value):
    def __init__(self, cancel_fn):
        self.active = True
        self._cancel_fn = cancel_fn

    def cancel(self):
        if not self.active:
            return
        self.active = False
        self._cancel_fn()

    def type_name(self):
        return "subscription"

    def __str__(self):
        return "<subscription active>" if self.active else "<subscription cancelled>"

    def is_truthy(self):
        return self.active


class ReactiveWatcher:
    def __init__(self, entity_name, property_name, callback):
        self.entity_name = entity_name
        self.property_name = property_name
        self.callback = callback
