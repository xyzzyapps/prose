"""Lexical scope management for Prose."""

import os
import re

from .discourse import DiscourseState
from .errors import NameError


class VerbDefinition:
    def __init__(self, name, params, body, closure):
        self.name = name
        self.params = list(params)
        self.body = body
        self.closure = closure
        self.slots = None
        self.native = False
        self.maps_over_list = False
        self.execute = None
        self.is_async = False
        self.is_worker = False
        self.loose_slots = False
        self.host = False


class Environment:
    def __init__(self, parent=None):
        self.parent = parent
        self.variables = {}
        self.verbs = {}
        self.watchers = []
        self.discourse = None if parent else DiscourseState()
        self.working_directory = None if parent else os.getcwd()
        self.limits = parent.limits if parent else {"steps": None}
        self.runtime = None if parent else {
            "events": {},
            "main_context": None,
            "is_worker": False,
            "on_main_thread": None,
        }

    def spend_step(self):
        limits = self.limits
        if limits["steps"] is None:
            return True
        limits["steps"] -= 1
        return limits["steps"] >= 0

    def get_cwd(self):
        return self.root().working_directory

    def set_cwd(self, directory):
        self.root().working_directory = directory

    def get_discourse(self):
        return self.root().discourse

    def lookup(self, name):
        if name in self.variables:
            return self.variables[name]
        if self.parent:
            return self.parent.lookup(name)
        return None

    def set(self, name, value, create_in_current=False):
        if create_in_current:
            self.variables[name] = value
            return
        scope = self
        while scope:
            if name in scope.variables:
                scope.variables[name] = value
                return
            scope = scope.parent
        self.variables[name] = value

    def define(self, name, value):
        if verb_key(name) in self.verbs:
            raise NameError(f'"{name}" is already a function in this scope')
        self.variables[name] = value

    def define_verb(self, verb_name, definition):
        """Register a verb definition.

        User definitions with the same slot-type signature replace that
        overload; new signatures extend the overload set. Native/host
        definitions replace all existing overloads for the name, and the first
        user definition replaces a built-in or host definition of the name.
        """
        if verb_name in self.variables:
            raise NameError(f'"{verb_name}" is already a variable in this scope')
        key = verb_key(verb_name)
        existing = self.verbs.get(key, [])
        if definition.native:
            self.verbs[key] = [definition]
            return
        user_defs = [candidate for candidate in existing if not candidate.native]
        if not user_defs:
            self.verbs[key] = [definition]
            return
        signature = verb_signature_key(definition)
        for idx, candidate in enumerate(user_defs):
            if verb_signature_key(candidate) == signature:
                user_defs[idx] = definition
                break
        else:
            user_defs.append(definition)
        self.verbs[key] = user_defs

    def lookup_verb_defs(self, verb_name):
        """Return all overloads of a verb from the nearest defining scope."""
        key = verb_key(verb_name)
        if key in self.verbs:
            return self.verbs[key]
        if self.parent:
            return self.parent.lookup_verb_defs(verb_name)
        return None

    def lookup_verb(self, verb_name):
        """Return a representative verb definition, or None."""
        definitions = self.lookup_verb_defs(verb_name)
        if definitions:
            return definitions[0]
        return None

    def add_watcher(self, watcher):
        self.watchers.append(watcher)

    def fire_watchers(self, entity_name, property_name, entity, new_value, interpreter):
        for watcher in self.root().watchers:
            if watcher.entity_name == entity_name and (
                watcher.property_name is None or watcher.property_name == property_name
            ):
                try:
                    watcher.callback(entity, interpreter)
                except Exception as exc:
                    print(f"Watcher error on {entity_name}.{property_name}: {exc}")

    def fire_var_watchers(self, var_name, new_value, interpreter):
        for watcher in self.root().watchers:
            if watcher.entity_name == var_name and watcher.property_name is None:
                try:
                    watcher.callback(None, interpreter)
                except Exception as exc:
                    print(f"Watcher error on {var_name}: {exc}")

    def push_scope(self):
        return Environment(self)

    def root(self):
        env = self
        while env.parent:
            env = env.parent
        return env


def verb_key(name):
    return re.sub(r"[_\s]+", "-", str(name or ""))


def verb_signature_key(definition):
    """Overload identity: slot types in declaration order."""
    if isinstance(definition.slots, list):
        return "\0".join(slot["type"] for slot in definition.slots)
    if isinstance(definition.params, list):
        return "\0".join(f"?{param}" for param in definition.params)
    return None
