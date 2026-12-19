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
// A checker must never rewrite or flag these: "vaki.chat" is a domain, not the word "Vaki".
const TLD = "is|com|net|org|chat|io|dev|app|eu|ai|co|dk|no|se|uk|info|travel";
const ADDRESS = new RegExp(
  `(?:https?:\\/\\/|www\\.)[^\\s<>"'\`)\\]]+` +
    `|[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}][\\p{L}\\p{N}-]*(?:\\.[\\p{L}\\p{N}][\\p{L}\\p{N}-]*)+` +
    `|(?<![\\p{L}\\p{N}_])(?:[\\p{L}\\p{N}][\\p{L}\\p{N}-]*\\.)+(?:${TLD})(?![\\p{L}\\p{N}_])(?:\\/[^\\s<>"'\`)\\]]*)?`,
  "giu",
);

/** The same text with every address blanked to spaces, so indexes still line up. */
export function maskAddresses(text) {
  return text.replace(ADDRESS, (m) => {
    const trimmed = m.replace(/[.,;:!?]+$/, "");
    return " ".repeat(trimmed.length) + m.slice(trimmed.length);
  });
}

const blankKeepLines = (s) => s.replace(/[^\n]/g, " ");

function blankRange(chars, start, end) {
  for (let i = start; i < end; i++) {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  }
}

function isBlankLineAfterNewline(chars, j, n) {
  let k = j + 1;
  while (k < n && (chars[k] === " " || chars[k] === "\t")) k++;
  if (k < n && chars[k] === "\r") k++;
  return k < n && chars[k] === "\n";
}

function visibleMarkdown(text) {
  const chars = text.split("");
  const n = chars.length;

  // 1. Blank fenced code blocks (```...``` and ~~~...~~~).
  let i = 0;
  while (i < n) {
    const lineStart = i;
    let lineEnd = text.indexOf("\n", i);
    if (lineEnd === -1) lineEnd = n;
    const line = text.slice(lineStart, lineEnd);
    const open = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (open && !(open[1][0] === "`" && line.slice(open[0].length).includes("`"))) {
      const marker = open[1][0];
      const len = open[1].length;
      const closeRe = new RegExp(`^ {0,3}${marker}{${len},}[ \\t]*\\r?$`);
      let blockEnd = n;
      let j = lineEnd < n ? lineEnd + 1 : n;
      while (j < n) {
        let nextEnd = text.indexOf("\n", j);
        if (nextEnd === -1) nextEnd = n;
        if (closeRe.test(text.slice(j, nextEnd))) {
          blockEnd = nextEnd;
          break;
        }
        j = nextEnd < n ? nextEnd + 1 : n;
      }
      blankRange(chars, lineStart, blockEnd);
      i = blockEnd < n ? blockEnd + 1 : n;
      continue;
    }
    i = lineEnd < n ? lineEnd + 1 : n;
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
        if (chars[j] === "\n" && isBlankLineAfterNewline(chars, j, n)) break;
        if (chars[j] === "`") {
          let closeTicks = 0;
          while (j + closeTicks < n && chars[j + closeTicks] === "`") closeTicks++;
          if (closeTicks === ticks) {
            closed = j + closeTicks;
            break;
          }
          j += closeTicks;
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
      const destStart = i + 1;
      let j = destStart + 1;
      let depth = 1;
      let inAngle = false;
      let quote = "";
      let atDestStart = true;
      let valid = true;
      while (j < n && depth > 0) {
        const ch = chars[j];
        if (ch === "\\" && j + 1 < n && chars[j + 1] !== "\n" && chars[j + 1] !== "\r") {
          atDestStart = false;
          j += 2;
          continue;
        }
        if (ch === "\n") {
          if (inAngle || isBlankLineAfterNewline(chars, j, n)) {
            valid = false;
            break;
          }
          j++;
          continue;
        }
        if (inAngle) {
          if (ch === ">") inAngle = false;
          j++;
          continue;
        }
        if (quote) {
          if (ch === quote) quote = "";
          j++;
          continue;
        }
        if (atDestStart && (ch === " " || ch === "\t" || ch === "\r")) {
          j++;
          continue;
        }
        if (atDestStart && ch === "<") {
          inAngle = true;
          atDestStart = false;
          j++;
          continue;
        }
        atDestStart = false;
        if (ch === '"' || ch === "'") {
          const prevCh = chars[j - 1];
          if (prevCh === " " || prevCh === "\t" || prevCh === "\n" || prevCh === "\r") {
            quote = ch;
            j++;
            continue;
          }
        }
        if (ch === "(") {
          depth++;
        } else if (ch === ")") {
          depth--;
          if (depth === 0) {
            blankRange(chars, destStart, j + 1);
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

/**
 * What a reader actually sees in a file (line count and indexes kept).
 * HTML: style, script, comments and tags are blanked.
 * Markdown: fenced code blocks, inline code spans and link/image URL destinations are blanked.
 */
export function visibleText(fileName, text) {
  if (/\.html?$/i.test(fileName || "")) {
    return text
      .replace(/<style[\s\S]*?<\/style>/gi, blankKeepLines)
      .replace(/<script[\s\S]*?<\/script>/gi, blankKeepLines)
      .replace(/<!--[\s\S]*?-->/g, blankKeepLines)
      .replace(/<\/?[a-zA-Z!?](?:[^>"']|"[^"]*"|'[^']*')*>/g, blankKeepLines);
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
