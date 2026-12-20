// Numbers, clock times and dates in Icelandic and English text, and whether
// each one can be traced to the facts or the customer's own message.
//
// Icelandic writes 24.900 for twenty-four thousand nine hundred and 114,5 for a
// decimal; English writes 24,900 and 114.5. Icelandic also writes clock times
// with a dot ("kl. 15.00", "10.00-14.00") and dates as "3. desember 2026" or
// "03.12.2026". A reply that turns 24.900 kr. into 24,900 ISK or "3. desember
// 2026" into "03.12.2026" states the same fact; a reply that says 29.900 or
// 0 kr. invented one.

import { lineCol, maskAddresses, visibleText } from "./text.mjs";

const MONTHS = new Map([
  ["janúar", 1], ["januar", 1], ["jan", 1],
  ["febrúar", 2], ["februar", 2], ["feb", 2],
  ["mars", 3], ["mar", 3],
  ["apríl", 4], ["april", 4], ["apr", 4],
  ["maí", 5], ["mai", 5],
  ["júní", 6], ["juni", 6],
  ["júlí", 7], ["juli", 7],
  ["ágúst", 8], ["agust", 8],
  ["september", 9], ["sept", 9], ["sep", 9],
  ["október", 10], ["oktober", 10], ["okt", 10],
  ["nóvember", 11], ["november", 11], ["nóv", 11], ["nov", 11],
  ["desember", 12], ["des", 12],
]);

const FULL_MONTHS = "janúar|januar|febrúar|februar|mars|apríl|april|maí|mai|júní|juni|júlí|juli|ágúst|agust|september|október|oktober|nóvember|november|desember";
const ABBR_MONTHS = "jan|feb|mar|apr|sept|sep|okt|nóv|nov|des";

const WRITTEN_DATE_RANGE = new RegExp(
  `(?<![\\p{L}\\p{N}])((\\d{1,2})\\.(?:\\s*([-–])\\s*|\\s+(til|og|eða)\\s+))((\\d{1,2})\\.\\s+(?:(${FULL_MONTHS})(?![\\p{L}\\p{N}])|(${ABBR_MONTHS})\\.(?![\\p{L}\\p{N}]))(?:\\s+(1[89]\\d\\d|2[01]\\d\\d)(?![\\p{L}\\p{N}]))?)`,
  "giu",
);
const WRITTEN_DATE = new RegExp(
  `(?<![\\p{L}\\p{N}])(\\d{1,2})\\.\\s+(?:(${FULL_MONTHS})(?![\\p{L}\\p{N}])|(${ABBR_MONTHS})\\.(?![\\p{L}\\p{N}]))(?:\\s+(1[89]\\d\\d|2[01]\\d\\d)(?![\\p{L}\\p{N}]))?`,
  "giu",
);
const DOTTED_FULL_DATE = /(?<![\p{L}\p{N}.,:])(\d{1,2})\.(\d{1,2})\.(1[89]\d\d|2[01]\d\d)(?![\p{L}\p{N}])/gu;
const ISO_DATE = /(?<![\p{L}\p{N}-])(1[89]\d\d|2[01]\d\d)-(\d{2})-(\d{2})(?![\p{L}\p{N}-])/gu;
const DOTTED_SHORT_DATE = /(?<![\p{L}\p{N}.,:])(\d{1,2})\.(0[1-9]|1[0-2])\.(?![\p{N}])/gu;

const COLON_CLOCK = /(?<![\p{L}\p{N}])(\d{1,2}):(\d{2})(?![\p{N}])/gu;
const KL_DOT_CLOCK =
  /(?<![\p{L}\p{N}])(?:kl\.?|klukkan)\s+(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d)(?:\s*(?:[-–]|(?:til|og|eða)(?![\p{L}\p{N}])(?:\s+(?:kl\.?|klukkan))?)\s*(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d))?/giu;
const RANGE_DOT_CLOCK = /(?<![\p{L}\p{N}.,€$£])(\d{1,2})\.(\d{2})\s*[-–]\s*(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d)/gu;
const BEFORE_CURRENCY = /(?:(?<![\p{L}\p{N}])(?:EUR|USD|GBP|ISK|DKK|NOK|SEK|CHF|CAD|AUD|kr\.?)|[€$£])\s*$/iu;
const BEFORE_CLOCK = /(?<![\p{L}\p{N}])(?:kl\.\s*|kl\s+|klukkan\s+)$/iu;
const AFTER_UNIT = /^\s*(?:EUR|USD|GBP|ISK|DKK|NOK|SEK|CHF|CAD|AUD|kr\.?|€|\$|£|%|kg|g|mg|km|m|cm|mm|l|ml|klst\.?|mín\.?|min\.?|sek\.?|sec\.?|hrs?\.?|hours?|°[CF]?)(?![\p{L}\p{N}])/iu;

const GENERAL_NUMBER =
  /(?<![\p{L}\p{N}])([1-9]\d{0,2}(?:\.\d{3})+,\d+|[1-9]\d{0,2}(?:,\d{3})+\.\d+|[1-9]\d{0,2}(?:[\u00a0\u202f]\d{3})+(?:[.,]\d+|(?![.,\u00a0\u202f]?\d))|[1-9]\d{0,2}(?:\.\d{3})+(?![.,\u00a0\u202f]?\d)|[1-9]\d{0,2}(?:,\d{3})+(?![.,\u00a0\u202f]?\d)|\d+[.,]\d+|\d+)/gu;

const pad2 = (n) => String(n).padStart(2, "0");

function isValidClock(h, m) {
  const hh = Number(h);
  const mm = Number(m);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function isValidDate(day, month, year) {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year === null ? true : year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const max = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
  return day <= max;
}

function overlaps(spans, start, end) {
  for (const [s, e] of spans) {
    if (start < e && end > s) return true;
  }
  return false;
}

function findClocks(masked) {
  const clocks = [];
  const spans = [];

  for (const m of masked.matchAll(COLON_CLOCK)) {
    if (!isValidClock(m[1], m[2])) continue;
    const start = m.index;
    const end = start + m[0].length;
    spans.push([start, end]);
    clocks.push({ raw: m[0], value: `${pad2(m[1])}:${m[2]}`, index: start, end });
  }

  for (const m of masked.matchAll(KL_DOT_CLOCK)) {
    const raw1 = `${m[1]}.${m[2]}`;
    const idx1 = m.index + m[0].indexOf(raw1);
    const end1 = idx1 + raw1.length;
    if (isValidClock(m[1], m[2]) && !overlaps(spans, idx1, end1)) {
      spans.push([idx1, end1]);
      clocks.push({ raw: raw1, value: `${pad2(m[1])}:${m[2]}`, index: idx1, end: end1 });
    }
    if (m[3] && m[4]) {
      const raw2 = `${m[3]}.${m[4]}`;
      const idx2 = m.index + m[0].length - raw2.length;
      const end2 = idx2 + raw2.length;
      if (isValidClock(m[3], m[4]) && !overlaps(spans, idx2, end2)) {
        spans.push([idx2, end2]);
        clocks.push({ raw: raw2, value: `${pad2(m[3])}:${m[4]}`, index: idx2, end: end2 });
      }
    }
  }

  for (const m of masked.matchAll(RANGE_DOT_CLOCK)) {
    if (!isValidClock(m[1], m[2]) || !isValidClock(m[3], m[4])) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (overlaps(spans, start, end)) continue;
    if (BEFORE_CURRENCY.test(masked.slice(0, start))) continue;
    if (AFTER_UNIT.test(masked.slice(end))) continue;
    const raw1 = `${m[1]}.${m[2]}`;
    const raw2 = `${m[3]}.${m[4]}`;
    const idx1 = start;
    const idx2 = start + m[0].length - raw2.length;
    spans.push([idx1, idx1 + raw1.length], [idx2, idx2 + raw2.length]);
    clocks.push(
      { raw: raw1, value: `${pad2(m[1])}:${m[2]}`, index: idx1, end: idx1 + raw1.length },
      { raw: raw2, value: `${pad2(m[3])}:${m[4]}`, index: idx2, end: idx2 + raw2.length },
    );
  }

  return { clocks, spans };
}

function isSentenceFinal(text, end) {
  const after = text.slice(end);
  return /^[)"'»“”\]]*(?:$|\s*(?:\r?\n|$)|[ \t]+["'«„(\[]*\p{Lu})/u.test(after);
}

function findDates(masked, clockSpans) {
  const dates = [];
  const spans = [...clockSpans];

  const add = (raw, day, month, year, index, kind, rangeEnd = null) => {
    const end = index + raw.length;
    if (!isValidDate(day, month, year) || overlaps(spans, index, end)) return;
    const monthDay = `${pad2(month)}-${pad2(day)}`;
    const key = year !== null ? `${year}-${monthDay}` : monthDay;
    spans.push([index, end]);
    dates.push({ raw, day, month, year, key, monthDay, index, end, kind, rangeEnd });
  };

  for (const m of masked.matchAll(DOTTED_FULL_DATE)) {
    add(m[0], Number(m[1]), Number(m[2]), Number(m[3]), m.index, "numeric-full");
  }
  for (const m of masked.matchAll(ISO_DATE)) {
    add(m[0], Number(m[3]), Number(m[2]), Number(m[1]), m.index, "numeric-full");
  }
  for (const m of masked.matchAll(WRITTEN_DATE_RANGE)) {
    const day1 = Number(m[2]);
    const day2 = Number(m[6]);
    const monthName = (m[7] ?? m[8]).toLowerCase();
    const month = MONTHS.get(monthName);
    const year = m[9] ? Number(m[9]) : null;
    const isRange = Boolean(m[3]) || m[4]?.toLowerCase() === "til";
    if (isRange && day1 > day2) continue;
    if (!isValidDate(day1, month, year) || !isValidDate(day2, month, year)) continue;
    if (overlaps(spans, m.index, m.index + m[0].length)) continue;
    add(`${m[2]}.`, day1, month, year, m.index, "written", isRange ? day2 : null);
    add(m[5], day2, month, year, m.index + m[1].length, "written");
  }
  for (const m of masked.matchAll(WRITTEN_DATE)) {
    const monthName = (m[2] ?? m[3]).toLowerCase();
    const month = MONTHS.get(monthName);
    const year = m[4] ? Number(m[4]) : null;
    add(m[0], Number(m[1]), month, year, m.index, "written");
  }
  for (const m of masked.matchAll(DOTTED_SHORT_DATE)) {
    const before = masked.slice(0, m.index);
    if (BEFORE_CURRENCY.test(before) || BEFORE_CLOCK.test(before)) continue;
    const hasLeadingZeroDay = /^0[1-9]$/.test(m[1]);
    const promote = hasLeadingZeroDay || !isSentenceFinal(masked, m.index + m[0].length);
    add(m[0], Number(m[1]), Number(m[2]), null, m.index, promote ? "numeric-short" : "numeric-short-ambiguous");
  }

  dates.sort((a, b) => a.index - b.index);
  return dates;
}

function parseNumber(raw) {
  if (/[\u00a0\u202f]/.test(raw)) {
    return Number(raw.replace(/[\u00a0\u202f]/g, "").replace(",", "."));
  }
  if (raw.includes(".") && raw.includes(",")) {
    return raw.lastIndexOf(",") > raw.lastIndexOf(".")
      ? Number(raw.replace(/\./g, "").replace(",", "."))
      : Number(raw.replace(/,/g, ""));
  }
  if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(raw) || /^[1-9]\d{0,2}(?:,\d{3})+$/.test(raw)) {
    return Number(raw.replace(/[.,]/g, ""));
  }
  return Number(raw.replace(",", "."));
}

/**
 * [{ raw, day, month, year, key, monthDay, index, end }].
 * Parses Icelandic written dates and date ranges ("3. desember 2026",
 * "2. til 5. desember", "15. jan."), dotted numeric dates ("03.12.2026",
 * "03.12.") and ISO dates ("2026-12-03"). Addresses and clock times are skipped.
 */
export function extractDates(text) {
  const masked = maskAddresses(text);
  const { spans } = findClocks(masked);
  return findDates(masked, spans).map(({ kind: _k, rangeEnd: _r, ...d }) => d);
}

function extractNumbersFrom(masked, clocks, spans, dates) {
  const out = clocks.map(({ raw, value, index }) => ({ raw, value, index }));
  const claimed = [...spans];

  for (const d of dates) {
    if (d.kind !== "numeric-full" && d.kind !== "numeric-short") continue;
    claimed.push([d.index, d.end]);
    out.push({ raw: d.raw, value: d.key, index: d.index });
  }

  for (const m of masked.matchAll(GENERAL_NUMBER)) {
    let raw = m[1];
    let index = m.index;
    const end = index + raw.length;
    if (overlaps(claimed, index, end)) continue;

    let value = parseNumber(raw);
    // Attach a unary minus only when preceded by nothing or a delimiter that starts a value.
    if (index > 0 && (masked[index - 1] === "-" || masked[index - 1] === "\u2212")) {
      const prev = index > 1 ? masked[index - 2] : "";
      if (!prev || /[\s([{"'„«:;,\-–=/]/u.test(prev)) {
        raw = masked[index - 1] + raw;
        index -= 1;
        value = value === 0 ? 0 : -value;
      }
    }

    claimed.push([index, end]);
    out.push({ raw, value, index });
  }

  return out.sort((a, b) => a.index - b.index);
}

/**
 * [{ raw, value, index }]. value is a number, "hh:mm" for a clock time, or
 * "YYYY-MM-DD" / "MM-DD" for an unambiguous numeric date. Addresses are skipped.
 * Written dates like "3. desember" still yield the day number ({ value: 3 }).
 */
export function extractNumbers(text) {
  const masked = maskAddresses(text);
  const { clocks, spans } = findClocks(masked);
  const dates = findDates(masked, spans);
  return extractNumbersFrom(masked, clocks, spans, dates);
}

/**
 * The numbers in reply that appear in none of the sources.
 * Cross-matches dates across written, dotted and ISO formats.
 * allowUpTo: positive whole numbers from 1 up to this are free ("1 nótt");
 * allow: extra values that are fine.
 */
export function untracedNumbers(reply, sources, { allowUpTo = 1, allow = [] } = {}) {
  const known = new Set(allow.map(String));
  const knownDateKeys = new Set();
  const knownMonthDays = new Set();

  for (const a of allow) {
    const str = String(a);
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      knownDateKeys.add(str);
      knownMonthDays.add(str.slice(5));
    } else if (/^\d{2}-\d{2}$/.test(str)) {
      knownMonthDays.add(str);
    }
  }

  for (const s of sources) {
    const src = s ?? "";
    const masked = maskAddresses(src);
    const { clocks, spans } = findClocks(masked);
    const dates = findDates(masked, spans);
    for (const n of extractNumbersFrom(masked, clocks, spans, dates)) known.add(String(n.value));
    for (const d of dates) {
      const lastDay = d.rangeEnd ?? d.day;
      for (let day = d.day; day <= lastDay; day++) {
        const md = `${pad2(d.month)}-${pad2(day)}`;
        knownMonthDays.add(md);
        if (d.year !== null) knownDateKeys.add(`${d.year}-${md}`);
      }
    }
  }

  const replyMasked = maskAddresses(reply);
  const { clocks: replyClocks, spans: replyClockSpans } = findClocks(replyMasked);
  const replyDates = findDates(replyMasked, replyClockSpans);
  const isMatchedDate = (d) =>
    d.year !== null ? knownDateKeys.has(d.key) : knownMonthDays.has(d.monthDay);

  return extractNumbersFrom(replyMasked, replyClocks, replyClockSpans, replyDates).filter((n) => {
    const end = n.index + n.raw.length;
    const covering = replyDates.filter((d) => n.index >= d.index && end <= d.end);
    const writtenCovering = covering.filter((d) => d.kind === "written");
    if (writtenCovering.length > 0) {
      return !writtenCovering.some(isMatchedDate);
    }
    if (covering.some(isMatchedDate)) return false;
    if (known.has(String(n.value))) return false;
    if (typeof n.value === "number" && Number.isInteger(n.value) && n.value >= 1 && n.value <= allowUpTo) {
      return false;
    }
    return true;
  });
}

const INVALID_WRITTEN_DATE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(\\d{1,2})\\.\\s+(?:(${FULL_MONTHS})(?![\\p{L}\\p{N}])|(${ABBR_MONTHS})\\.(?![\\p{L}\\p{N}]))(?:\\s+(1[89]\\d\\d|2[01]\\d\\d)(?![\\p{L}\\p{N}]))?`,
  "giu",
);
const INVALID_DOTTED_DATE_RE = /(?<![\p{L}\p{N}.,:])(\d{1,2})\.(\d{1,2})\.(1[89]\d\d|2[01]\d\d)(?![\p{L}\p{N}])/gu;
const INVALID_ISO_DATE_RE = /(?<![\p{L}\p{N}-])(1[89]\d\d|2[01]\d\d)-(\d{2})-(\d{2})(?![\p{L}\p{N}-])/gu;
const INVALID_COLON_CLOCK_RE = /(?<![\p{L}\p{N}:])(\d{1,2}):(\d{2})(?![\p{N}:])/gu;
const INVALID_KL_DOT_CLOCK_RE = /(?<![\p{L}\p{N}])(?:kl\.?|klukkan)\s+(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d)/giu;
const ISK_PREFIX_RE = /(?<![\p{L}\p{N}])ISK\s+(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{2}))?(?![\p{L}\p{N}])/giu;
const ISK_FRACTION_KR_RE = /(?<![\p{L}\p{N}])(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+)[.,]00\s*kr\.?(?![\p{L}\p{N}])/giu;
const EN_PCT_DECIMAL_RE = /(?<![\p{L}\p{N}.])(\d+)\.(\d+)%(?![\p{L}\p{N}])/gu;

function formatIskSuggestion(intRaw) {
  const digits = intRaw.replace(/[.,]/g, "");
  return `${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")} kr.`;
}

/**
 * Validate Icelandic locale dates, clock times, ISK currency display and percentage decimals.
 * Returns structured Engine v2 diagnostics (never mutates digits automatically).
 */
export function validateLocaleNumbers(text, { lang = "is", fileName } = {}) {
  const vis = visibleText(fileName, text);
  const masked = maskAddresses(vis);
  const out = [];
  const seen = new Set();

  const pushDiag = (ruleId, severity, start, end, message, messageIs, suggest = null) => {
    const key = `${ruleId}:${start}:${end}`;
    if (seen.has(key)) return;
    seen.add(key);
    const pos = lineCol(text, start);
    const endPos = lineCol(text, Math.max(start, end - 1));
    out.push({
      id: key,
      ruleId,
      module: "numbers",
      category: "numbers",
      severity,
      confidence: severity === "error" ? 0.98 : 0.88,
      start,
      end,
      line: pos.line,
      col: pos.column,
      column: pos.column,
      endLine: endPos.line,
      endCol: endPos.column + 1,
      match: text.slice(start, end),
      message,
      messageIs,
      suggest,
      replacement: null,
      safeToAutoFix: false,
      source: "core",
    });
  };

  // 1. Impossible calendar dates (written, dotted, ISO)
  for (const m of masked.matchAll(INVALID_WRITTEN_DATE_RE)) {
    const day = Number(m[1]);
    const month = MONTHS.get((m[2] ?? m[3]).toLowerCase());
    const year = m[4] ? Number(m[4]) : null;
    if (!isValidDate(day, month, year)) {
      pushDiag(
        "numbers/impossible-date",
        "error",
        m.index,
        m.index + m[0].length,
        `Impossible calendar date "${m[0]}".`,
        `Ógild dagsetning: „${m[0]}“.`,
      );
    }
  }
  for (const m of masked.matchAll(INVALID_DOTTED_DATE_RE)) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (!isValidDate(day, month, year)) {
      pushDiag(
        "numbers/impossible-date",
        "error",
        m.index,
        m.index + m[0].length,
        `Impossible calendar date "${m[0]}".`,
        `Ógild dagsetning: „${m[0]}“.`,
      );
    }
  }
  for (const m of masked.matchAll(INVALID_ISO_DATE_RE)) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (!isValidDate(day, month, year)) {
      pushDiag(
        "numbers/impossible-date",
        "error",
        m.index,
        m.index + m[0].length,
        `Impossible ISO calendar date "${m[0]}".`,
        `Ógild dagsetning: „${m[0]}“.`,
      );
    }
  }

  // 2. Invalid clock times (hours > 23 or minutes > 59)
  for (const m of masked.matchAll(INVALID_COLON_CLOCK_RE)) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    const before = masked.slice(Math.max(0, m.index - 12), m.index);
    const hasKlCue = BEFORE_CLOCK.test(before);
    if (!isValidClock(h, min) && (hasKlCue || h <= 29)) {
      pushDiag(
        "numbers/invalid-clock",
        "error",
        m.index,
        m.index + m[0].length,
        `Invalid clock time "${m[0]}" (expected 00:00 to 23:59).`,
        `Ógildur tími: „${m[0]}“ (klukka þarf að vera 00:00 til 23:59).`,
      );
    }
  }
  for (const m of masked.matchAll(INVALID_KL_DOT_CLOCK_RE)) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (!isValidClock(h, min)) {
      const rawClock = `${m[1]}.${m[2]}`;
      const start = m.index + m[0].lastIndexOf(rawClock);
      pushDiag(
        "numbers/invalid-clock",
        "error",
        start,
        start + rawClock.length,
        `Invalid Icelandic dot clock "${rawClock}" (expected 00.00 to 23.59).`,
        `Ógildur tími: „${rawClock}“ (klukka þarf að vera 00.00 til 23.59).`,
      );
    }
  }

  // 3. Icelandic-specific ISK formatting & decimal percentages
  if (lang === "is") {
    for (const m of masked.matchAll(ISK_PREFIX_RE)) {
      const sug = formatIskSuggestion(m[1]);
      pushDiag(
        "numbers/isk-format",
        "warning",
        m.index,
        m.index + m[0].length,
        `Icelandic prices place "kr." after the amount with dot thousands (e.g. "${sug}").`,
        `Í íslenskum texta stendur „kr.“ á eftir upphæð með punktum í þúsundum (t.d. „${sug}“).`,
        sug,
      );
    }
    for (const m of masked.matchAll(ISK_FRACTION_KR_RE)) {
      const sug = formatIskSuggestion(m[1]);
      pushDiag(
        "numbers/isk-format",
        "warning",
        m.index,
        m.index + m[0].length,
        `Icelandic króna amounts normally omit zero decimals (e.g. "${sug}").`,
        `Íslenskar krónur eru yfirleitt skrifaðar án aura (t.d. „${sug}“).`,
        sug,
      );
    }
    for (const m of masked.matchAll(EN_PCT_DECIMAL_RE)) {
      const sug = `${m[1]},${m[2]}%`;
      pushDiag(
        "numbers/percent-decimal",
        "warning",
        m.index,
        m.index + m[0].length,
        `Icelandic uses a decimal comma in percentages ("${sug}"), not a decimal point.`,
        `Í íslensku er kommutákn notað í prósentum („${sug}“), ekki punktur.`,
        sug,
      );
    }
  }

  return out.sort((a, b) => a.start - b.start);
}

const KT_WEIGHTS = [3, 2, 7, 6, 5, 4, 3, 2];

/**
 * Opt-in Icelandic kennitala field validator (DDMMYY-RRMC or DDMMYYRRMC).
 * Never scans arbitrary prose; always returns a masked representation without raw digits.
 */
export function validateKennitala(raw) {
  const clean = typeof raw === "string" ? raw.trim().replace(/[-\s]/g, "") : "";
  if (!/^\d{10}$/.test(clean)) {
    return { valid: false, kind: null, masked: "invalid", reason: "must have 10 digits" };
  }
  const digits = [...clean].map(Number);
  const centuryDigit = digits[9];
  if (centuryDigit !== 9 && centuryDigit !== 0) {
    return { valid: false, kind: null, masked: "******-****", reason: "unsupported century digit" };
  }
  const year = (centuryDigit === 9 ? 1900 : 2000) + digits[4] * 10 + digits[5];
  const month = digits[2] * 10 + digits[3];
  const rawDay = digits[0] * 10 + digits[1];
  const isOrg = rawDay >= 41 && rawDay <= 71;
  const day = isOrg ? rawDay - 40 : rawDay;
  if (!isValidDate(day, month, year)) {
    return { valid: false, kind: null, masked: "******-****", reason: "invalid calendar date" };
  }
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += digits[i] * KT_WEIGHTS[i];
  const rem = sum % 11;
  const expected = rem === 0 ? 0 : 11 - rem;
  if (expected === 10 || expected !== digits[8]) {
    return { valid: false, kind: null, masked: "******-****", reason: "invalid mod-11 check digit" };
  }
  return {
    valid: true,
    kind: isOrg ? "organization" : "person",
    masked: "******-****",
  };
}
