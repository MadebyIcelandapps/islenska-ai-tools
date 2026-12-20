// Module 1: Icelandic-aware single-pass tokenizer, masker and sentence splitter.
// Pure browser-safe ESM (zero node:* imports). Preserves exact 1:1 UTF-16 offsets.

import { maskAddresses, scanHtmlTokens, visibleText } from "./text.mjs";
import { detectLanguage } from "./language.mjs";

const HTML_BLOCK_TAG_RE =
  /^<\/?(?:p|div|section|article|header|footer|main|nav|aside|h[1-6]|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|blockquote|pre|figure|figcaption|form|fieldset|legend|button|label|select|option|textarea|br|hr|head|title|body|caption|details|summary|dialog)(?=[\t\n\f\r />])|^<\/a(?=[\t\n\f\r >])/i;

const MULTI_DOT_ABBREVS = [
  "o.s.frv.",
  "o.fl.",
  "t.d.",
  "þ.e.",
  "th.e.",
  "m.a.",
  "f.h.",
  "e.h.",
];

const NO_SPLIT_ABBREVS = new Set([
  "kl.", "t.d.", "þ.e.", "th.e.", "m.a.", "nr.", "bls.", "skv.", "dags.", "kt.",
  "ath.", "ums.", "gr.", "mgr.", "f.h.", "e.h.", "ca.", "dr.", "hr.", "fr.",
]);

const TERMINAL_ABBREVS = new Set([
  "kr.", "o.fl.", "o.s.frv.", "ehf.", "hf.", "ohf.", "sf.", "slhf.", "stk.", "mín.", "sek.", "klst.",
]);

const ALL_ABBREVS = new Set([...NO_SPLIT_ABBREVS, ...TERMINAL_ABBREVS]);

const ORDINAL_FOLLOW_WORDS = new Set([
  "janúar", "januar", "jan", "febrúar", "februar", "feb", "mars", "mar",
  "apríl", "april", "apr", "maí", "mai", "júní", "juni", "júlí", "juli",
  "ágúst", "agust", "september", "sept", "sep", "október", "oktober", "okt",
  "nóvember", "november", "nóv", "nov", "desember", "des",
  "til", "og", "eða", "gr.", "mgr.", "hæð", "sæti", "flokkur", "flokki", "kafli", "kafla",
]);

const AFTER_NON_CLOCK_UNIT_RE =
  /^\s*(?:EUR|USD|GBP|ISK|DKK|NOK|SEK|CHF|CAD|AUD|kr\.?|€|\$|£|%|kg|g|mg|km|m|cm|mm|l|ml|klst\.?|mín\.?|min\.?|sek\.?|sec\.?|hrs?\.?|hours?|°[CF]?)(?![\p{L}\p{N}])/iu;
const BEFORE_CURRENCY_RE =
  /(?:(?<![\p{L}\p{N}])(?:EUR|USD|GBP|ISK|DKK|NOK|SEK|CHF|CAD|AUD|kr\.?)|[€$£])\s*$/iu;

const IS_LETTER_RE = /[þðæöáéíóúý]/i;

// Unmistakable folded Icelandic cues (excluding words that collide with common EN/DA words).
const FOLDED_ASCII_IS_CUES = new Set([
  "eg", "thu", "thad", "thetta", "thessi", "hvad", "hvenaer", "bokad", "boka",
  "ferd", "ferdir", "herbergid", "herbergi", "opnid", "thid", "eda", "vid",
  "morgun", "kvedja", "islensku", "islenska", "tharf", "getur", "finnst",
  "kostar", "innritun", "utritun", "bilastaedi", "okeypis", "upplisingar",
  "upplysingar", "opnunartimi", "verdskra", "nott", "mann", "hjolastola",
  "heilsugaeslan", "heilsugaeslu", "grunnaskrift", "tolvupost", "netfang",
  "thjonusta", "starfsfolk", "bokun", "pontun", "afpontun", "skilafrestur",
]);

const SHARED_ASCII_WORDS = new Set(["a", "i", "og", "er", "get", "med", "fra", "til", "her", "ma", "vid", "hvad"]);

/** Fold Icelandic letters (þ->th, ð->d, æ->ae, ö->o) and strip diacritics. */
export function foldWord(word) {
  return word
    .toLowerCase()
    .replace(/þ/g, "th")
    .replace(/ð/g, "d")
    .replace(/æ/g, "ae")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/** Build 0-based UTF-16 start offsets of every line. */
export function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

/** O(log L) conversion of UTF-16 offset to 1-based { line, col }. */
export function offsetToLineCol(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: index - lineStarts[lo] + 1 };
}

function inferFormat(format, fileName) {
  if (format && format !== "auto") return format;
  if (/\.html?$/i.test(fileName || "")) return "html";
  if (/\.(?:md|markdown)$/i.test(fileName || "")) return "markdown";
  return "plain";
}

function fillRange(chars, start, end, fillChar) {
  for (let i = start; i < end; i++) {
    const ch = chars[i];
    if (ch !== "\n" && ch !== "\r") chars[i] = fillChar;
  }
}

function maskHtmlInChars(source, chars, maskedSpans) {
  for (const span of scanHtmlTokens(source)) {
    const { start, end } = span;
    let kind = span.kind;
    let isHardBoundary = kind !== "html-tag";
    if (kind === "html-tag" && HTML_BLOCK_TAG_RE.test(source.slice(start, end))) {
      kind = "html-block";
      isHardBoundary = true;
    }
    const fill = isHardBoundary ? "\u0000" : " ";
    for (let i = start; i < end; i++) {
      const ch = chars[i];
      if (ch !== "\n" && ch !== "\r" && ch !== "\u0000") chars[i] = fill;
    }
    maskedSpans.push({ kind, start, end, isHardBoundary });
  }
}

/**
 * Mask HTML, Markdown, email quotes, URLs, emails and bare domains while keeping
 * exact 1:1 UTF-16 character length and newlines.
 */
export function maskDocument(text, { format = "auto", fileName, maskEmailQuotes = false } = {}) {
  const resolved = inferFormat(format, fileName);
  const chars = text.split("");
  const maskedSpans = [];

  if (resolved === "html") {
    maskHtmlInChars(text, chars, maskedSpans);
  } else if (resolved === "markdown") {
    // Reuse battle-tested Markdown visibility blanker and convert blanked ranges to hard sentinels.
    const mdVisible = visibleText("doc.md", text);
    let i = 0;
    while (i < text.length) {
      if (mdVisible[i] !== text[i]) {
        const start = i;
        while (i < text.length && mdVisible[i] !== text[i]) i++;
        const raw = text.slice(start, i);
        const kind = /^ {0,3}(?:`{3,}|~{3,})/.test(raw)
          ? "md-fence"
          : raw.startsWith("`")
            ? "md-code"
            : "md-link-dest";
        fillRange(chars, start, i, "\u0000");
        maskedSpans.push({ kind, start, end: i, isHardBoundary: true });
      } else {
        i++;
      }
    }
    // Mask any raw HTML tags, scripts, styles or comments outside already-masked Markdown code spans.
    maskHtmlInChars(chars.join(""), chars, maskedSpans);
  }

  if (maskEmailQuotes) {
    for (const m of text.matchAll(/^[ \t]*>.*$/gm)) {
      const start = m.index;
      const end = start + m[0].length;
      fillRange(chars, start, end, "\u0000");
      maskedSpans.push({ kind: "email-quote", start, end, isHardBoundary: true });
    }
  }

  // Mask URLs, email addresses and bare domains to hard boundaries on top of remaining visible chars.
  const current = chars.join("");
  const spaceForAddr = current.replace(/\u0000/g, " ");
  const addrMasked = maskAddresses(spaceForAddr);
  if (addrMasked !== spaceForAddr) {
    let i = 0;
    while (i < current.length) {
      if (spaceForAddr[i] !== addrMasked[i]) {
        const start = i;
        while (i < current.length && spaceForAddr[i] !== addrMasked[i]) i++;
        const raw = text.slice(start, i);
        const kind = raw.includes("@") ? "email" : /^https?:\/\//i.test(raw) ? "url" : "domain";
        fillRange(chars, start, i, "\u0000");
        maskedSpans.push({ kind, start, end: i, isHardBoundary: true });
      } else {
        i++;
      }
    }
  }

  maskedSpans.sort((a, b) => a.start - b.start);
  return { maskedText: chars.join(""), maskedSpans, format: resolved };
}

function isValidClockPair(h, m) {
  const hh = Number(h);
  const mm = Number(m);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function isValidCalendarDate(day, month, year) {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year === null ? true : year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const max = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
  return day <= max;
}

const pad2 = (n) => String(n).padStart(2, "0");

function parseNumFormat(raw) {
  if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(raw)) {
    return { value: Number(raw.replace(/\./g, "").replace(",", ".")), rawFormat: "is-comma-decimal" };
  }
  if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(raw)) {
    return { value: Number(raw.replace(/,/g, "")), rawFormat: "en-dot-decimal" };
  }
  if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(raw)) {
    return { value: Number(raw.replace(/\./g, "")), rawFormat: "is-dot-thousands" };
  }
  if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(raw)) {
    return { value: Number(raw.replace(/,/g, "")), rawFormat: "en-comma-thousands" };
  }
  if (raw.includes(",")) {
    return { value: Number(raw.replace(",", ".")), rawFormat: "is-comma-decimal" };
  }
  if (raw.includes(".")) {
    return { value: Number(raw), rawFormat: "en-dot-decimal" };
  }
  return { value: Number(raw), rawFormat: "integer" };
}

const ISO_DATE_Y = /(1[89]\d\d|2[01]\d\d)-(\d{2})-(\d{2})(?![\p{L}\p{N}-])/uy;
const DOT_FULL_DATE_Y = /(\d{1,2})\.(\d{1,2})\.(1[89]\d\d|2[01]\d\d)(?![\p{L}\p{N}])/uy;
const DOT_SHORT_DATE_Y = /(\d{1,2})\.(0[1-9]|1[0-2])\.(?![\p{N}])/uy;
const COLON_CLOCK_Y = /(\d{1,2}):(\d{2})(?![\p{N}])/uy;
const DOT_CLOCK_Y = /(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d)/uy;
const RANGE_CLOCK_FOLLOW_Y = /\s*[-–]\s*\d{1,2}\.\d{2}(?![\p{N}]|\.\d)/uy;
const ORD_Y = /(\d{1,3})\.(?=\s+[^\s])/uy;
const ORD_NEXT_Y = /[ \t]*(\p{L}+\.?|[-–])/uy;
const NUM_Y = /([1-9]\d{0,2}(?:\.\d{3})+,\d+|[1-9]\d{0,2}(?:,\d{3})+\.\d+|[1-9]\d{0,2}(?:\.\d{3})+(?![.,]?\d)|[1-9]\d{0,2}(?:,\d{3})+(?![.,]?\d)|\d+[.,]\d+|\d+)/uy;
const WORD_Y = /(\p{L}+)(?:(-)(\p{L}+)|(-)(?=\s|$)|(\.)(?![\p{L}\p{N}_]))?/uy;
const FULL_HYP_Y = /\p{L}+(?:-\p{L}+)+/uy;
const WORD_CHAR_SINGLE_RE = /[\p{L}\p{N}_]/u;

function execAt(re, str, pos) {
  re.lastIndex = pos;
  return re.exec(str);
}

function scanTokens(masked, text, lineStarts) {
  const n = masked.length;
  const tokens = [];
  let i = 0;
  let inLowQuote = false;
  let hasSpaceBefore = false;
  let hasNewlineBefore = false;
  let hasHardBoundaryBefore = false;
  let blankLinePending = false;

  const pushTok = (kind, start, end, extra = {}) => {
    const raw = text.slice(start, end);
    const lower = raw.toLowerCase();
    const folded = kind === "word" || kind === "compound-hyphen" || kind === "word-prefix" ? foldWord(raw) : lower;
    const lcStart = offsetToLineCol(lineStarts, start);
    const lcEnd = offsetToLineCol(lineStarts, Math.max(start, end - 1));
    const hasIcelandicLetter = IS_LETTER_RE.test(raw);
    const isAsciiIcelandicCandidate =
      kind === "word" &&
      !hasIcelandicLetter &&
      FOLDED_ASCII_IS_CUES.has(folded) &&
      !SHARED_ASCII_WORDS.has(folded);

    tokens.push({
      id: tokens.length,
      sentenceId: 0,
      paragraphId: 0,
      kind,
      raw,
      lower,
      folded,
      start,
      end,
      line: lcStart.line,
      col: lcStart.col,
      endLine: lcEnd.line,
      endCol: lcEnd.col + 1,
      hasSpaceBefore,
      hasNewlineBefore,
      hasHardBoundaryBefore,
      blankLineBefore: blankLinePending,
      isCapitalized: raw.length > 0 && raw[0] !== raw[0].toLowerCase() && raw[0] === raw[0].toUpperCase(),
      isAllCaps: raw.length > 1 && raw === raw.toUpperCase() && raw !== raw.toLowerCase(),
      hasIcelandicLetter,
      isAsciiIcelandicCandidate,
      ...extra,
    });
    hasSpaceBefore = false;
    hasNewlineBefore = false;
    hasHardBoundaryBefore = false;
    blankLinePending = false;
  };

  while (i < n) {
    const ch = masked[i];
    const code = masked.charCodeAt(i);
    if (code === 0) {
      hasHardBoundaryBefore = true;
      i++;
      continue;
    }
    if (code === 32 || code === 9 || code === 13 || code === 10 || code === 160 || code === 8239) {
      let nl = 0;
      while (i < n) {
        const c = masked.charCodeAt(i);
        if (c === 10) nl++;
        else if (c !== 32 && c !== 9 && c !== 13 && c !== 160 && c !== 8239) break;
        i++;
      }
      hasSpaceBefore = true;
      if (nl > 0) hasNewlineBefore = true;
      if (nl >= 2) blankLinePending = true;
      continue;
    }

    // Fast path for digits (dates, clocks, ordinals, numbers)
    if (code >= 48 && code <= 57) {
      const isoM = execAt(ISO_DATE_Y, masked, i);
      if (isoM && isValidCalendarDate(Number(isoM[3]), Number(isoM[2]), Number(isoM[1]))) {
        pushTok("date", i, i + isoM[0].length, { value: `${isoM[1]}-${isoM[2]}-${isoM[3]}` });
        i += isoM[0].length;
        continue;
      }
      const dotFullDateM = execAt(DOT_FULL_DATE_Y, masked, i);
      if (dotFullDateM && isValidCalendarDate(Number(dotFullDateM[1]), Number(dotFullDateM[2]), Number(dotFullDateM[3]))) {
        pushTok("date", i, i + dotFullDateM[0].length, {
          value: `${dotFullDateM[3]}-${pad2(dotFullDateM[2])}-${pad2(dotFullDateM[1])}`,
        });
        i += dotFullDateM[0].length;
        continue;
      }
      const dotShortDateM = execAt(DOT_SHORT_DATE_Y, masked, i);
      if (dotShortDateM && isValidCalendarDate(Number(dotShortDateM[1]), Number(dotShortDateM[2]), null)) {
        const prevTok = tokens[tokens.length - 1];
        const prevIsKl = prevTok && (prevTok.lower === "kl." || prevTok.lower === "klukkan");
        if (!prevIsKl && !BEFORE_CURRENCY_RE.test(masked.slice(Math.max(0, i - 12), i))) {
          pushTok("date", i, i + dotShortDateM[0].length, {
            value: `${pad2(dotShortDateM[2])}-${pad2(dotShortDateM[1])}`,
          });
          i += dotShortDateM[0].length;
          continue;
        }
      }
      const colonClockM = execAt(COLON_CLOCK_Y, masked, i);
      if (colonClockM && isValidClockPair(colonClockM[1], colonClockM[2])) {
        pushTok("clock", i, i + colonClockM[0].length, { value: `${pad2(colonClockM[1])}:${colonClockM[2]}` });
        i += colonClockM[0].length;
        continue;
      }
      const dotClockM = execAt(DOT_CLOCK_Y, masked, i);
      if (dotClockM && isValidClockPair(dotClockM[1], dotClockM[2])) {
        const prevTok = tokens[tokens.length - 1];
        const prev2Tok = tokens[tokens.length - 2];
        const afterPos = i + dotClockM[0].length;
        const afterWin = masked.slice(afterPos, Math.min(n, afterPos + 24));
        const isAfterKl =
          prevTok &&
          (prevTok.lower === "kl." ||
            prevTok.lower === "klukkan" ||
            (prevTok.kind === "dash" && prev2Tok?.kind === "clock") ||
            ((prevTok.lower === "til" || prevTok.lower === "og" || prevTok.lower === "eða") && prev2Tok?.kind === "clock"));
        const rangeM = execAt(RANGE_CLOCK_FOLLOW_Y, masked, afterPos);
        const isRangeStart =
          Boolean(rangeM) &&
          !BEFORE_CURRENCY_RE.test(masked.slice(Math.max(0, i - 12), i)) &&
          !AFTER_NON_CLOCK_UNIT_RE.test(masked.slice(afterPos + rangeM[0].length, Math.min(n, afterPos + rangeM[0].length + 16)));
        if ((isAfterKl || isRangeStart) && !AFTER_NON_CLOCK_UNIT_RE.test(afterWin)) {
          pushTok("clock", i, afterPos, { value: `${pad2(dotClockM[1])}:${dotClockM[2]}` });
          i = afterPos;
          continue;
        }
      }
      const ordM = execAt(ORD_Y, masked, i);
      if (ordM) {
        const val = Number(ordM[1]);
        const nextM = execAt(ORD_NEXT_Y, masked, i + ordM[0].length);
        const nextWord = nextM ? nextM[1] : "";
        const nextIsLower = nextWord.length > 0 && nextWord[0] === nextWord[0].toLowerCase() && nextWord[0] !== nextWord[0].toUpperCase();
        const isOrdinal =
          val >= 1 &&
          val <= 999 &&
          (ORDINAL_FOLLOW_WORDS.has(nextWord.toLowerCase()) || nextIsLower || nextWord === "-" || nextWord === "–");
        if (isOrdinal) {
          pushTok("ordinal", i, i + ordM[0].length, { value: val });
          i += ordM[0].length;
          continue;
        }
      }
      const numM = execAt(NUM_Y, masked, i);
      if (numM) {
        const { value, rawFormat } = parseNumFormat(numM[0]);
        pushTok("number", i, i + numM[0].length, { value, rawFormat });
        i += numM[0].length;
        continue;
      }
    }

    // Multi-dot abbreviations (only when masked[i+1] === '.' or masked[i+2] === '.')
    if (masked[i + 1] === "." || masked[i + 2] === ".") {
      let matchedMulti = false;
      for (const abbr of MULTI_DOT_ABBREVS) {
        if (i + abbr.length <= n && masked.slice(i, i + abbr.length).toLowerCase() === abbr) {
          const afterCh = masked[i + abbr.length] || "";
          if (!WORD_CHAR_SINGLE_RE.test(afterCh)) {
            pushTok("abbrev", i, i + abbr.length);
            i += abbr.length;
            matchedMulti = true;
            break;
          }
        }
      }
      if (matchedMulti) continue;
    }

    // Words, single-dot abbreviations, suspensive hyphen, compound hyphen
    const wordM = execAt(WORD_Y, masked, i);
    if (wordM) {
      if (wordM[2] && wordM[3]) {
        const fullHypM = execAt(FULL_HYP_Y, masked, i);
        const span = fullHypM[0];
        pushTok("compound-hyphen", i, i + span.length, { parts: span.split("-") });
        i += span.length;
        continue;
      }
      if (wordM[4]) {
        const span = wordM[1] + "-";
        pushTok("word-prefix", i, i + span.length);
        i += span.length;
        continue;
      }
      if (wordM[5]) {
        const candidate = (wordM[1] + ".").toLowerCase();
        if (ALL_ABBREVS.has(candidate)) {
          pushTok("abbrev", i, i + wordM[1].length + 1);
          i += wordM[1].length + 1;
          continue;
        }
      }
      pushTok("word", i, i + wordM[1].length);
      i += wordM[1].length;
      continue;
    }

    // Quotes
    if (ch === "„") {
      inLowQuote = true;
      pushTok("quote-open", i, i + 1);
      i++;
      continue;
    }
    if (ch === "“") {
      if (inLowQuote) {
        inLowQuote = false;
        pushTok("quote-close", i, i + 1);
      } else {
        pushTok("quote-open-en", i, i + 1);
      }
      i++;
      continue;
    }
    if (ch === "”") {
      inLowQuote = false;
      pushTok("quote-close-en", i, i + 1);
      i++;
      continue;
    }

    // Dashes, punctuation, symbols
    if (ch === "-" || ch === "\u2013" || ch === "\u2014") {
      pushTok("dash", i, i + 1);
      i++;
      continue;
    }
    if (".,;:!?()[]%\"'«»".includes(ch)) {
      pushTok("punct", i, i + 1);
      i++;
      continue;
    }
    pushTok("symbol", i, i + 1);
    i++;
  }

  return tokens;
}

function isClosingQuoteOrBracket(tok) {
  return (
    tok.kind === "quote-close" ||
    tok.kind === "quote-close-en" ||
    (tok.kind === "punct" && (tok.raw === ")" || tok.raw === "]" || tok.raw === '"'))
  );
}

function shouldSplitAfterToken(tokens, idx) {
  const tok = tokens[idx];
  const nextTok = tokens[idx + 1] ?? null;
  if (!nextTok) return true;
  if (nextTok.hasHardBoundaryBefore || nextTok.blankLineBefore) return true;
  if (tok.kind === "punct" && (tok.raw === "." || tok.raw === "!" || tok.raw === "?")) {
    // Allow closing quotes/brackets to stay inside the ending sentence
    if (
      isClosingQuoteOrBracket(nextTok) ||
      (nextTok.kind === "punct" && (nextTok.raw === "!" || nextTok.raw === "?"))
    ) {
      return false;
    }
    return true;
  }
  if (isClosingQuoteOrBracket(tok)) {
    // Keep nested closing quotes/brackets inside the ending sentence.
    if (isClosingQuoteOrBracket(nextTok)) return false;
    // Walk back across nested closing quotes/brackets to check if sentence-terminal punctuation ended the quote.
    let k = idx - 1;
    while (k >= 0 && isClosingQuoteOrBracket(tokens[k])) k--;
    const beforeClose = k >= 0 ? tokens[k] : null;
    if (beforeClose && beforeClose.kind === "punct" && (beforeClose.raw === "." || beforeClose.raw === "!" || beforeClose.raw === "?")) {
      if (
        nextTok.hasNewlineBefore ||
        nextTok.isCapitalized ||
        nextTok.kind === "quote-open" ||
        nextTok.kind === "quote-open-en" ||
        nextTok.kind === "number" ||
        nextTok.kind === "ordinal"
      ) {
        return true;
      }
    }
  }
  if (tok.kind === "abbrev" && TERMINAL_ABBREVS.has(tok.lower)) {
    if (nextTok.hasNewlineBefore) return true;
    // Split before a sentence-initial capitalized word unless lowercase/number/punct follows.
    if ((nextTok.kind === "word" || nextTok.kind === "compound-hyphen") && nextTok.isCapitalized) {
      return true;
    }
    if (nextTok.kind === "quote-open" || nextTok.kind === "quote-open-en") {
      return true;
    }
  }
  return false;
}

/**
 * Single-pass Icelandic tokenizer, masker and sentence/paragraph segmenter.
 */
export function tokenize(text, options = {}) {
  const safeText = typeof text === "string" ? text : "";
  const lineStarts = buildLineStarts(safeText);
  const { maskedText, maskedSpans, format } = maskDocument(safeText, options);
  const tokens = scanTokens(maskedText, safeText, lineStarts);

  const sentences = [];
  const paragraphs = [];

  if (tokens.length > 0) {
    let paraId = 0;
    let paraStartSent = 0;
    let sentStartTok = 0;
    let inQuote = false;

    for (let idx = 0; idx < tokens.length; idx++) {
      const tok = tokens[idx];
      const nextTok = tokens[idx + 1] ?? null;

      if (idx > sentStartTok && (tok.blankLineBefore || tok.hasHardBoundaryBefore)) {
        // Flush previous sentence before this boundary if not already flushed
        const prevSlice = tokens.slice(sentStartTok, idx);
        const sStart = prevSlice[0].start;
        const sEnd = prevSlice[prevSlice.length - 1].end;
        const sRaw = safeText.slice(sStart, sEnd);
        const sMask = maskedText.slice(sStart, sEnd).replace(/\u0000/g, " ");
        const detected = detectLanguage(sMask);
        const wordTokens = prevSlice.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");
        const asciiCount = prevSlice.filter((t) => t.isAsciiIcelandicCandidate).length;
        const hasIsLetter = prevSlice.some((t) => t.hasIcelandicLetter);
        const sentId = sentences.length;
        for (const t of prevSlice) {
          t.sentenceId = sentId;
          t.paragraphId = paraId;
        }
        sentences.push({
          id: sentId,
          paragraphId: paraId,
          start: sStart,
          end: sEnd,
          tokenStart: sentStartTok,
          tokenEnd: idx,
          raw: sRaw,
          lang: detected.lang,
          langScore: detected.score,
          wordCount: wordTokens.length,
          hasAsciiIcelandic: detected.lang === "is" && !hasIsLetter && asciiCount >= 2,
          inQuote,
        });
        sentStartTok = idx;

        if (tok.blankLineBefore || tok.hasHardBoundaryBefore) {
          paragraphs.push({
            id: paraId,
            start: sentences[paraStartSent].start,
            end: sentences[sentences.length - 1].end,
            sentenceStart: paraStartSent,
            sentenceEnd: sentences.length,
          });
          paraId++;
          paraStartSent = sentences.length;
        }
      }

      if (tok.kind === "quote-open" || tok.kind === "quote-open-en") inQuote = true;
      else if (tok.kind === "quote-close" || tok.kind === "quote-close-en") inQuote = false;

      if (shouldSplitAfterToken(tokens, idx)) {
        const endIdx = idx + 1;
        const slice = tokens.slice(sentStartTok, endIdx);
        const sStart = slice[0].start;
        const sEnd = slice[slice.length - 1].end;
        const sRaw = safeText.slice(sStart, sEnd);
        const sMask = maskedText.slice(sStart, sEnd).replace(/\u0000/g, " ");
        const detected = detectLanguage(sMask);
        const wordTokens = slice.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");
        const asciiCount = slice.filter((t) => t.isAsciiIcelandicCandidate).length;
        const hasIsLetter = slice.some((t) => t.hasIcelandicLetter);
        const sentId = sentences.length;
        for (const t of slice) {
          t.sentenceId = sentId;
          t.paragraphId = paraId;
        }
        const startsQuoted = slice[0].kind === "quote-open" || slice[0].kind === "quote-open-en";
        sentences.push({
          id: sentId,
          paragraphId: paraId,
          start: sStart,
          end: sEnd,
          tokenStart: sentStartTok,
          tokenEnd: endIdx,
          raw: sRaw,
          lang: detected.lang,
          langScore: detected.score,
          wordCount: wordTokens.length,
          hasAsciiIcelandic: detected.lang === "is" && !hasIsLetter && asciiCount >= 2,
          inQuote: startsQuoted || inQuote,
        });
        sentStartTok = endIdx;

        if (!nextTok || nextTok.blankLineBefore || nextTok.hasHardBoundaryBefore) {
          paragraphs.push({
            id: paraId,
            start: sentences[paraStartSent].start,
            end: sentences[sentences.length - 1].end,
            sentenceStart: paraStartSent,
            sentenceEnd: sentences.length,
          });
          paraId++;
          paraStartSent = sentences.length;
        }
      }
    }
  }

  // Strip internal blankLineBefore property from emitted tokens for a crisp public shape
  for (const t of tokens) delete t.blankLineBefore;

  return {
    text: safeText,
    maskedText,
    format,
    lineStarts,
    maskedSpans,
    tokens,
    sentences,
    paragraphs,
    offsetToLineCol: (index) => offsetToLineCol(lineStarts, index),
  };
}
