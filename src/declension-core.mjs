// Pure browser-safe declension engine for Icelandic names (zero node:* imports).
//
// Icelandic nouns change with the case. A name like "Kári" declines like a
// weak masculine noun: Kári (nf), Kára (þf), Kára (þgf), Kára (ef). So
// "prófaðu Kári" and "frá Kári" are wrong, "prófaðu Kára" and "frá Kára" are right.
// Grammar tools know the words in BÍN; they do not know your new brand. Here you
// tell the checker the name and its pattern or forms, and it flags wrong cases
// after governing words (including with curated intervening adjectives) as well as
// impossible forms like "Káru".
//
// No BÍN data is used or shipped. All patterns are small rule-based morphology
// formulas. For irregular words, look them up at https://bin.arnastofnun.is/ and
// pass explicit "forms".

import { LB, escapeRe, maskAddresses, lineCol, keepCase } from "./text.mjs";

export const CASES = ["nf", "þf", "þgf", "ef"];
export const CASE_NAMES = { nf: "nefnifall", þf: "þolfall", þgf: "þágufall", ef: "eignarfall" };

export const PATTERNS = Object.freeze({
  "veikt-kk-i": {
    label: "Veikt karlkyn (-i)",
    description: "Weak masculine ending in -i (-i, -a, -a, -a)",
    example: "Kári -> Kári, Kára, Kára, Kára",
  },
  "veikt-kvk-a": {
    label: "Veikt kvenkyn (-a)",
    description: "Weak feminine ending in -a with u-umlaut (-a, -u, -u, -u)",
    example: "Saga -> Saga, Sögu, Sögu, Sögu",
  },
  "sterkt-kk-ur": {
    label: "Sterkt karlkyn (-ur)",
    description: "Strong masculine ending in -ur (-ur, -, -i, -s)",
    example: "Ólafur -> Ólafur, Ólaf, Ólafi, Ólafs",
  },
  "sterkt-kk-0": {
    label: "Sterkt karlkyn (0)",
    description: "Strong masculine with zero ending (-, -, -i, -s)",
    example: "Jón -> Jón, Jón, Jóni, Jóns",
  },
  "sterkt-kk-ll": {
    label: "Sterkt karlkyn (-ll/-nn)",
    description: "Strong masculine ending in -ll or -nn (-ll/-nn, -l/-n, -li/-ni, -ls/-ns)",
    example: "Páll -> Páll, Pál, Páli, Páls",
  },
  "sterkt-kvk-0": {
    label: "Sterkt kvenkyn (0)",
    description: "Strong feminine with zero ending (-, -, -, -ar)",
    example: "Sól -> Sól, Sól, Sól, Sólar",
  },
  "sterkt-kvk-u": {
    label: "Sterkt kvenkyn (-u)",
    description: "Strong feminine taking -u in accusative/dative with u-umlaut (-, -u, -u, -ar)",
    example: "Guðrún -> Guðrún, Guðrúnu, Guðrúnu, Guðrúnar",
  },
  "sterkt-hk-0": {
    label: "Sterkt hvorugkyn (0)",
    description: "Strong neuter with zero ending (-, -, -i, -s)",
    example: "Hraun -> Hraun, Hraun, Hrauni, Hrauns",
  },
  "sterkt-hk-i": {
    label: "Sterkt hvorugkyn (-i)",
    description: "Strong neuter ending in -i (-i, -i, -i, -is)",
    example: "Kerfi -> Kerfi, Kerfi, Kerfi, Kerfis",
  },
});

const MAX_MODIFIERS = 2;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const SPACE_CHAR_RE = /\s/;
const NOM_DETERMINERS = new Set(["hin", "hið", "þessi", "þetta"]);
const HTML_BOUNDARY_TAG_RE =
  /^<\/?(?:p|div|section|article|header|footer|main|nav|aside|h[1-6]|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|blockquote|pre|figure|figcaption|form|fieldset|legend|button|label|select|option|textarea|br|hr|head|title|body|caption|details|summary|dialog)(?=[\s/>])|^<\/a(?=[\s>])/i;
// Short a/A that is the final vowel nucleus of the stem (followed only by 0+ consonants,
// never another vowel and never part of diphthongs like au, ai, ae).
const FINAL_SHORT_A_RE = /([aA])((?:(?![aáeéiíoóuúyýæöAÁEÉIÍOÓUÚYÝÆÖ])\p{L})*)$/u;

function isAllCaps(word) {
  return word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase();
}

function isLowerFirst(word) {
  return word.length > 0 && word[0] === word[0].toLowerCase() && word[0] !== word[0].toUpperCase();
}

function suffixFor(word, suffix) {
  return isAllCaps(word) ? suffix.toUpperCase() : suffix;
}

function uUmlaut(stem) {
  return stem.replace(FINAL_SHORT_A_RE, (_, a, tail) => (a === "A" ? "Ö" : "ö") + tail);
}

function normSpace(s) {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * The four case forms of a name from a rule-based pattern or explicit forms.
 * Supported patterns are listed in PATTERNS. Pass forms: { nf, þf, þgf, ef } for irregular nouns.
 */
export function formsOf({ name, pattern, forms, invariant = false } = {}) {
  if (forms) {
    const out = {};
    for (const c of CASES) {
      if (typeof forms[c] !== "string" || forms[c].trim().length === 0) {
        throw new Error(`${name || forms.nf || "name"}: forms needs non-empty ${CASES.join(", ")}`);
      }
      out[c] = forms[c].trim();
    }
    return out;
  }
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error("formsOf needs a non-empty name or explicit forms");
  }
  const clean = name.trim();
  if (invariant) {
    return { nf: clean, þf: clean, þgf: clean, ef: clean };
  }
  const suf = (s) => suffixFor(clean, s);

  if (pattern === "veikt-kk-i") {
    if (!/i$/i.test(clean)) throw new Error(`${clean}: pattern veikt-kk-i needs a name ending in -i`);
    if (clean.length <= 1) throw new Error(`${clean}: pattern veikt-kk-i needs a non-empty stem before -i`);
    const stem = clean.slice(0, -1);
    const a = isAllCaps(clean) ? "A" : keepCase(clean.slice(-1), "a");
    return { nf: clean, þf: stem + a, þgf: stem + a, ef: stem + a };
  }
  if (pattern === "veikt-kvk-a") {
    if (!/a$/i.test(clean)) throw new Error(`${clean}: pattern veikt-kvk-a needs a name ending in -a`);
    if (clean.length <= 1) throw new Error(`${clean}: pattern veikt-kvk-a needs a non-empty stem before -a`);
    const stem = uUmlaut(clean.slice(0, -1));
    const u = isAllCaps(clean) ? "U" : keepCase(clean.slice(-1), "u");
    return { nf: clean, þf: stem + u, þgf: stem + u, ef: stem + u };
  }
  if (pattern === "sterkt-kk-ur") {
    if (!/ur$/i.test(clean)) throw new Error(`${clean}: pattern sterkt-kk-ur needs a name ending in -ur`);
    if (clean.length <= 2) throw new Error(`${clean}: pattern sterkt-kk-ur needs a non-empty stem before -ur`);
    const stem = clean.slice(0, -2);
    return { nf: clean, þf: stem, þgf: stem + suf("i"), ef: stem + suf("s") };
  }
  if (pattern === "sterkt-kk-0") {
    return { nf: clean, þf: clean, þgf: clean + suf("i"), ef: clean + suf("s") };
  }
  if (pattern === "sterkt-kk-ll") {
    if (!/(?:ll|nn)$/i.test(clean)) throw new Error(`${clean}: pattern sterkt-kk-ll needs a name ending in -ll or -nn`);
    if (clean.length <= 2) throw new Error(`${clean}: pattern sterkt-kk-ll needs a non-empty stem before -ll or -nn`);
    const stem = clean.slice(0, -1);
    return { nf: clean, þf: stem, þgf: stem + suf("i"), ef: stem + suf("s") };
  }
  if (pattern === "sterkt-kvk-0") {
    return { nf: clean, þf: clean, þgf: clean, ef: clean + suf("ar") };
  }
  if (pattern === "sterkt-kvk-u") {
    const um = uUmlaut(clean);
    const u = suf("u");
    return { nf: clean, þf: um + u, þgf: um + u, ef: clean + suf("ar") };
  }
  if (pattern === "sterkt-hk-0") {
    return { nf: clean, þf: clean, þgf: clean + suf("i"), ef: clean + suf("s") };
  }
  if (pattern === "sterkt-hk-i") {
    if (!/i$/i.test(clean)) throw new Error(`${clean}: pattern sterkt-hk-i needs a name ending in -i`);
    if (clean.length <= 1) throw new Error(`${clean}: pattern sterkt-hk-i needs a non-empty stem before -i`);
    return { nf: clean, þf: clean, þgf: clean, ef: clean + suf("s") };
  }
  throw new Error(`${clean}: unknown pattern "${pattern}". Use one of ${Object.keys(PATTERNS).join(", ")}, or give explicit forms`);
}

/**
 * Forms that are never valid for a name: feminine forms for weak masculine -i names
 * ("Káru", "Káran") plus any custom wrongForms listed on the name entry.
 */
export function wrongFormsOf({ name, pattern, wrongForms } = {}) {
  const out = [];
  const clean = typeof name === "string" ? name.trim() : "";
  if (pattern === "veikt-kk-i" && clean.length > 1 && /i$/i.test(clean)) {
    const stem = clean.slice(0, -1);
    const um = uUmlaut(stem);
    const suf = (s) => suffixFor(clean, s);
    out.push(
      um + suf("u"),
      stem + suf("u"),
      stem + suf("an"),
      um + suf("una"),
      um + suf("unni"),
      um + suf("unnar"),
    );
  }
  if (Array.isArray(wrongForms)) {
    for (const w of wrongForms) {
      if (typeof w === "string" && w.trim()) out.push(w.trim());
    }
  }
  return [...new Set(out)];
}

/**
 * Blank HTML tags/scripts/styles/comments (keeping exact indices and newlines) and turn
 * structural HTML boundaries plus masked web/email addresses into \u0000 sentinels so
 * governors cannot jump across block tags, closing links, scripts/styles, or URLs.
 */
function prepareText(text, fileName, maskedText) {
  if (typeof maskedText === "string" && maskedText.length === text.length) {
    return maskedText;
  }
  const isHtml = /\.html?$/i.test(fileName || "");
  let base = text;
  if (isHtml) {
    const blankBoundary = (m) => m.replace(/[^\n]/g, "\u0000");
    const blankSpace = (m) => m.replace(/[^\n]/g, " ");
    base = text
      .replace(/<style(?=[\s>])[\s\S]*?<\/style\s*>/gi, blankBoundary)
      .replace(/<script(?=[\s>])[\s\S]*?<\/script\s*>/gi, blankBoundary)
      .replace(/<!--[\s\S]*?-->/g, blankSpace)
      .replace(/<[^>]*>/g, (m) => (HTML_BOUNDARY_TAG_RE.test(m) ? blankBoundary(m) : blankSpace(m)));
  }
  const spaceVisible = isHtml ? base.replace(/\u0000/g, " ") : base;
  const masked = maskAddresses(spaceVisible);
  if (masked === spaceVisible) return base;
  let out = "";
  for (let i = 0; i < base.length; i++) {
    out += spaceVisible[i] === masked[i] ? base[i] : "\u0000";
  }
  return out;
}

/**
 * Read up to maxTokens whitespace-separated word tokens right before pos.
 * Stops at punctuation or masked-address sentinels.
 */
function precedingTokens(str, pos, maxTokens) {
  const rev = [];
  let i = pos;
  while (rev.length < maxTokens && i > 0) {
    const wsEnd = i;
    while (i > 0 && SPACE_CHAR_RE.test(str[i - 1])) i--;
    if (i === wsEnd || i === 0) break;
    if (!WORD_CHAR_RE.test(str[i - 1])) break;
    const end = i;
    while (i > 0 && WORD_CHAR_RE.test(str[i - 1])) i--;
    const raw = str.slice(i, end);
    rev.push({ start: i, end, raw, lower: raw.toLowerCase() });
  }
  return rev.reverse();
}

function findLongestGovernorEndingAt(tokens, endIdx, byWord, maxGovWords) {
  const maxLen = Math.min(maxGovWords, endIdx);
  for (let len = maxLen; len >= 1; len--) {
    const slice = tokens.slice(endIdx - len, endIdx);
    const key = slice.map((t) => t.lower).join(" ");
    const gov = byWord.get(key);
    if (gov) return { gov, govTokens: slice };
  }
  return null;
}

function matchGovernor(tokens, byWord, modifierSet, maxGovWords) {
  if (!tokens.length || !byWord.size) return null;
  const n = tokens.length;
  const maxM = Math.min(MAX_MODIFIERS, n - 1);

  for (let m = 0; m <= maxM; m++) {
    if (m > 0 && !modifierSet.has(tokens[n - m].lower)) break;

    const found = findLongestGovernorEndingAt(tokens, n - m, byWord, maxGovWords);
    if (!found) continue;

    // Skip "opna" as a verb governor when preceded by nominative definite determiners
    // ("Hin opna Saga er góð", "Hið opna Hraun"), where it is a weak nominative adjective.
    const govStartIdx = n - m - found.govTokens.length;
    if (
      found.govTokens.length === 1 &&
      found.gov.kind === "verb" &&
      found.govTokens[0].lower === "opna" &&
      govStartIdx > 0 &&
      NOM_DETERMINERS.has(tokens[govStartIdx - 1].lower)
    ) {
      continue;
    }

    // When a single-word verb governor is also a curated adjective modifier (like "opna"),
    // prefer an earlier non-"að" governor ("frá opna Kári" -> gov "frá", mod "opna"),
    // while keeping the verb after infinitive marker "að" ("að opna Kári" -> gov "opna").
    if (
      found.govTokens.length === 1 &&
      found.gov.kind === "verb" &&
      modifierSet.has(found.govTokens[0].lower) &&
      m < maxM
    ) {
      let override = null;
      for (let m2 = m + 1; m2 <= maxM; m2++) {
        if (!modifierSet.has(tokens[n - m2].lower)) break;
        const earlier = findLongestGovernorEndingAt(tokens, n - m2, byWord, maxGovWords);
        if (earlier) {
          if (earlier.govTokens.length === 1 && earlier.govTokens[0].lower === "að") break;
          override = { ...earlier, modTokens: tokens.slice(n - m2, n) };
          break;
        }
      }
      if (override) return override;
    }

    return { ...found, modTokens: tokens.slice(n - m, n) };
  }
  return null;
}

function overlaps(start, end, occupied) {
  for (const [s, e] of occupied) {
    if (start < e && end > s) return true;
  }
  return false;
}

function wrongFormHits(prepared, text, list, occupied) {
  const allValidLower = new Set();
  for (const n of list) {
    for (const c of CASES) {
      const key = normSpace(n.forms[c]);
      if (key) allValidLower.add(key);
    }
  }

  // Compile one combined longest-first wrong-form table across all names, excluding
  // any form that is a valid inflected form of any name in the list.
  const byWrongForm = new Map();
  for (const n of list) {
    for (const w of wrongFormsOf(n)) {
      const key = normSpace(w);
      if (!key || allValidLower.has(key)) continue;
      if (!byWrongForm.has(key)) byWrongForm.set(key, []);
      const bucket = byWrongForm.get(key);
      if (!bucket.includes(n)) bucket.push(n);
    }
  }
  if (!byWrongForm.size) return [];

  const patterns = [...byWrongForm.keys()]
    .sort((a, b) => b.length - a.length)
    .map((w) => escapeRe(w).replace(/ /g, "\\s+"));
  const re = new RegExp(`${LB}(${patterns.join("|")})(?![\\p{L}\\p{N}_])(?!\\.[\\p{L}])(?!-[\\p{L}])`, "giu");

  const hits = [];
  for (const m of prepared.matchAll(re)) {
    const start = m.index;
    const end = start + m[1].length;
    if (overlaps(start, end, occupied)) continue;
    const found = text.slice(start, end);
    const key = normSpace(m[1]);
    const candidates = (byWrongForm.get(key) || []).filter((n) => n.anyCase || !isLowerFirst(found));
    if (!candidates.length) continue;

    const n = candidates[0];
    occupied.push([start, end]);
    const expected = [...new Set(["þf", "þgf", "ef"].map((c) => keepCase(found, n.forms[c])))];
    const formsList = `${n.forms.nf}, ${n.forms.þf}, ${n.forms.þgf}, ${n.forms.ef}`;
    const message =
      n.pattern === "veikt-kk-i"
        ? `"${found}" er ekki til sem beyging af ${n.forms.nf} (karlkynsorð: ${formsList}), svo "${expected.join("\" eða \"")}"`
        : `"${found}" er ekki gild beyging af ${n.forms.nf} (${formsList}), svo "${expected.join("\" eða \"")}"`;
    hits.push({
      index: start,
      ...lineCol(text, start),
      governor: null,
      found,
      expected,
      cases: ["þf", "þgf", "ef"],
      level: "error",
      message,
    });
  }
  return hits;
}

function compile(names, governors, modifiers) {
  const list = names.map((n) => ({ ...n, forms: formsOf(n) }));
  const byWord = new Map();
  let maxGovWords = 1;
  for (const g of governors) {
    if (typeof g?.word !== "string") continue;
    const key = normSpace(g.word);
    if (!key) continue;
    byWord.set(key, g);
    const words = key.split(" ").length;
    if (words > maxGovWords) maxGovWords = words;
  }
  const modifierSet = new Set();
  for (const mod of modifiers) {
    if (typeof mod === "string" && mod.trim()) modifierSet.add(mod.trim().toLowerCase());
  }

  // Index all distinct case forms of every name, longest first, so multi-word names
  // ("Kári Pro") and longer inflected forms ("Húsi") match before shorter prefixes.
  const byForm = new Map();
  for (const entry of list) {
    for (const c of CASES) {
      const key = normSpace(entry.forms[c]);
      if (!key) continue;
      if (!byForm.has(key)) byForm.set(key, []);
      const bucket = byForm.get(key);
      if (!bucket.includes(entry)) bucket.push(entry);
    }
  }
  const formPatterns = [...byForm.keys()]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((f) => escapeRe(f).replace(/ /g, "\\s+"));

  // The name must stand alone: not part of a longer word, not a domain (example.com), not a compound (Kári-spjall).
  const formRe = formPatterns.length
    ? new RegExp(`${LB}(${formPatterns.join("|")})(?![\\p{L}\\p{N}_])(?!\\.[\\p{L}])(?!-[\\p{L}])`, "giu")
    : null;

  return { list, byWord, modifierSet, maxGovWords, byForm, formRe };
}

/**
 * Every place where a name stands in the wrong case after a governing word (optionally with
 * up to 2 curated intervening modifiers), plus impossible forms like "Káru".
 * Returns [{ index, line, column, governor, modifier?, found, expected, cases, level, message }].
 */
export function checkDeclension(text, { names, governors = [], modifiers = [], fileName, maskedText } = {}) {
  if (!names?.length) throw new Error("checkDeclension needs names, e.g. [{ name: 'Kári', pattern: 'veikt-kk-i' }]");
  const { list, byWord, modifierSet, maxGovWords, byForm, formRe } = compile(names, governors, modifiers);
  const prepared = prepareText(text, fileName, maskedText);
  const hits = [];
  const occupied = [];

  if (byWord.size > 0 && formRe) {
    const maxTokens = maxGovWords + MAX_MODIFIERS + 1;
    for (const m of prepared.matchAll(formRe)) {
      const at = m.index;
      const found = text.slice(at, at + m[1].length);
      const foundNorm = normSpace(m[1]);
      const candidates = (byForm.get(foundNorm) || []).filter((n) => n.anyCase || !isLowerFirst(found));
      if (!candidates.length) continue;

      const tokens = precedingTokens(prepared, at, maxTokens);
      const match = matchGovernor(tokens, byWord, modifierSet, maxGovWords);
      if (!match) continue;

      const { gov, govTokens, modTokens } = match;
      // Valid if the matched form matches any governed case of any candidate name.
      if (candidates.some((n) => gov.cases.some((c) => normSpace(n.forms[c]) === foundNorm))) continue;

      const name = candidates[0];
      const expected = [...new Set(gov.cases.map((c) => keepCase(found, name.forms[c])))];
      const isNom = candidates.some((n) => normSpace(n.forms.nf) === foundNorm);
      const isWarnCase =
        Array.isArray(gov.warnCases) &&
        candidates.some((n) => gov.warnCases.some((c) => typeof n.forms[c] === "string" && normSpace(n.forms[c]) === foundNorm));
      const isWarn = Boolean((gov.ambiguous && isNom) || isWarnCase);
      const warnNote =
        isWarnCase && gov.warnReason
          ? gov.warnReason
          : isNom && gov.ambiguous
            ? gov.ambiguous
            : gov.warnReason || gov.ambiguous || "";
      const govText = govTokens.map((t) => t.raw).join(" ");
      const modText = modTokens.length ? modTokens.map((t) => t.raw).join(" ") : null;
      const phrase = modText ? `${govText} ${modText} ${found}` : `${govText} ${found}`;
      const caseWords = gov.cases.map((c) => CASE_NAMES[c]).join(" eða ");

      const hit = {
        index: at,
        ...lineCol(text, at),
        governor: govText,
        ...(modText ? { modifier: modText } : {}),
        found,
        expected,
        cases: gov.cases,
        level: isWarn ? "warning" : "error",
        message:
          `"${phrase}": "${govText}" stýrir ${caseWords}, svo "${expected.join("\" eða \"")}"` +
          (isWarn && warnNote ? ` (athugaðu: ${warnNote})` : ""),
      };
      hits.push(hit);
      occupied.push([at, at + found.length]);
    }
  }

  hits.push(...wrongFormHits(prepared, text, list, occupied));
  return hits.sort((a, b) => a.index - b.index);
}

/** The text with every error fixed that has one right answer. Warnings and two-way cases are left for a person. */
export function fixDeclension(text, options) {
  const hits = checkDeclension(text, options).filter((h) => h.level === "error" && h.expected.length === 1);
  let out = text;
  for (const h of hits.sort((a, b) => b.index - a.index)) {
    out = out.slice(0, h.index) + h.expected[0] + out.slice(h.index + h.found.length);
  }
  return out;
}
