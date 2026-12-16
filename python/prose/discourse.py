"""Anaphora and entity-graph tracking."""

import os
import re

from .errors import CoreferenceError
from .values import DictionaryValue, EntityValue, ListValue, NumberValue, TextValue


class DiscourseState:
    def __init__(self):
        self.clock = 0
        self.it = None
        self.those = None
        self.others = ListValue()
        self.named_lists = {}
        self.verb_results = {}
        self.there = None
        self.last_number = None
        self.entities = []
        self.entity_index = {}
        self.max_entities = 10000
        self.loop_item = None
        self.last = None

    def tick(self):
        self.clock += 1
        return self.clock

    def mention_scalar(self, value):
        if not value:
            return
        self.last = value
        if isinstance(value, (NumberValue, TextValue, EntityValue, DictionaryValue, ListValue)):
            self.it = value
            if isinstance(value, NumberValue):
                self.last_number = value

    def mention_collection(self, lst):
        if not isinstance(lst, ListValue):
            return
        self.those = lst
        self.last = lst
        self.it = lst

    def name_collection(self, name, lst):
        if not isinstance(lst, ListValue) or not name:
            return
        self.named_lists[str(name)] = lst
        self.mention_collection(lst)
        for item in lst.items:
            if isinstance(item, (DictionaryValue, EntityValue)):
                self.register_entity(item)

    def mention_path(self, path_str):
        if path_str is None or path_str == "":
            return
        self.there = TextValue(str(path_str))

    def register_entity(self, value, var_name=None):
        if not isinstance(value, (DictionaryValue, EntityValue)):
            return None
        existing = self.entity_index.get(id(value))
        gen = self.tick()
        self.it = value
        if existing:
            existing["gen"] = gen
            if var_name:
                existing["var_name"] = var_name
                existing["aliases"].add(var_name)
            return existing
        aliases = set()
        if var_name:
            aliases.add(var_name)
        if isinstance(value, EntityValue) and value.name:
            aliases.add(value.name)
        rec = {"value": value, "gen": gen, "aliases": aliases, "var_name": var_name}
        self.entities.append(rec)
        self.entity_index[id(value)] = rec
        self._prune_entities()
        return rec

    def entity_for(self, value):
        return self.entity_index.get(id(value))

    def _prune_entities(self):
        while len(self.entities) > self.max_entities:
            oldest = min(range(len(self.entities)), key=lambda i: self.entities[i]["gen"])
            rec = self.entities.pop(oldest)
            self.entity_index.pop(id(rec["value"]), None)

    def alias(self, phrase, value):
        key = normalize_phrase(phrase)
        rec = self.entity_for(value)
        if not rec:
            rec = self.register_entity(value, None)
        if rec:
            rec["aliases"].add(key)
        return rec

    def remember_verb_result(self, verb_name, value):
        from .values import NULL

        if not value or value is NULL:
            return
        keys = verb_result_keys(verb_name)
        for k in keys:
            self.verb_results[k] = value
        if isinstance(value, ListValue):
            for k in keys:
                self.named_lists[k] = value
            self.mention_collection(value)
        self.mention_scalar(value)
        if isinstance(value, (DictionaryValue, EntityValue)):
            rec = self.register_entity(value)
            if rec:
                for k in keys:
                    rec["aliases"].add(k)

    def resolve_anaphor(self, kind, line=0, column=0, cwd=None):
        k = kind.lower()
        if k == "it":
            if self.loop_item:
                return self.loop_item
            if self.it:
                return self.it
            raise CoreferenceError('Nothing for "it" to refer to', line, column)
        if k == "there":
            if self.there:
                return self.there
            raise CoreferenceError('Nothing for "there" to refer to', line, column)
        if k == "here":
            return TextValue(cwd or os.getcwd())
        if k == "those":
            if self.those:
                return self.those
            raise CoreferenceError('Nothing for "those" to refer to', line, column)
        if k == "others":
            return self.others
        if k == "number":
            if self.last_number:
                return self.last_number
            raise CoreferenceError("No number has been mentioned yet", line, column)
        return None

    def resolve_phrase(self, words, line=0, column=0):
        filtered = [w for w in words if w and w.lower() not in ("the", "a", "an")]
        if not filtered:
            raise CoreferenceError("Empty coreference phrase", line, column)
        ordinal, rest = split_ordinal(filtered)
        match_words = rest if rest else filtered
        phrase = normalize_phrase(" ".join(match_words))
        content = strip_result_nouns(match_words)
        if ordinal is not None and not rest:
            lst = (
                self.those
                if isinstance(self.those, ListValue)
                else self.last if isinstance(self.last, ListValue) else None
            )
            if lst and lst.items:
                return pick_from_list(lst, ordinal, filtered, line, column)
        if content:
            named_list = lookup_named_list(self.named_lists, " ".join(content))
            if named_list and named_list.items and ordinal is not None:
                return pick_from_list(named_list, ordinal, filtered, line, column)
            named = lookup_verb_result(self.verb_results, content)
            if named is not None:
                if ordinal is not None and isinstance(named, ListValue):
                    return pick_from_list(named, ordinal, filtered, line, column)
                return named
            if named_list and ordinal is None:
                return named_list
        alias_hits = [e for e in self.entities if phrase in e["aliases"]]
        if alias_hits:
            return pick_hits(alias_hits, ordinal, filtered, line, column)
        hits = [e for e in self.entities if phrase_matches(e, rest if rest else filtered)]
        if not hits:
            raise CoreferenceError(f'Cannot resolve "the {" ".join(filtered)}"', line, column)
        return pick_hits(hits, ordinal, filtered, line, column)


ORDINALS = {
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5,
    "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10,
    "eleventh": 11, "twelfth": 12, "last": -1,
}


def parse_ordinal(word):
    if not word:
        return None
    w = str(word).lower()
    if w in ORDINALS:
        return ORDINALS[w]
    m = re.match(r"^(\d+)(st|nd|rd|th)$", w)
    if m:
        n = int(m.group(1))
        return n if n > 0 else None
    return None


def split_ordinal(words):
    ordinal = None
    rest = []
    for word in words:
        value = parse_ordinal(word)
        if value is not None and ordinal is None:
            ordinal = value
        else:
            rest.append(word)
    return ordinal, rest


RESULT_NOUNS = {
    "value", "values", "result", "results", "item", "items",
    "output", "outputs", "one", "ones",
}

IRREGULAR_PARTICIPLES = {
    "split": "split", "keep": "kept", "write": "written", "read": "read",
    "make": "made", "run": "run", "set": "set", "put": "put", "cut": "cut",
    "find": "found", "get": "got", "give": "given", "take": "taken",
    "see": "seen", "do": "done", "go": "gone", "say": "said", "send": "sent",
    "leave": "left", "build": "built", "catch": "caught", "teach": "taught",
    "think": "thought", "bring": "brought", "buy": "bought",
}


def strip_result_nouns(words):
    out = [w for w in words if str(w).lower() not in RESULT_NOUNS]
    return out if out else words


def doubles_final_consonant(s):
    return bool(re.search(r"[^aeiou][aeiou][bcdfghjklmnpqrstvz]$", s))


def regular_past(stem):
    s = str(stem).lower()
    if s.endswith("e"):
        return s + "d"
    if len(s) > 1 and s.endswith("y") and s[-2] not in "aeiou":
        return s[:-1] + "ied"
    if doubles_final_consonant(s):
        return s + s[-1] + "ed"
    return s + "ed"


def gerund(stem):
    s = str(stem).lower()
    if s.endswith("ie"):
        return s[:-2] + "ying"
    if s.endswith("e") and not s.endswith("ee") and s != "be":
        return s[:-1] + "ing"
    if doubles_final_consonant(s):
        return s + s[-1] + "ing"
    return s + "ing"


def pluralize(n):
    if n.endswith("s"):
        return n
    if len(n) > 1 and n.endswith("y") and n[-2] not in "aeiou":
        return n[:-1] + "ies"
    return n + "s"


def singularize(n):
    if n.endswith("ies") and len(n) > 3:
        return n[:-3] + "y"
    if n.endswith("ses") and len(n) > 3:
        return n[:-2]
    if n.endswith("s") and len(n) > 1:
        return n[:-1]
    return n


def verb_result_keys(verb_name):
    stem = str(verb_name).lower()
    keys = [stem, regular_past(stem), gerund(stem), pluralize(stem)]
    if stem in IRREGULAR_PARTICIPLES:
        keys.append(IRREGULAR_PARTICIPLES[stem])
    return list(dict.fromkeys(keys))


def lookup_verb_result(verb_results, words):
    n = " ".join(str(w).lower() for w in words)
    if n in verb_results:
        return verb_results[n]
    stripped = " ".join(str(w).lower() for w in strip_result_nouns(words))
    if stripped in verb_results:
        return verb_results[stripped]
    for c in (stripped, pluralize(stripped), singularize(stripped)):
        if c in verb_results:
            return verb_results[c]
    return None


def lookup_named_list(named_lists, noun):
    n = str(noun).strip()
    words = [w for w in re.split(r"\s+", n) if w]
    stripped = " ".join(strip_result_nouns(words))
    bases = list(dict.fromkeys([b for b in (n, stripped) if b]))
    for b in bases:
        for c in (b, pluralize(b), singularize(b)):
            lst = named_lists.get(c)
            if isinstance(lst, ListValue):
                return lst
    return None


def pick_from_list(lst, ordinal, words, line, column):
    items = lst.items
    if ordinal == -1:
        if not items:
            raise CoreferenceError(
                f'Cannot resolve "the {" ".join(words)}": the list is empty', line, column
            )
        return items[-1]
    idx = ordinal - 1
    if idx < 0 or idx >= len(items):
        raise CoreferenceError(
            f'Cannot resolve "the {" ".join(words)}": need item {ordinal}, the list has {len(items)}',
            line, column,
        )
    return items[idx]


def pick_hits(hits, ordinal, words, line, column):
    if ordinal is not None:
        ordered = sorted(hits, key=lambda h: h["gen"])
        if ordinal == -1:
            return ordered[-1]["value"]
        idx = ordinal - 1
        if idx < 0 or idx >= len(ordered):
            plural = "" if ordinal == 1 else "es"
            raise CoreferenceError(
                f'Cannot resolve "the {" ".join(words)}": need {ordinal} match{plural}, found {len(ordered)}',
                line, column,
            )
        return ordered[idx]["value"]
    return pick_recent(hits, words, line, column)


def pick_recent(hits, words, line, column):
    max_gen = max(h["gen"] for h in hits)
    top = [h for h in hits if h["gen"] == max_gen]
    if len(top) > 1:
        raise CoreferenceError(
            f'Ambiguous "the {" ".join(words)}": {len(top)} equally recent matches', line, column
        )
    return top[0]["value"]


def normalize_phrase(s):
    return re.sub(r"\s+", " ", str(s).strip())


def value_to_plain(v):
    if not v:
        return ""
    if isinstance(v, NumberValue):
        return str(v.value)
    if isinstance(v, TextValue):
        return v.value
    return str(v)


def field_map(value):
    m = {}
    if isinstance(value, DictionaryValue):
        for k, v in value.entries.items():
            m[k] = value_to_plain(v)
    if isinstance(value, EntityValue):
        m["type"] = value.blueprint or ""
        m["name"] = value.name or ""
        for k, v in value.properties.items():
            m[k] = value_to_plain(v)
    return m


def phrase_matches(rec, words):
    fields = field_map(rec["value"])
    value = rec["value"]
    type_ = fields.get("type") or (value.blueprint if isinstance(value, EntityValue) else "")
    alias_text = " ".join(rec["aliases"])
    alias_parts = re.split(r"\s+", alias_text)
    for w in words:
        wl = w.lower()
        ok = False
        if type_ == w:
            ok = True
        if w in alias_parts:
            ok = True
        if rec["var_name"] and rec["var_name"] == w:
            ok = True
        for val in fields.values():
            if str(val).lower() == wl:
                ok = True
        if not ok:
            return False
    return True


def get_property(value, prop_name):
    if value is None:
        return None
    if isinstance(value, EntityValue):
        return value.get(prop_name)
    if isinstance(value, DictionaryValue):
        return value.get(prop_name)
    return None


def set_property(value, prop_name, val):
    if isinstance(value, EntityValue):
        value.set(prop_name, val)
        return True
    if isinstance(value, DictionaryValue):
        value.set(prop_name, val)
        return True
    return False
