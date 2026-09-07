/**
 * lexer/Markdown.js - decorative GFM markdown/HTML recognition.
 *
 * Markdown is ignored at parse time only. These helpers identify markup
 * spans so the Lexer can skip them without rewriting the source captured for
 * REPL display, error context, or tooling.
 */

/** Inline HTML tags that are treated as decorative wrappers. */
const INLINE_HTML_TAGS = new Set(['span', 'b', 'i', 'em', 'strong', 'mark', 'a']);

/** true when a trimmed line is a GFM blockquote. */
export function isBlockquoteLine(trimmed) {
  return trimmed.startsWith('>');
}

/**
 * Detect an opening fenced-code line. GFM allows backticks or tildes.
 * @param {string} trimmed
 * @returns {{char: string, len: number} | null}
 */
export function fenceOpen(trimmed) {
  const m = trimmed.match(/^(`{3,}|~{3,})/);
  if (!m) return null;
  const run = m[1];
  return { char: run[0], len: run.length };
}

/** true when a trimmed line closes a fence of the given character and length. */
export function isFenceClose(trimmed, char, len) {
  let n = 0;
  while (n < trimmed.length && trimmed[n] === char) n++;
  if (n < len) return false;
  return trimmed.slice(n).trim() === '';
}

/** Cells of a markdown table row. */
function tableCells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

/** true when line is a table delimiter row such as `| --- | :---: |`. */
export function isTableDelimiterLine(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = tableCells(trimmed);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-+:?$/.test(c));
}

/** true when the pair of lines starts a GFM table. */
export function isTableStart(headerLine, delimiterLine) {
  const header = headerLine.trim();
  if (!header.includes('|')) return false;
  if (!isTableDelimiterLine(delimiterLine)) return false;
  const headerCells = tableCells(header);
  const delimiterCells = tableCells(delimiterLine.trim());
  return headerCells.length === delimiterCells.length;
}

/** true when a trimmed line can continue a table body. */
export function isTableRow(trimmed) {
  return trimmed !== '' && trimmed.includes('|');
}

/** end offset of a whitelisted inline HTML tag starting at pos, or -1. */
export function matchHtmlTagAt(text, pos) {
  if (text[pos] !== '<') return -1;
  let i = pos + 1;
  if (text[i] === '/') i++;
  const nameStart = i;
  while (i < text.length && /[A-Za-z]/.test(text[i])) i++;
  if (i === nameStart) return -1;
  const name = text.slice(nameStart, i).toLowerCase();
  if (!INLINE_HTML_TAGS.has(name)) return -1;
  if (i < text.length && !/[\s/>]/.test(text[i])) return -1;

  let quote = null;
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i + 1;
    } else if (ch === '<') {
      return -1;
    }
    i++;
  }
  return -1;
}

/** true for ASCII markdown punctuation used in flanking checks. */
function isMarkdownPunct(ch) {
  return ch !== '' && /[!-/:-@[-`{-~]/.test(ch);
}

function isWordChar(ch) {
  return ch !== '' && /[A-Za-z0-9_]/.test(ch);
}

function isAlphaNum(ch) {
  return ch !== '' && /[A-Za-z0-9]/.test(ch);
}

function isWhitespace(ch) {
  return ch === '' || /\s/.test(ch);
}

/**
 * Protected ranges cover double-quoted strings and backtick commands so
 * markdown markers inside them stay literal.
 */
function protectedMask(text) {
  const mask = new Array(text.length).fill(false);
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === '`') {
      const quote = ch;
      mask[i] = true;
      i++;
      while (i < text.length) {
        mask[i] = true;
        if (text[i] === '\\' && i + 1 < text.length) {
          i += 2;
          if (i - 1 < text.length) mask[i - 1] = true;
          continue;
        }
        if (text[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    i++;
  }
  return mask;
}

/**
 * find a link `[text](url)` starting at pos. Returns the index of the `]`
 * and the index after the closing `)`, or null.
 */
function findLinkAt(text, mask, pos) {
  if (text[pos] !== '[' || mask[pos]) return null;
  if (pos > 0 && isWordChar(text[pos - 1])) return null;
  let depth = 1;
  let j = pos + 1;
  while (j < text.length && !mask[j]) {
    if (text[j] === '[') depth++;
    else if (text[j] === ']') {
      depth--;
      if (depth === 0) break;
    }
    j++;
  }
  if (j >= text.length || depth !== 0) return null;
  if (text[j + 1] !== '(') return null;
  let paren = 1;
  let k = j + 2;
  let quote = null;
  while (k < text.length) {
    const ch = text[k];
    if (quote) {
      if (ch === '\\') k++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      paren++;
    } else if (ch === ')') {
      paren--;
      if (paren === 0) return { closeBracket: j, end: k + 1 };
    }
    k++;
  }
  return null;
}

function delimiterFlank(text, pos, len) {
  const before = pos > 0 ? text[pos - 1] : '';
  const after = pos + len < text.length ? text[pos + len] : '';
  const beforeWs = isWhitespace(before);
  const afterWs = isWhitespace(after);
  const beforePunct = isMarkdownPunct(before);
  const afterPunct = isMarkdownPunct(after);
  const leftFlanking = !afterWs && (!afterPunct || beforeWs || beforePunct);
  const rightFlanking = !beforeWs && (!beforePunct || afterWs || afterPunct);
  return { before, after, leftFlanking, rightFlanking, beforePunct, afterPunct };
}

function canOpenDelimiter(text, pos, len, ch) {
  const { before, after, leftFlanking, rightFlanking, beforePunct } = delimiterFlank(
    text,
    pos,
    len
  );
  if (!leftFlanking) return false;
  if (ch === '_' && !(!rightFlanking || beforePunct)) return false;
  if (before !== '' && isAlphaNum(before)) return false;
  return after !== '' && !isWhitespace(after);
}

function canCloseDelimiter(text, pos, len, ch) {
  const { before, after, leftFlanking, rightFlanking, afterPunct } = delimiterFlank(text, pos, len);
  if (!rightFlanking) return false;
  if (ch === '_' && !(!leftFlanking || afterPunct)) return false;
  if (before === '' || isWhitespace(before)) return false;
  if (after !== '' && isAlphaNum(after)) return false;
  return true;
}

function findCloser(text, ignored, start, char, len) {
  let j = start;
  while (j < text.length) {
    if (ignored[j]) {
      j++;
      continue;
    }
    if (text[j] === char) {
      let run = 1;
      while (j + run < text.length && !ignored[j + run] && text[j + run] === char) {
        run++;
      }
      if (run === len && canCloseDelimiter(text, j, len, char)) return j;
      j += run;
      continue;
    }
    j++;
  }
  return -1;
}

function findOpener(text, ignored, pos, char, len) {
  let j = pos - 1;
  while (j >= 0) {
    if (ignored[j]) {
      j--;
      continue;
    }
    if (text[j] === char) {
      let start = j;
      while (start - 1 >= 0 && !ignored[start - 1] && text[start - 1] === char) {
        start--;
      }
      const run = j - start + 1;
      if (run === len && canOpenDelimiter(text, start, len, char)) return start;
      j = start - 1;
      continue;
    }
    j--;
  }
  return -1;
}

/**
 * Ranges in a single source line that are decorative markdown/HTML and
 * should be skipped by the parser. Ranges are sorted and non-overlapping.
 * @param {string} text
 * @returns {{start: number, end: number}[]}
 */
export function inlineMarkdownRanges(text) {
  const ranges = [];
  if (
    !text.includes('*') &&
    !text.includes('_') &&
    !text.includes('~') &&
    !text.includes('<') &&
    !text.includes('[')
  ) {
    return ranges;
  }
  const protectedMap = protectedMask(text);
  const removed = new Array(text.length).fill(false);
  const ignoredAt = (idx) => protectedMap[idx] || removed[idx];

  let i = 0;
  while (i < text.length) {
    if (protectedMap[i] || removed[i]) {
      i++;
      continue;
    }
    const ch = text[i];

    if (ch === '<') {
      const end = matchHtmlTagAt(text, i);
      if (end > i) {
        ranges.push({ start: i, end });
        for (let k = i; k < end; k++) removed[k] = true;
        i = end;
        continue;
      }
    }

    if (ch === '[') {
      const link = findLinkAt(text, protectedMap, i);
      if (link) {
        ranges.push({ start: i, end: i + 1 });
        removed[i] = true;
        ranges.push({ start: link.closeBracket, end: link.end });
        for (let k = link.closeBracket; k < link.end; k++) removed[k] = true;
        i++;
        continue;
      }
    }

    if (ch === '*' || ch === '_' || ch === '~') {
      let run = 1;
      while (i + run < text.length && !protectedMap[i + run] && text[i + run] === ch) {
        run++;
      }
      if (ch === '~' && run < 2) {
        i += run;
        continue;
      }
      let paired = false;
      if (canCloseDelimiter(text, i, run, ch) && findOpener(text, ignoredAt, i, ch, run) !== -1) {
        paired = true;
      } else if (
        canOpenDelimiter(text, i, run, ch) &&
        findCloser(text, ignoredAt, i + run, ch, run) !== -1
      ) {
        paired = true;
      }
      if (paired) {
        ranges.push({ start: i, end: i + run });
        for (let k = i; k < i + run; k++) removed[k] = true;
        i += run;
        continue;
      }
      i += run;
      continue;
    }

    i++;
  }

  return ranges.sort((a, b) => a.start - b.start);
}
