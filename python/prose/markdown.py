"""Decorative GFM markdown/HTML recognition."""

import re

INLINE_HTML_TAGS = {"span", "b", "i", "em", "strong", "mark", "a"}


def is_blockquote_line(trimmed):
    return trimmed.startswith(">")


def fence_open(trimmed):
    m = re.match(r"^(`{3,}|~{3,})", trimmed)
    if not m:
        return None
    run = m.group(1)
    return {"char": run[0], "len": len(run)}


def is_fence_close(trimmed, char, length):
    n = 0
    while n < len(trimmed) and trimmed[n] == char:
        n += 1
    if n < length:
        return False
    return trimmed[n:].strip() == ""


def _table_cells(line):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def is_table_delimiter_line(line):
    trimmed = line.strip()
    if "|" not in trimmed:
        return False
    cells = _table_cells(trimmed)
    if not cells:
        return False
    return all(re.match(r"^:?-+:?$", c) for c in cells)


def is_table_start(header_line, delimiter_line):
    header = header_line.strip()
    if "|" not in header:
        return False
    if not is_table_delimiter_line(delimiter_line):
        return False
    return len(_table_cells(header)) == len(_table_cells(delimiter_line.strip()))


def is_table_row(trimmed):
    return trimmed != "" and "|" in trimmed


def match_html_tag_at(text, pos):
    if pos >= len(text) or text[pos] != "<":
        return -1
    i = pos + 1
    if i < len(text) and text[i] == "/":
        i += 1
    name_start = i
    while i < len(text) and text[i].isalpha():
        i += 1
    if i == name_start:
        return -1
    name = text[name_start:i].lower()
    if name not in INLINE_HTML_TAGS:
        return -1
    if i < len(text) and not re.match(r"[\s/>]", text[i]):
        return -1
    quote = None
    while i < len(text):
        ch = text[i]
        if quote:
            if ch == quote:
                quote = None
        elif ch in ('"', "'"):
            quote = ch
        elif ch == ">":
            return i + 1
        elif ch == "<":
            return -1
        i += 1
    return -1


def _is_markdown_punct(ch):
    return ch != "" and bool(re.match(r"[!-/:-@\[-`{-~]", ch))


def _is_word_char(ch):
    return ch != "" and bool(re.match(r"[A-Za-z0-9_]", ch))


def _is_alpha_num(ch):
    return ch != "" and bool(re.match(r"[A-Za-z0-9]", ch))


def _is_whitespace(ch):
    return ch == "" or bool(re.match(r"\s", ch))


def _protected_mask(text):
    mask = [False] * len(text)
    i = 0
    while i < len(text):
        ch = text[i]
        if ch in ('"', "`"):
            quote = ch
            mask[i] = True
            i += 1
            while i < len(text):
                mask[i] = True
                if text[i] == "\\" and i + 1 < len(text):
                    i += 2
                    if i - 1 < len(text):
                        mask[i - 1] = True
                    continue
                if text[i] == quote:
                    i += 1
                    break
                i += 1
            continue
        i += 1
    return mask


def _find_link_at(text, mask, pos):
    if pos >= len(text) or text[pos] != "[" or mask[pos]:
        return None
    if pos > 0 and _is_word_char(text[pos - 1]):
        return None
    depth = 1
    j = pos + 1
    while j < len(text) and not mask[j]:
        if text[j] == "[":
            depth += 1
        elif text[j] == "]":
            depth -= 1
            if depth == 0:
                break
        j += 1
    if j >= len(text) or depth != 0:
        return None
    if j + 1 >= len(text) or text[j + 1] != "(":
        return None
    paren = 1
    k = j + 2
    quote = None
    while k < len(text):
        ch = text[k]
        if quote:
            if ch == "\\":
                k += 1
            elif ch == quote:
                quote = None
        elif ch in ('"', "'"):
            quote = ch
        elif ch == "(":
            paren += 1
        elif ch == ")":
            paren -= 1
            if paren == 0:
                return {"close_bracket": j, "end": k + 1}
        k += 1
    return None


def _delimiter_flank(text, pos, length):
    before = text[pos - 1] if pos > 0 else ""
    after = text[pos + length] if pos + length < len(text) else ""
    before_ws = _is_whitespace(before)
    after_ws = _is_whitespace(after)
    before_punct = _is_markdown_punct(before)
    after_punct = _is_markdown_punct(after)
    left_flanking = (not after_ws) and ((not after_punct) or before_ws or before_punct)
    right_flanking = (not before_ws) and ((not before_punct) or after_ws or after_punct)
    return {
        "before": before,
        "after": after,
        "left": left_flanking,
        "right": right_flanking,
        "before_punct": before_punct,
        "after_punct": after_punct,
    }


def _can_open_delimiter(text, pos, length, ch):
    f = _delimiter_flank(text, pos, length)
    if not f["left"]:
        return False
    if ch == "_" and not ((not f["right"]) or f["before_punct"]):
        return False
    if f["before"] != "" and _is_alpha_num(f["before"]):
        return False
    return f["after"] != "" and not _is_whitespace(f["after"])


def _can_close_delimiter(text, pos, length, ch):
    f = _delimiter_flank(text, pos, length)
    if not f["right"]:
        return False
    if ch == "_" and not ((not f["left"]) or f["after_punct"]):
        return False
    if f["before"] == "" or _is_whitespace(f["before"]):
        return False
    if f["after"] != "" and _is_alpha_num(f["after"]):
        return False
    return True


def _find_closer(text, ignored, start, char, length):
    j = start
    while j < len(text):
        if ignored(j):
            j += 1
            continue
        if text[j] == char:
            run = 1
            while j + run < len(text) and not ignored(j + run) and text[j + run] == char:
                run += 1
            if run == length and _can_close_delimiter(text, j, length, char):
                return j
            j += run
            continue
        j += 1
    return -1


def _find_opener(text, ignored, pos, char, length):
    j = pos - 1
    while j >= 0:
        if ignored(j):
            j -= 1
            continue
        if text[j] == char:
            start = j
            while start - 1 >= 0 and not ignored(start - 1) and text[start - 1] == char:
                start -= 1
            run = j - start + 1
            if run == length and _can_open_delimiter(text, start, length, char):
                return start
            j = start - 1
            continue
        j -= 1
    return -1


def inline_markdown_ranges(text):
    ranges = []
    if not any(ch in text for ch in "*_~<["):
        return ranges
    protected = _protected_mask(text)
    removed = [False] * len(text)

    def ignored_at(idx):
        return protected[idx] or removed[idx]

    i = 0
    while i < len(text):
        if protected[i] or removed[i]:
            i += 1
            continue
        ch = text[i]
        if ch == "<":
            end = match_html_tag_at(text, i)
            if end > i:
                ranges.append({"start": i, "end": end})
                for k in range(i, end):
                    removed[k] = True
                i = end
                continue
        if ch == "[":
            link = _find_link_at(text, protected, i)
            if link:
                ranges.append({"start": i, "end": i + 1})
                removed[i] = True
                ranges.append({"start": link["close_bracket"], "end": link["end"]})
                for k in range(link["close_bracket"], link["end"]):
                    removed[k] = True
                i += 1
                continue
        if ch in "*_~":
            run = 1
            while i + run < len(text) and not protected[i + run] and text[i + run] == ch:
                run += 1
            if ch == "~" and run < 2:
                i += run
                continue
            paired = False
            if _can_close_delimiter(text, i, run, ch) and (
                _find_opener(text, lambda _idx: False, i, ch, run) != -1
            ):
                paired = True
            elif _can_open_delimiter(text, i, run, ch) and (
                _find_closer(text, lambda _idx: False, i + run, ch, run) != -1
            ):
                paired = True
            if paired:
                ranges.append({"start": i, "end": i + run})
                for k in range(i, i + run):
                    removed[k] = True
                i += run
                continue
            i += run
            continue
        i += 1
    ranges.sort(key=lambda r: r["start"])
    return ranges
