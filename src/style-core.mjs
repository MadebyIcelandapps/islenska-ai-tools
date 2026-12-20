// Pure browser-safe style checker and rewriter (zero node:* imports).
//
// Works on rule arrays loaded from JSON (see src/style.mjs for Node file
// loading). Checks Icelandic copy (and any user-supplied custom rules) against
// coinage, calque, stiff-word, grammar, jargon and ad-speak rules.

import { LB, RB, escapeRe, maskAddresses, visibleText, lineCol, lineAt, keepCase } from "./text.mjs";
import { detectLanguage } from "./language.mjs";

/** Validate a parsed rules object ({ rules, lang? }) or array of rule objects. */
export function validateRules(source) {
  const rules = Array.isArray(source) ? source : source?.rules;
  if (!Array.isArray(rules)) throw new TypeError("rules must be an array");
  for (const r of rules) {
    if (!r.id || !r.why || !r.pattern) throw new Error(`a rule needs id, why and pattern: ${JSON.stringify(r).slice(0, 80)}`);
    if (r.scope && !["all", "product"].includes(r.scope)) throw new Error(`${r.id}: scope is "all" or "product"`);
  }
  return source?.lang ? rules.map((r) => ({ lang: source.lang, ...r })) : rules;
}

const compiled = new Map();
/** The rule's pattern as a global RegExp, with {LB} and {RB} expanded. */
export function compileRule(rule) {
  const flags = rule.flags ?? "iu";
  const src = rule.pattern.replaceAll("{LB}", LB).replaceAll("{RB}", RB);
  const key = src + "/" + flags;
  if (!compiled.has(key)) compiled.set(key, new RegExp(src, flags.includes("g") ? flags : flags + "g"));
  const re = compiled.get(key);
  re.lastIndex = 0;
  return re;
}

const ICELANDIC_LETTERS = /[þðæöÞÐÆÖ]/;
// Distinctive Icelandic words (not English, Danish, Spanish, French or German)
// so short lines without þ, ð, æ or ö still read as Icelandic under lang "auto".
const ICELANDIC_DISTINCT =
  /(?<!\p{L})(?:okkur|ykkur|okkar|ykkar|ekki|aldrei|alltaf|einn|eitt|tekur|svarar|gestum|gestir|velkomin|velkominn|velkomnir|velkomnar|hentar|henta|litlum|lítil|lítill|sendu|finndu|fylgdu|smelltu|bóka|bókun|bókanir|móttaka|vefurinn|vefnum|appinu|nýtt|nýr|nýja|finnst|gistihús|gistihúsum|gistiheimili|rafpóst|netfang|verðskrá|áskrift|uppsetning|vinnulag|eiginleiki|innsýn|yfirlit|krónur|króna|krónum|íslandi|ísland|íslensku|íslenska|skáldar|giskar|byltingarkennd|vantar|mér|janúar|febrúar|apríl|maí|júní|júlí|ágúst|október|nóvember|desember)(?!\p{L})/iu;
// A short question like "Er sókn innifalin?" has no þ, ð, æ or ö: an accented vowel counts when a common
// Icelandic word is on the line too (Spanish "confirmó ella" has the vowel but not the word).
const ACCENTED = /[áéíóúýÁÉÍÓÚÝ]/;
const ICELANDIC_WORD =
  /(?<!\p{L})(?:er|eru|og|að|ég|hvar|hvað|hvernig|hvenær|getur|má|fyrir|með|frá|til|ekki|hægt|án|hjá|úr|sem|aftur|strax|bara|líka|mjög|oft|núna|hér|þar|eftir|yfir|undir)(?!\p{L})/iu;
const looksIcelandic = (line) =>
  ICELANDIC_LETTERS.test(line) ||
  ICELANDIC_DISTINCT.test(line) ||
  (ACCENTED.test(line) && ICELANDIC_WORD.test(line));

const LANG_NEUTRAL_IDS = new Set(["exclaim-double"]);

/**
 * Does a rule for this language belong on this line? A line read as Icelandic counts, and so does a short or
 * unclear line with Icelandic letters or words; an English, Danish or Spanish line does not. Language-neutral
 * punctuation rules (such as exclaim-double or custom rules with langNeutral: true) also run on short lines
 * of unknown language.
 */
function lineLanguageFits(rule, line) {
  if (!rule.lang) return true;
  const guess = detectLanguage(line).lang;
  const neutral = rule.langNeutral === true || LANG_NEUTRAL_IDS.has(rule.id);
  if (neutral && guess === "unknown") return true;
  if (rule.lang === "is") return guess === "is" || (guess === "unknown" && looksIcelandic(line));
  return guess === rule.lang;
}

const SEVERITY_RANK = { error: 2, warning: 1, warn: 1 };

/**
 * Every hit: [{ rule, severity, line, column, match, why, suggest, context }].
 * scope "all" (default) runs rules for every text; "product" also runs the product-copy rules.
 * fileName lets HTML be read as a visitor sees it (tags, style, script and comments skipped).
 * lang "auto" runs each rule only on lines in its language (an English page gets no Icelandic rules);
 * leave it out to run every rule on every line.
 * Identical hits across shared rule IDs are deduplicated by (rule, line, column, match), keeping highest severity.
 */
function buildLineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function fastLineCol(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - starts[lo] + 1 };
}

const PARAGRAPH_BREAK_RE = /\r?\n[ \t]*\r?\n/;

function resolveMasked(text, fileName, maskedText) {
  if (typeof maskedText === "string" && maskedText.length === text.length) return maskedText;
  return maskAddresses(visibleText(fileName, text));
}

function spanIsClean(text, masked, start, end) {
  if (end <= start) return false;
  const maskedSlice = masked.slice(start, end);
  if (maskedSlice.includes("\u0000")) return false;
  if (PARAGRAPH_BREAK_RE.test(maskedSlice)) return false;
  return text.slice(start, end) === maskedSlice;
}

export function checkStyle(text, { rules, scope = "all", fileName, lang, maskedText } = {}) {
  if (!Array.isArray(rules)) throw new TypeError("checkStyle requires a rules array");
  const masked = resolveMasked(text, fileName, maskedText);
  const lineStarts = buildLineIndex(text);
  const lineLangCache = new Map();
  const deduped = new Map();
  for (const rule of rules) {
    if ((rule.scope ?? "all") === "product" && scope !== "product") continue;
    for (const m of masked.matchAll(compileRule(rule))) {
      if (!m[0]) continue;
      const start = m.index;
      const end = start + m[0].length;
      if (!spanIsClean(text, masked, start, end)) continue;
      const pos = fastLineCol(lineStarts, start);
      const lineStart = lineStarts[pos.line - 1];
      const lineEnd = pos.line < lineStarts.length ? lineStarts[pos.line] - 1 : text.length;
      const line = text.slice(lineStart, lineEnd);
      if (rule.allowMarker && line.includes(rule.allowMarker)) continue;
      if (lang === "auto") {
        const cacheKey = `${rule.lang || ""}\0${rule.langNeutral === true || LANG_NEUTRAL_IDS.has(rule.id) ? 1 : 0}\0${pos.line}`;
        let fits = lineLangCache.get(cacheKey);
        if (fits === undefined) {
          fits = lineLanguageFits(rule, masked.slice(lineStart, lineEnd).replace(/\u0000/g, " "));
          lineLangCache.set(cacheKey, fits);
        }
        if (!fits) continue;
      }
      const hit = {
        rule: rule.id,
        severity: rule.severity ?? "error",
        ...pos,
        match: text.slice(start, end),
        why: rule.why,
        suggest: rule.suggest,
        context: line.trim().slice(0, 160),
      };
      const key = `${hit.rule}\0${hit.line}\0${hit.column}\0${hit.match}`;
      const prev = deduped.get(key);
      if (!prev || (SEVERITY_RANK[hit.severity] ?? 0) > (SEVERITY_RANK[prev.severity] ?? 0)) {
        deduped.set(key, hit);
      }
    }
  }
  return [...deduped.values()].sort((a, b) => a.line - b.line || a.column - b.column);
}

const replaceEntriesCache = new WeakMap();
function getReplaceEntries(rule) {
  let entries = replaceEntriesCache.get(rule);
  if (entries) return entries;
  entries = Object.entries(rule.replace ?? {})
    .sort((a, b) => b[0].length - a[0].length)
    .map(([from, to]) => {
      const body = escapeRe(from).replace(/\s+/g, "[ \\t]+");
      return {
        to,
        stickyRe: new RegExp(`${LB}${body}${RB}`, "yiu"),
        searchRe: new RegExp(`${LB}${body}${RB}`, "giu"),
      };
    });
  replaceEntriesCache.set(rule, entries);
  return entries;
}

/**
 * The text with every matched objective error rule's "replace" words swapped (capitals kept,
 * addresses, HTML markup, allow-marked lines, foreign lines, paragraph breaks and opt-in
 * warning-only preset rules untouched).
 * Only spans validated by the owning rule's pattern are rewritten.
 * Byte for byte the same when nothing matched.
 */
export function rewriteStyle(text, { rules, scope = "all", fileName, lang, maskedText } = {}) {
  if (!Array.isArray(rules)) throw new TypeError("rewriteStyle requires a rules array");
  const masked = resolveMasked(text, fileName, maskedText);
  const candidates = [];

  for (const rule of rules) {
    if ((rule.scope ?? "all") === "product" && scope !== "product") continue;
    // Opt-in tone presets and warning-only rules never auto-rewrite.
    if (rule.preset || (rule.severity ?? "error") !== "error") continue;
    const entries = getReplaceEntries(rule);
    if (!entries.length) continue;
    for (const m of masked.matchAll(compileRule(rule))) {
      if (!m[0]) continue;
      const hitStart = m.index;
      const hitEnd = hitStart + m[0].length;
      if (!spanIsClean(text, masked, hitStart, hitEnd)) continue;
      const line = lineAt(text, hitStart);
      if (rule.allowMarker && line.includes(rule.allowMarker)) continue;
      if (lang === "auto" && !lineLanguageFits(rule, lineAt(masked, hitStart).replace(/\u0000/g, " "))) continue;

      let matched = null;
      for (const entry of entries) {
        entry.stickyRe.lastIndex = hitStart;
        const rm = entry.stickyRe.exec(masked);
        if (rm && rm[0].length > 0) {
          const start = rm.index;
          const end = start + rm[0].length;
          if (spanIsClean(text, masked, start, end)) {
            matched = { start, end, to: entry.to };
            break;
          }
        }
      }
      if (!matched) {
        for (const entry of entries) {
          entry.searchRe.lastIndex = hitStart;
          let rm;
          while ((rm = entry.searchRe.exec(masked)) !== null) {
            if (rm.index >= hitEnd) break;
            const start = rm.index;
            const end = start + rm[0].length;
            if (end <= hitEnd && spanIsClean(text, masked, start, end)) {
              matched = { start, end, to: entry.to };
              break;
            }
          }
          if (matched) break;
        }
      }
      if (matched) candidates.push(matched);
    }
  }

  if (!candidates.length) return text;
  candidates.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const chosen = [];
  for (const c of candidates) {
    if (!chosen.some((e) => c.start < e.end && c.end > e.start)) chosen.push(c);
  }
  chosen.sort((a, b) => a.start - b.start);

  let out = "";
  let last = 0;
  for (const { start, end, to } of chosen) {
    const original = text.slice(start, end);
    out += text.slice(last, start) + keepCase(original, to);
    last = end;
  }
  return out + text.slice(last);
}
