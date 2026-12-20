// Small text helpers shared by every tool.
//
// The one lesson behind all of them: in JavaScript, \b only knows ASCII word
// characters, so it sees no word edge before "Þ" or after "ð". A pattern ending
// in \b silently misses most Icelandic words. Use these letter lookarounds instead.

/** No letter, digit or underscore just before. */
export const LB = "(?<![\\p{L}\\p{N}_])";
/** No letter, digit or underscore just after. */
export const RB = "(?![\\p{L}\\p{N}_])";

export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Web addresses, e-mail addresses and bare domains (including subdomains).
// A checker must never rewrite or flag these: "example.com" is a domain, not a plain word.
const ADDRESS = new RegExp(
  `(?:https?:\\/\\/|www\\.)[^\\s<>"'\`)\\]]+` +
    `|[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}][\\p{L}\\p{N}-]*(?:\\.[\\p{L}\\p{N}][\\p{L}\\p{N}-]*)+` +
    `|${LB}(?:[\\p{L}\\p{N}][\\p{L}\\p{N}-]*\\.)+(?:is|com|net|org|chat|io|dev|app|eu|ai|co|dk|no|se|uk|info|travel)${RB}(?:\\/[^\\s<>"'\`)\\]]*)?`,
  "giu",
);

/** The same text with every address blanked to spaces, so indexes still line up. */
export function maskAddresses(text) {
  return text.replace(ADDRESS, (m) => {
    const trimmed = m.replace(/[.,;:!?]+$/, "");
    return " ".repeat(trimmed.length) + m.slice(trimmed.length);
  });
}

function blankRange(chars, start, end) {
  for (let i = start; i < end; i++) {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  }
}

function isBlankAfter(chars, j, n) {
  let k = j + 1;
  while (k < n && (chars[k] === " " || chars[k] === "\t")) k++;
  if (k < n && chars[k] === "\r") k++;
  return k < n && chars[k] === "\n";
}

function lineEndAt(text, pos, n) {
  const idx = text.indexOf("\n", pos);
  return idx === -1 ? n : idx;
}

function visibleMarkdown(text) {
  const chars = text.split("");
  const n = chars.length;

  // 1. Blank fenced code blocks (```...``` and ~~~...~~~).
  let i = 0;
  while (i < n) {
    const lineEnd = lineEndAt(text, i, n);
    const line = text.slice(i, lineEnd);
    const open = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (open && !(open[1][0] === "`" && line.slice(open[0].length).includes("`"))) {
      const closeRe = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}[ \\t]*\\r?$`);
      let blockEnd = n;
      for (let j = lineEnd + 1; j < n; ) {
        const nextEnd = lineEndAt(text, j, n);
        if (closeRe.test(text.slice(j, nextEnd))) {
          blockEnd = nextEnd;
          break;
        }
        j = nextEnd + 1;
      }
      blankRange(chars, i, blockEnd);
      i = blockEnd + 1;
      continue;
    }
    i = lineEnd + 1;
  }

  // 2. Blank inline code spans (`...`, ``...``, etc.) outside fenced blocks.
  i = 0;
  while (i < n) {
    if (chars[i] === "\\" && i + 1 < n && chars[i + 1] !== "\n" && chars[i + 1] !== "\r") {
      i += 2;
      continue;
    }
    if (chars[i] === "`") {
      let ticks = 0;
      while (i + ticks < n && chars[i + ticks] === "`") ticks++;
      let j = i + ticks;
      let closed = -1;
      while (j < n) {
        if (chars[j] === "\n" && isBlankAfter(chars, j, n)) break;
        if (chars[j] === "`") {
          let ct = 0;
          while (j + ct < n && chars[j + ct] === "`") ct++;
          if (ct === ticks) {
            closed = j + ct;
            break;
          }
          j += ct;
          continue;
        }
        j++;
      }
      if (closed !== -1) {
        blankRange(chars, i, closed);
        i = closed;
        continue;
      }
      i += ticks;
      continue;
    }
    i++;
  }

  // 3. Blank Markdown link/image URL destinations ](...), preserving [visible text].
  i = 0;
  while (i < n - 1) {
    if (chars[i] === "]" && chars[i + 1] === "(") {
      const start = i + 1;
      let j = start + 1;
      let depth = 1;
      let angle = false;
      let quote = "";
      let lead = true;
      let valid = true;
      while (j < n && depth > 0) {
        const ch = chars[j];
        if (ch === "\\" && j + 1 < n && chars[j + 1] !== "\n" && chars[j + 1] !== "\r") {
          lead = false;
          j += 2;
          continue;
        }
        if (ch === "\n") {
          if (angle || isBlankAfter(chars, j, n)) {
            valid = false;
            break;
          }
          j++;
          continue;
        }
        if (angle) {
          if (ch === ">") angle = false;
          j++;
          continue;
        }
        if (quote) {
          if (ch === quote) quote = "";
          j++;
          continue;
        }
        if (lead && (ch === " " || ch === "\t" || ch === "\r")) {
          j++;
          continue;
        }
        if (lead && ch === "<") {
          angle = true;
          lead = false;
          j++;
          continue;
        }
        lead = false;
        if ((ch === '"' || ch === "'") && " \t\n\r".includes(chars[j - 1])) {
          quote = ch;
          j++;
          continue;
        }
        if (ch === "(") {
          depth++;
        } else if (ch === ")") {
          depth--;
          if (depth === 0) {
            blankRange(chars, start, j + 1);
            i = j + 1;
            break;
          }
        }
        j++;
      }
      if (valid && depth === 0) continue;
    }
    i++;
  }

  return chars.join("");
}

// WHATWG HTML Potential Custom Element Name characters (PCENChar) plus ASCII A-Z (case-insensitive in HTML):
// requires at least one '-' and allows trailing dots, U+00B7, and supplementary symbols (U+10000..U+EFFFF).
const PCEN_Y =
  /[a-zA-Z][-.0-9_a-zA-Z\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]*/uy;
// Standard HTML / XML / SVG / MathML / dotted non-hyphenated tag names (ASCII only per HTML5;
// Unicode custom elements require a hyphen and match PCEN_Y above).
const STD_TAG_Y = /[a-zA-Z](?:[\w:-]|\.(?=[\w.:-]|\/|>))*/uy;
// Standard HTML / Unicode / Vue / Alpine / Angular attribute names (including bracketed [title], [(ngModel)], (click)).
// Bracketed/parenthesized forms require a matching closing delimiter before '=' so prose like 'a<b (x=1)' is rejected.
const ATTR_Y =
  /(?:[\p{L}_:@#*][^\t\n\f\r "'=<>`/\u0000]*|\[[^\t\n\f\r "'=<>`/\u0000[\]]+\]|\([^\t\n\f\r "'=<>`/\u0000()]+\))/uy;
const UVAL_Y = /[^\t\n\f\r "'=<>`]+/y;
const VOID_RE = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
const BOOL_RE = /^\p{L}(?:[\p{L}\p{M}\p{N}:_-]|\.(?=[\p{L}\p{M}\p{N}:_-]))*$/u;
const SBOOL_RE =
  /^(?:allowfullscreen|async|autofocus|autoplay|capture|checked|contenteditable|controls|crossorigin|default|defer|disabled|download|draggable|formnovalidate|hidden|inert|ismap|itemscope|loop|multiple|muted|nomodule|novalidate|open|playsinline|popover|readonly|required|reversed|sandbox|selected|spellcheck|translate|[@:#*\[(_].*|(?:data|aria)-[^\t\n\f\r "'=<>`/\u0000]+|(?:[vx]|hx|ng)-[a-zA-Z]{2}[a-zA-Z0-9_.:-]*)$/iu;
const SKV_RE =
  /^(?:autocomplete|formaction|href|http-equiv|integrity|nonce|placeholder|referrerpolicy|src(?:doc|set)?|tabindex|on[a-z]{3}[a-z\d]*|(?:xml|xlink):[^\t\n\f\r "'=<>`/\u0000]+)$/iu;
const NUM_VAL_RE = /^[+-]?\d+(?:[.,]\d+)?[.,?!;:)\]]*$/;
const PREV_OP_RE = /[\p{L}\p{N}_)\]]$/u;
const MATH_LEFT_RE = /[^\p{L}\p{N}_.](?:[a-z]\d*(?:_\w+)?|\d+(?:[.,]\d+)?)$|[)\]]$/iu;
// HTML5 ASCII whitespace only (\t \n \f \r space): NBSP (\u00a0) does not end a tag name.
const SCRIPT_END_RE = /<\/script(?=[\t\n\f\r />])/gi;
const STYLE_END_RE = /<\/style(?=[\t\n\f\r />])/gi;

function isSpace(c) {
  return c === 32 || (c >= 9 && c <= 13 && c !== 11);
}

function isDelim(c) {
  return isSpace(c) || c === 47 || c === 62;
}

function skipWs(text, j, lim) {
  while (j < lim && isSpace(text.charCodeAt(j))) j++;
  return j;
}

function matchSticky(re, text, pos) {
  re.lastIndex = pos;
  return re.exec(text);
}

// Bit flags set by stepAttr() / merged in classifyOpen() and isIncomplete():
// 1=selfClose(or memo invalid), 2=memo valid, 4=hasKv, 8=quotedKv, 16=strictKv,
// 32=weak1, 64=uniBare, 128=punctBare, 256=weak2, 512=nonNumKv.
let attrFlags = 0;

function stepAttr(text, j, lim, eof) {
  attrFlags = 0;
  if (text.charCodeAt(j) === 47) {
    if (skipWs(text, j + 1, lim) === lim) {
      attrFlags = 1;
      return lim;
    }
    return -1;
  }
  const m = matchSticky(ATTR_Y, text, j);
  if (!m || j + m[0].length > lim) return -1;
  const name = m[0];
  const after = j + name.length;
  j = skipWs(text, after, lim);
  if (j < lim && text.charCodeAt(j) === 61) {
    j = skipWs(text, j + 1, lim);
    const q = j < lim ? text[j] : "";
    const base = SBOOL_RE.test(name) || SKV_RE.test(name) ? 20 : 4;
    if (j >= lim) {
      attrFlags = base;
      return eof ? -2 : -1;
    }
    if (q === '"' || q === "'") {
      attrFlags = base | 8;
      const closeQ = text.indexOf(q, j + 1);
      if (closeQ === -1 || closeQ >= lim) return eof && closeQ === -1 ? -2 : -1;
      return closeQ + 1;
    }
    const vm = matchSticky(UVAL_Y, text, j);
    if (!vm) return -1;
    const endV = Math.min(lim, j + vm[0].length);
    attrFlags = base | (NUM_VAL_RE.test(text.slice(j, endV)) ? 0 : 512);
    return endV;
  }
  if (j === after && j < lim && text.charCodeAt(j) !== 47) return -1;
  if (!SBOOL_RE.test(name)) {
    attrFlags = !BOOL_RE.test(name) ? 160 : /[^\x00-\x7f]/.test(name) ? 96 : 32;
  }
  return j;
}

function prevOp(text, i) {
  return i > 0 && PREV_OP_RE.test(text.slice(Math.max(0, i - 2), i));
}

function acceptFlags(text, i, tag, f, full, attrs) {
  const isVoid = VOID_RE.test(tag);
  const ok = full ? (f & 1 || isVoid ? 2 : 1) : 1;
  const pen = full ? 3 : 0;
  if ((full && f & 1) || (isVoid && f & 4)) return ok;
  const dot = tag.endsWith(".");
  if (!prevOp(text, i)) return !dot || (!(f & 128) && (!(f & 64) || f & 536)) ? ok : 0;
  if (f & 128) return 0;
  if (!(f & 32)) return ok;
  const ml = MATH_LEFT_RE.test(i > 20 ? text.slice(i - 20, i) : "\n" + text.slice(0, i));
  if (f & 24) return ml && f & 256 ? pen : ok;
  if (f & 4) {
    if (ml || f & 256 || (!full && /[?.]\s*$/.test(text))) return pen;
    return f & 512 || (full && !dot) ? ok : pen;
  }
  return ml || dot ? pen : full && !(f & 64) && attrs === 1 ? ok : pen;
}

// Classify a candidate opening tag: 0 = reject, 1 = confirmed open tag, 2 = self-closing/void tag, 3 = ambiguous (mask only if matched by </tag>).
function classifyOpen(text, i, tag, after, end) {
  const isVoid = VOID_RE.test(tag);
  const c = text.charCodeAt(after);
  if (c === 62) return isVoid ? 2 : 1;
  if (c === 47) return 2;
  const lim = end - 1;
  let j = after;
  let attrs = 0;
  let flags = 0;
  let valid = true;

  while ((j = skipWs(text, j, lim)) < lim) {
    j = stepAttr(text, j, lim, false);
    if (j < 0) {
      valid = false;
      break;
    }
    flags |= attrFlags | (flags & 32 && attrFlags & 32 ? 256 : 0);
    if (!(attrFlags & 1)) attrs++;
  }

  const ok = flags & 1 || isVoid ? 2 : 1;
  if (attrs === 0 && valid) return ok;
  if (!valid) return !prevOp(text, i) && !tag.endsWith(".") && flags & 4 ? ok : 0;
  return acceptFlags(text, i, tag, flags, true, attrs);
}

function matchTag(text, pos) {
  for (const [re, dash] of [
    [PCEN_Y, true],
    [STD_TAG_Y, false],
  ]) {
    const m = matchSticky(re, text, pos);
    if (m && (!dash || m[0].includes("-"))) {
      const after = pos + m[0].length;
      if (after === text.length || isDelim(text.charCodeAt(after))) return m[0];
    }
  }
  return null;
}

/**
 * Linear-time, quote-aware HTML token scanner shared by visibleText() and maskDocument().
 * Emits non-overlapping { kind, start, end } spans for comments, <script>/<style> blocks
 * (consuming quote-aware opening and closing tags and handling <script/>/<style/> in HTML mode),
 * complete HTML tags (including Unicode/underscore/period custom elements), and incomplete
 * attribute-bearing tags through EOF.
 */
export function scanHtmlTokens(text) {
  const n = text.length;
  const spans = [];
  let dead = null;
  let memo = null;
  let pend = null;
  let hasPend = false;
  const tagState = (k) => {
    if (pend === null) pend = new Map();
    let s = pend.get(k);
    if (!s) pend.set(k, (s = { d: 0, p: [] }));
    return s;
  };

  const nextQ = (st, c) => (st === 0 ? (c === 39 ? 1 : c === 34 ? 2 : 0) : c === (st === 1 ? 39 : 34) ? 0 : st);

  function scanEnd(pos) {
    let j = pos;
    let st = 0;
    while (j < n) {
      if (dead !== null && (dead[j] & (1 << st)) !== 0) break;
      const c = text.charCodeAt(j);
      if (st === 0) {
        if (c === 62) return j + 1;
        if (c === 60) break;
      }
      st = nextQ(st, c);
      j++;
    }
    if (dead === null) dead = new Uint16Array(n);
    for (let k = pos, q = 0; k < j; k++) {
      dead[k] |= 1 << q;
      q = nextQ(q, text.charCodeAt(k));
    }
    return -1;
  }

  function isIncomplete(lt, tag, after) {
    let j = after;
    if (j >= n || !isSpace(text.charCodeAt(j))) return false;
    const vis = [];
    let tail = 2;

    while ((j = skipWs(text, j, n)) < n) {
      if (memo !== null && memo[j] !== 0) {
        tail = memo[j];
        break;
      }
      const start = j;
      const nj = stepAttr(text, j, n, true);
      if (nj === -1) {
        vis.push(start, 0);
        tail = 1;
        break;
      }
      vis.push(start, attrFlags & ~1);
      if (nj === -2) {
        tail = 2;
        break;
      }
      j = nj;
    }

    if (vis.length > 0) {
      if (memo === null) memo = new Uint16Array(n);
      for (let r = vis.length - 2; r >= 0; r -= 2) {
        const s = vis[r + 1];
        tail = tail === 1 ? 1 : tail | s | (s & 32 && tail & 32 ? 256 : 0);
        memo[vis[r]] = tail;
      }
    }
    if (tail < 2 || !(tail & 4)) return false;
    return acceptFlags(text, lt, tag, tail, false, 0) !== 0;
  }

  let i = 0;
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt === -1) break;
    i = lt;

    if (text.startsWith("<!--", i)) {
      let end;
      if (text.startsWith("<!-->", i)) end = i + 5;
      else if (text.startsWith("<!--->", i)) end = i + 6;
      else {
        const close = text.indexOf("-->", i + 4);
        end = close === -1 ? n : close + 3;
      }
      spans.push({ kind: "html-comment", start: i, end });
      i = end;
      continue;
    }

    const next = text[i + 1];
    if (!next) break;

    if (next === "!" || next === "?") {
      const end = scanEnd(i + 2);
      if (end !== -1) {
        spans.push({ kind: "html-tag", start: i, end });
        i = end;
        continue;
      }
      i++;
      continue;
    }

    if (next === "/") {
      const tag = matchTag(text, i + 2);
      if (tag !== null) {
        const after = i + 2 + tag.length;
        if (after < n) {
          const end = scanEnd(after);
          if (end !== -1) {
            const s = pend?.get(tag.toLowerCase());
            if (s) {
              if (s.d > 0) s.d--;
              else if (s.p.length > 0) {
                const cand = s.p.pop();
                spans[cand.slot] = cand.span;
              }
            }
            spans.push({ kind: "html-tag", start: i, end });
            i = end;
            continue;
          }
          if (isIncomplete(i, tag, after)) {
            spans.push({ kind: "html-tag", start: i, end: n });
            break;
          }
        }
      }
      i++;
      continue;
    }

    const tag = matchTag(text, i + 1);
    if (tag === null) {
      i++;
      continue;
    }
    const lower = tag.toLowerCase();
    const after = i + 1 + tag.length;

    if (lower === "script" || lower === "style") {
      const kind = lower === "script" ? "html-script" : "html-style";
      const openEnd = scanEnd(after);
      if (openEnd === -1) {
        spans.push({ kind, start: i, end: n });
        break;
      }
      const closeRe = lower === "script" ? SCRIPT_END_RE : STYLE_END_RE;
      closeRe.lastIndex = openEnd;
      let end = n;
      let cm;
      while ((cm = closeRe.exec(text)) !== null) {
        const ce = scanEnd(cm.index + cm[0].length);
        if (ce !== -1) {
          end = ce;
          break;
        }
      }
      spans.push({ kind, start: i, end });
      i = end;
      continue;
    }

    if (after < n) {
      const end = scanEnd(after);
      if (end !== -1) {
        const cls = classifyOpen(text, i, tag, after, end);
        if (cls === 1 || cls === 2) {
          if (cls === 1) tagState(lower).d++;
          spans.push({ kind: "html-tag", start: i, end });
          i = end;
          continue;
        }
        if (cls === 3) {
          const slot = spans.length;
          spans.push(null);
          tagState(lower).p.push({ slot, span: { kind: "html-tag", start: i, end } });
          hasPend = true;
          i = end;
          continue;
        }
      } else if (isIncomplete(i, tag, after)) {
        spans.push({ kind: "html-tag", start: i, end: n });
        break;
      }
    }

    i++;
  }

  return hasPend ? spans.filter(Boolean) : spans;
}

/**
 * What a reader actually sees in a file (line count and indexes kept).
 * HTML: style, script, comments and tags are blanked (unclosed style/script/comments
 * and incomplete attribute-bearing opening tags through EOF).
 * Markdown: fenced code blocks, inline code spans and link/image URL destinations are blanked.
 */
export function visibleText(fileName, text) {
  if (/\.html?$/i.test(fileName || "")) {
    const spans = scanHtmlTokens(text);
    if (spans.length === 0) return text;
    const chars = text.split("");
    for (const s of spans) blankRange(chars, s.start, s.end);
    return chars.join("");
  }
  if (/\.(?:md|markdown)$/i.test(fileName || "")) {
    return visibleMarkdown(text);
  }
  return text;
}

/** 1-based line and column of an index. */
export function lineCol(text, index) {
  const before = text.slice(0, index);
  const line = before.split("\n").length;
  const column = index - before.lastIndexOf("\n");
  return { line, column };
}

/** The line that holds an index. */
export function lineAt(text, index) {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? text.length : end);
}

/** "to" with the capitalisation of "from": first letter, or all capitals. */
export function keepCase(from, to) {
  if (from.length > 1 && from === from.toUpperCase() && from !== from.toLowerCase()) return to.toUpperCase();
  if (from[0] !== from[0].toLowerCase()) return to[0].toUpperCase() + to.slice(1);
  return to;
}
