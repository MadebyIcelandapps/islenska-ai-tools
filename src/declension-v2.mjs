// Module 2: Algorithmic Icelandic declension, full regular inflection (17 patterns)
// and MIT-clean compound-head resolution. Zero node:* imports, zero BÍN data.

import { CASES, PATTERNS, formsOf, wrongFormsOf, checkDeclension, fixDeclension } from "./declension-core.mjs";

export { CASES, PATTERNS, formsOf, wrongFormsOf, checkDeclension, fixDeclension };

export const PATTERNS_V2 = Object.freeze({
  ...PATTERNS,
  "veikt-kk-ari": { gender: "kk", label: "Veikt karlkyn (-ari)", example: "bakari -> bakarar / bökurum" },
  "veikt-kk-andi": { gender: "kk", label: "Veikt karlkyn (-andi)", example: "notandi -> notendur / notendum" },
  "veikt-kvk-i": { gender: "kvk", label: "Veikt kvenkyn (-i)", example: "tækni -> tækni (óbeygjanlegt)" },
  "veikt-hk-a": { gender: "hk", label: "Veikt hvorugkyn (-a)", example: "hjarta -> hjörtu / hjörtum" },
  "sterkt-kk-ar": { gender: "kk", label: "Sterkt karlkyn (-ur, ef -ar)", example: "staður -> staðir / staðar" },
  "sterkt-kk-ir": { gender: "kk", label: "Sterkt karlkyn (-ir)", example: "læknir -> lækni / læknis / læknar" },
  "sterkt-kk-sync": { gender: "kk", label: "Sterkt karlkyn (brottfall)", example: "lykill -> lykli / lyklar" },
  "sterkt-kvk-un": { gender: "kvk", label: "Sterkt kvenkyn (-un)", example: "pöntun -> pantanir / pöntunum" },
});

const PATTERN_GENDER = {
  "veikt-kk-i": "kk",
  "veikt-kk-ari": "kk",
  "veikt-kk-andi": "kk",
  "veikt-kvk-a": "kvk",
  "veikt-kvk-i": "kvk",
  "veikt-hk-a": "hk",
  "sterkt-kk-ur": "kk",
  "sterkt-kk-ar": "kk",
  "sterkt-kk-ir": "kk",
  "sterkt-kk-0": "kk",
  "sterkt-kk-ll": "kk",
  "sterkt-kk-sync": "kk",
  "sterkt-kvk-0": "kvk",
  "sterkt-kvk-u": "kvk",
  "sterkt-kvk-un": "kvk",
  "sterkt-hk-0": "hk",
  "sterkt-hk-i": "hk",
};

const VOWELS = "aáeéiíoóuúyýæöAÁEÉIÍOÓUÚYÝÆÖ";
const CONS_CLUSTER = `(?:(?![${VOWELS}])\\p{L})`;
const FINAL_SHORT_A_RE = new RegExp(`(?<![aAeE])([aA])(${CONS_CLUSTER}*)$`, "u");
const POLY_PENULT_A_RE = new RegExp(`([aA])(${CONS_CLUSTER}+)([aA])([rðlnRÐLN])$`, "u");
const UNSTRESSED_FINAL_A_RE = new RegExp(`([${VOWELS}]${CONS_CLUSTER}+)([aA])([rðlnRÐLN])$`, "u");
const FINAL_SHORT_O_UMLAUT_RE = new RegExp(`([öÖ])(${CONS_CLUSTER}*)$`, "u");
const SYNCOPE_RE = /([aA]|[iI]|[uU])([rlnRLN])$/u;
const HAS_VOWEL_RE = /[aáeéiíoóuúyýæö]/i;

/**
 * Two-stage Icelandic u-umlaut.
 * - Single-syllable / final stressed short a -> ö (sag -> sög, barn -> börn, dag -> dög).
 * - Polysyllabic unstressed -ar/-að/-al/-an before u-ending: unstressed a -> u and
 *   preceding stressed short a -> ö (markað -> mörkuð, bakar -> bökur, hérað -> héruð).
 */
export function applyUUmlaut(stem, { polysyllabicBeforeU = false } = {}) {
  if (polysyllabicBeforeU) {
    if (POLY_PENULT_A_RE.test(stem)) {
      return stem.replace(POLY_PENULT_A_RE, (_, a1, mid, a2, c) => {
        const first = a1 === "A" ? "Ö" : "ö";
        const second = a2 === "A" ? "U" : "u";
        return first + mid + second + c;
      });
    }
    if (UNSTRESSED_FINAL_A_RE.test(stem)) {
      return stem.replace(UNSTRESSED_FINAL_A_RE, (_, pre, a2, c) => pre + (a2 === "A" ? "U" : "u") + c);
    }
  }
  return stem.replace(FINAL_SHORT_A_RE, (_, a, tail) => (a === "A" ? "Ö" : "ö") + tail);
}

/** Reverse u-umlaut for sterkt-kvk-un plurals (pönt -> pant, könn -> kann, bók -> bók). */
export function reverseUUmlaut(stem) {
  return stem.replace(FINAL_SHORT_O_UMLAUT_RE, (_, o, tail) => (o === "Ö" ? "A" : "a") + tail);
}

/** Syncope (brottfall): drops unstressed a/i/u before final r/l/n before vowel endings. */
export function applySyncope(stem) {
  if (!SYNCOPE_RE.test(stem)) return stem;
  const reduced = stem.replace(SYNCOPE_RE, "$2");
  return HAS_VOWEL_RE.test(reduced) ? reduced : stem;
}

/** Attach the Icelandic postposed definite article to an indefinite inflected form. */
export function attachDefinite(indefForm, gender, number, caseName, { defShort = false } = {}) {
  const lower = indefForm.toLowerCase();
  const endsUnstressedV = /[iau]$/i.test(lower) && lower.length > 2;
  const shortJoin = endsUnstressedV || defShort;

  if (number === "sg") {
    if (gender === "kk") {
      if (caseName === "nf" || caseName === "þf") return indefForm + (shortJoin ? "nn" : "inn");
      if (caseName === "þgf") return indefForm + "num";
      return indefForm + (shortJoin ? "ns" : "ins");
    }
    if (gender === "kvk") {
      if (caseName === "nf") return indefForm + (shortJoin ? "n" : "in");
      if (caseName === "þf") return indefForm + (shortJoin ? "na" : "ina");
      if (caseName === "þgf") return indefForm + (shortJoin ? "nni" : "inni");
      return indefForm + (shortJoin ? "nnar" : "innar");
    }
    // hk
    if (caseName === "nf" || caseName === "þf") return indefForm + (shortJoin ? "ð" : "ið");
    if (caseName === "þgf") return indefForm + (shortJoin ? "nu" : "inu");
    return indefForm + (shortJoin ? "ns" : "ins");
  }

  // Plural
  if (caseName === "þgf") {
    return indefForm.endsWith("m") ? indefForm.slice(0, -1) + "num" : indefForm + "num";
  }
  if (caseName === "ef") {
    return indefForm + "nna";
  }
  if (gender === "kk") {
    if (caseName === "nf") {
      // Consonant-ending irregular plurals without -r (e.g. "menn" -> "mennirnir") take "-irnir".
      return /[rR]$/.test(indefForm) || /[aáeéiíoóuúyýæö]$/i.test(indefForm)
        ? indefForm + "nir"
        : indefForm + "irnir";
    }
    return /[rR]$/.test(indefForm) || /[aáeéiíoóuúyýæö]$/i.test(indefForm)
      ? indefForm + "na"
      : indefForm + "ina";
  }
  if (gender === "kvk") {
    return indefForm + "nar";
  }
  // hk pl nf/þf
  return indefForm + (shortJoin ? "n" : "in");
}

function makeDefQuad(indef, gender, number, opts) {
  if (!indef) return undefined;
  return {
    nf: attachDefinite(indef.nf, gender, number, "nf", opts),
    þf: attachDefinite(indef.þf, gender, number, "þf", opts),
    þgf: attachDefinite(indef.þgf, gender, number, "þgf", opts),
    ef: attachDefinite(indef.ef, gender, number, "ef", opts),
  };
}

/**
 * Compute full singular + plural, indefinite + definite paradigm for any of the 17 patterns,
 * explicit 4-case forms, or invariant foreign brand names.
 */
export function inflectNoun({ name, pattern, gender, forms, invariant = false, extra = {} } = {}) {
  const clean = typeof name === "string" ? name.trim() : forms?.nf?.trim() || "";
  if (!clean) throw new Error("inflectNoun needs a non-empty name or explicit forms");

  if (invariant) {
    const quad = { nf: clean, þf: clean, þgf: clean, ef: clean };
    return { lemma: clean, gender: gender ?? "hk", invariant: true, sgIndef: quad, sgDef: quad };
  }

  const resolvedGender = gender ?? PATTERN_GENDER[pattern] ?? "hk";
  let sgIndef = extra.sgIndef ? { ...extra.sgIndef } : null;
  let plIndef = extra.plIndef ? { ...extra.plIndef } : null;

  if (forms) {
    sgIndef = { nf: forms.nf, þf: forms.þf, þgf: forms.þgf, ef: forms.ef };
  } else if (!sgIndef) {
    switch (pattern) {
      case "veikt-kk-i": {
        const stem = clean.slice(0, -1);
        sgIndef = { nf: clean, þf: stem + "a", þgf: stem + "a", ef: stem + "a" };
        plIndef ??= { nf: stem + "ar", þf: stem + "a", þgf: applyUUmlaut(stem) + "um", ef: stem + "a" };
        break;
      }
      case "veikt-kk-ari": {
        const stem = clean.slice(0, -1); // bakar
        sgIndef = { nf: clean, þf: stem + "a", þgf: stem + "a", ef: stem + "a" };
        plIndef ??= {
          nf: stem + "ar",
          þf: stem + "a",
          þgf: applyUUmlaut(stem, { polysyllabicBeforeU: true }) + "um",
          ef: stem + "a",
        };
        break;
      }
      case "veikt-kk-andi": {
        const base = clean.slice(0, -4); // not
        const stem = clean.slice(0, -1); // notand
        sgIndef = { nf: clean, þf: stem + "a", þgf: stem + "a", ef: stem + "a" };
        plIndef ??= { nf: base + "endur", þf: base + "endur", þgf: base + "endum", ef: base + "enda" };
        break;
      }
      case "veikt-kvk-a": {
        const stem = clean.slice(0, -1);
        const um = applyUUmlaut(stem);
        sgIndef = { nf: clean, þf: um + "u", þgf: um + "u", ef: um + "u" };
        plIndef ??= { nf: um + "ur", þf: um + "ur", þgf: um + "um", ef: stem + "a" };
        break;
      }
      case "veikt-kvk-i": {
        sgIndef = { nf: clean, þf: clean, þgf: clean, ef: clean };
        break;
      }
      case "veikt-hk-a": {
        const stem = clean.slice(0, -1);
        const um = applyUUmlaut(stem);
        sgIndef = { nf: clean, þf: clean, þgf: clean, ef: clean };
        plIndef ??= { nf: um + "u", þf: um + "u", þgf: um + "um", ef: stem + "na" };
        break;
      }
      case "sterkt-kk-ur": {
        const stem = clean.slice(0, -2);
        const um = applyUUmlaut(stem, { polysyllabicBeforeU: true });
        sgIndef = { nf: clean, þf: stem, þgf: stem + "i", ef: stem + "s" };
        plIndef ??= { nf: stem + "ar", þf: stem + "a", þgf: um + "um", ef: stem + "a" };
        break;
      }
      case "sterkt-kk-ar": {
        const stem = clean.endsWith("ur") ? clean.slice(0, -2) : clean;
        const um = applyUUmlaut(stem, { polysyllabicBeforeU: true });
        sgIndef = { nf: clean, þf: stem, þgf: stem, ef: stem + "ar" };
        plIndef ??= { nf: stem + "ir", þf: stem + "i", þgf: um + "um", ef: stem + "a" };
        break;
      }
      case "sterkt-kk-ir": {
        const stem = clean.slice(0, -2);
        sgIndef = { nf: clean, þf: stem + "i", þgf: stem + "i", ef: stem + "is" };
        plIndef ??= { nf: stem + "ar", þf: stem + "a", þgf: applyUUmlaut(stem) + "um", ef: stem + "a" };
        break;
      }
      case "sterkt-kk-0": {
        const um = applyUUmlaut(clean, { polysyllabicBeforeU: true });
        const gen = /ss$/i.test(clean) ? clean : clean + "s";
        sgIndef = { nf: clean, þf: clean, þgf: extra.datNoI ? clean : clean + "i", ef: gen };
        plIndef ??= { nf: clean + "ar", þf: clean + "a", þgf: um + "um", ef: clean + "a" };
        break;
      }
      case "sterkt-kk-ll": {
        const stem = clean.slice(0, -1);
        const um = applyUUmlaut(stem, { polysyllabicBeforeU: true });
        sgIndef = { nf: clean, þf: stem, þgf: extra.datNoI ? stem : stem + "i", ef: stem + "s" };
        plIndef ??= { nf: stem + "ar", þf: stem + "a", þgf: um + "um", ef: stem + "a" };
        break;
      }
      case "sterkt-kk-sync": {
        const acc = /(?:ll|nn)$/i.test(clean) ? clean.slice(0, -1) : clean;
        const sync = applySyncope(acc);
        const umSync = applyUUmlaut(sync);
        sgIndef = { nf: clean, þf: acc, þgf: sync + "i", ef: acc + "s" };
        plIndef ??= { nf: sync + "ar", þf: sync + "a", þgf: umSync + "um", ef: sync + "a" };
        break;
      }
      case "sterkt-kvk-0": {
        const plEnd = extra.pl === "ar" ? "ar" : "ir";
        const um = applyUUmlaut(clean);
        sgIndef = { nf: clean, þf: clean, þgf: clean, ef: clean + "ar" };
        plIndef ??= { nf: clean + plEnd, þf: clean + plEnd, þgf: um + "um", ef: clean + "a" };
        break;
      }
      case "sterkt-kvk-u": {
        const um = applyUUmlaut(clean);
        sgIndef = { nf: clean, þf: um + "u", þgf: um + "u", ef: clean + "ar" };
        plIndef ??= { nf: clean + "ar", þf: clean + "ar", þgf: um + "um", ef: clean + "a" };
        break;
      }
      case "sterkt-kvk-un": {
        const stem = clean.slice(0, -2); // pönt, bók
        const rev = reverseUUmlaut(stem); // pant, bók
        sgIndef = { nf: clean, þf: clean, þgf: clean, ef: clean + "ar" };
        plIndef ??= { nf: rev + "anir", þf: rev + "anir", þgf: clean + "um", ef: rev + "ana" };
        break;
      }
      case "sterkt-hk-0": {
        const um = applyUUmlaut(clean, { polysyllabicBeforeU: true });
        const gen = /ss$/i.test(clean) ? clean : clean + "s";
        sgIndef = { nf: clean, þf: clean, þgf: clean + "i", ef: gen };
        plIndef ??= { nf: um, þf: um, þgf: um + "um", ef: clean + "a" };
        break;
      }
      case "sterkt-hk-i": {
        const stem = clean.slice(0, -1);
        sgIndef = { nf: clean, þf: clean, þgf: clean, ef: clean + "s" };
        plIndef ??= { nf: clean, þf: clean, þgf: applyUUmlaut(stem) + "um", ef: stem + "a" };
        break;
      }
      default:
        sgIndef = formsOf({ name: clean, pattern });
    }
  }

  const defOpts = { defShort: Boolean(extra.defShort) };
  const sgDef = extra.sgDef ? { ...extra.sgDef } : makeDefQuad(sgIndef, resolvedGender, "sg", defOpts);
  const plDef = extra.plDef ? { ...extra.plDef } : makeDefQuad(plIndef, resolvedGender, "pl", defOpts);
  return {
    lemma: clean,
    gender: resolvedGender,
    ...(extra.pluralOnly ? {} : { sgIndef, sgDef }),
    ...(plIndef ? { plIndef, plDef } : {}),
  };
}

// 11 productive Icelandic derivational suffixes (checked when head index has no match).
const DERIVATIONAL_SUFFIXES = [
  { lemmaSuffix: "ing", minWordLen: 6, gender: "kvk", pattern: "sterkt-kvk-u" },
  { lemmaSuffix: "ung", minWordLen: 6, gender: "kvk", pattern: "sterkt-kvk-u" },
  { lemmaSuffix: "un", minWordLen: 5, gender: "kvk", pattern: "sterkt-kvk-un", exclude: new Set(["hún", "rún"]) },
  { lemmaSuffix: "leiki", minWordLen: 7, gender: "kk", pattern: "veikt-kk-i" },
  { lemmaSuffix: "skapur", minWordLen: 8, gender: "kk", pattern: "sterkt-kk-ar" },
  { lemmaSuffix: "andi", minWordLen: 6, gender: "kk", pattern: "veikt-kk-andi" },
  { lemmaSuffix: "ari", minWordLen: 6, gender: "kk", pattern: "veikt-kk-ari" },
  { lemmaSuffix: "ingur", minWordLen: 7, gender: "kk", pattern: "sterkt-kk-ur" },
  { lemmaSuffix: "ungur", minWordLen: 7, gender: "kk", pattern: "sterkt-kk-ur" },
  { lemmaSuffix: "isti", minWordLen: 6, gender: "kk", pattern: "veikt-kk-i" },
  { lemmaSuffix: "semi", minWordLen: 6, gender: "kvk", pattern: "veikt-kvk-i" },
  { lemmaSuffix: "elsi", minWordLen: 6, gender: "hk", pattern: "sterkt-hk-i" },
  { lemmaSuffix: "sla", minWordLen: 6, gender: "kvk", pattern: "veikt-kvk-a" },
];

function buildDerivationalIndex() {
  const map = new Map();
  for (const spec of DERIVATIONAL_SUFFIXES) {
    // Use dummy prefix "xx" to generate exact suffix surface inflections cleanly.
    const p = inflectNoun({ name: "xx" + spec.lemmaSuffix, gender: spec.gender, pattern: spec.pattern });
    const buckets = [
      ["sg", false, p.sgIndef],
      ["sg", true, p.sgDef],
      ["pl", false, p.plIndef],
      ["pl", true, p.plDef],
    ];
    for (const [number, definite, quad] of buckets) {
      if (!quad) continue;
      for (const c of CASES) {
        const surf = quad[c].slice(2).toLowerCase();
        if (surf.length < 3) continue;
        const key = `${surf}\0${spec.gender}\0${number}\0${definite ? 1 : 0}`;
        let entry = map.get(key);
        if (!entry) {
          entry = {
            suffix: surf,
            lemmaSuffix: spec.lemmaSuffix,
            minWordLen: spec.minWordLen,
            gender: spec.gender,
            number,
            definite,
            cases: [],
            exclude: spec.exclude,
          };
          map.set(key, entry);
        }
        if (!entry.cases.includes(c)) entry.cases.push(c);
      }
    }
  }
  const bySuffix = new Map();
  for (const entry of map.values()) {
    let arr = bySuffix.get(entry.suffix);
    if (!arr) {
      arr = [];
      bySuffix.set(entry.suffix, arr);
    }
    arr.push(entry);
  }
  const lengths = [...new Set([...bySuffix.keys()].map((k) => k.length))].sort((a, b) => b - a);
  return { bySuffix, lengths };
}

const DERIV_INDEX = buildDerivationalIndex();

/**
 * Compile the ~220 MIT-clean compound head specs into an O(1) reverse-surface map.
 * Accepts either { heads, stopList } or raw heads array.
 */
export function buildHeadIndex(headsInput, stopListInput = []) {
  const heads = Array.isArray(headsInput) ? headsInput : headsInput?.heads ?? [];
  const stopList = new Set((Array.isArray(headsInput) ? stopListInput : headsInput?.stopList ?? []).map((w) => w.toLowerCase()));
  const exactMap = new Map();
  const suffixMap = new Map();
  const byLemma = new Map();

  for (const item of heads) {
    const [lemma, gender, pattern, extra] = Array.isArray(item)
      ? item
      : [item.lemma, item.gender, item.pattern, item.extra];
    const paradigm = inflectNoun({ name: lemma, gender, pattern, extra: extra ?? {} });
    byLemma.set(lemma.toLowerCase(), paradigm);

    const grouped = new Map();
    const register = (quad, number, definite) => {
      if (!quad) return;
      for (const c of CASES) {
        const surf = quad[c].toLowerCase();
        const k = `${surf}\0${number}\0${definite ? 1 : 0}`;
        let rec = grouped.get(k);
        if (!rec) {
          rec = { head: lemma, gender, number, definite, cases: [], pattern };
          grouped.set(k, rec);
        }
        if (!rec.cases.includes(c)) rec.cases.push(c);
      }
    };
    register(paradigm.sgIndef, "sg", false);
    register(paradigm.sgDef, "sg", true);
    register(paradigm.plIndef, "pl", false);
    register(paradigm.plDef, "pl", true);

    for (const [k, rec] of grouped) {
      const surf = k.split("\0")[0];
      let ex = exactMap.get(surf);
      if (!ex) {
        ex = [];
        exactMap.set(surf, ex);
      }
      ex.push(rec);
      if (surf.length >= 3) {
        let sx = suffixMap.get(surf);
        if (!sx) {
          sx = [];
          suffixMap.set(surf, sx);
        }
        sx.push(rec);
      }
    }
  }

  const maxSuffixLen = [...suffixMap.keys()].reduce((m, s) => Math.max(m, s.length), 0);
  return { exactMap, suffixMap, byLemma, stopList, maxSuffixLen };
}

/**
 * Resolve an unknown Icelandic compound noun by matching its rightmost head noun.
 * Returns the highest-confidence MorphAnalysis or null.
 */
export function resolveCompoundHead(surface, headIndex) {
  if (!surface || !headIndex) return null;
  const lower = surface.toLowerCase();
  if (headIndex.stopList.has(lower)) return null;

  // Hyphenated compound (e.g. "Kári-appið"): resolve directly on the rightmost segment.
  if (lower.includes("-")) {
    const parts = lower.split("-");
    const right = parts[parts.length - 1];
    const prefix = parts.slice(0, -1).join("-") + "-";
    const exact = headIndex.exactMap.get(right);
    if (exact?.length) {
      const best = exact[0];
      return {
        surface,
        lemma: prefix + best.head,
        head: best.head,
        prefix,
        gender: best.gender,
        number: best.number,
        cases: [...best.cases],
        definite: best.definite,
        source: "compound-head",
        confidence: 0.96,
      };
    }
  }

  // Exact head match
  const exact = headIndex.exactMap.get(lower);
  if (exact?.length) {
    const best = exact[0];
    return {
      surface,
      lemma: best.head,
      head: best.head,
      prefix: "",
      gender: best.gender,
      number: best.number,
      cases: [...best.cases],
      definite: best.definite,
      source: "head-exact",
      confidence: 0.98,
    };
  }

  // Longest-suffix compound-head match (require prefix >= 2 chars with a vowel, suffix >= 4 chars).
  const maxLen = Math.min(headIndex.maxSuffixLen, lower.length - 2);
  for (let len = maxLen; len >= 4; len--) {
    const tail = lower.slice(lower.length - len);
    const matches = headIndex.suffixMap.get(tail);
    if (!matches?.length) continue;
    const prefix = lower.slice(0, lower.length - len);
    if (prefix.length < 2 || !HAS_VOWEL_RE.test(prefix)) continue;
    const best = matches[0];
    return {
      surface,
      lemma: prefix + best.head,
      head: best.head,
      prefix,
      gender: best.gender,
      number: best.number,
      cases: [...best.cases],
      definite: best.definite,
      source: "compound-head",
      confidence: 0.92,
    };
  }

  return null;
}

/**
 * Analyze a noun surface form via:
 *   1. Configured brand/name specs (incl. invariant & hyphenated head resolution)
 *   2. Exact head-table lookup
 *   3. Longest-suffix compound-head match
 *   4. Productive derivational suffix fallback
 * Returns all candidate MorphAnalysis objects (empty array when abstaining).
 */
export function analyzeNoun(surface, { headIndex = null, names = [] } = {}) {
  if (!surface || typeof surface !== "string") return [];
  const lower = surface.toLowerCase();
  const out = [];

  // 1. Hyphenated compound (e.g. "Kári-appið") takes its gender/case from the rightmost head.
  if (lower.includes("-") && headIndex) {
    const parts = lower.split("-");
    const right = parts[parts.length - 1];
    const prefix = parts.slice(0, -1).join("-") + "-";
    const exactRight = headIndex.exactMap.get(right);
    if (exactRight?.length) {
      for (const rec of exactRight) {
        out.push({
          surface,
          lemma: prefix + rec.head,
          head: rec.head,
          prefix,
          gender: rec.gender,
          number: rec.number,
          cases: [...rec.cases],
          definite: rec.definite,
          source: "compound-head",
          confidence: 0.96,
        });
      }
      return out;
    }
  }

  // 2. Configured names
  for (const spec of names) {
    const p = inflectNoun(spec);
    const matchedCases = CASES.filter((c) => p.sgIndef[c].toLowerCase() === lower);
    if (matchedCases.length) {
      out.push({
        surface,
        lemma: p.lemma,
        head: p.lemma,
        prefix: "",
        gender: p.gender,
        number: "sg",
        cases: matchedCases,
        definite: false,
        source: "configured",
        confidence: 1.0,
      });
    }
  }
  if (out.length) return out;

  // 3. Exact head match
  if (headIndex) {
    const exact = headIndex.exactMap.get(lower);
    if (exact?.length) {
      for (const rec of exact) {
        out.push({
          surface,
          lemma: rec.head,
          head: rec.head,
          prefix: "",
          gender: rec.gender,
          number: rec.number,
          cases: [...rec.cases],
          definite: rec.definite,
          source: "head-exact",
          confidence: 0.98,
        });
      }
      return out;
    }

    // 4. Compound-head match
    const comp = resolveCompoundHead(surface, headIndex);
    if (comp) {
      const tail = lower.slice(comp.prefix.length);
      const matches = headIndex.suffixMap.get(tail) ?? [];
      for (const rec of matches) {
        out.push({
          surface,
          lemma: comp.prefix + rec.head,
          head: rec.head,
          prefix: comp.prefix,
          gender: rec.gender,
          number: rec.number,
          cases: [...rec.cases],
          definite: rec.definite,
          source: "compound-head",
          confidence: 0.92,
        });
      }
      return out;
    }
  }

  // 5. Productive derivational suffix fallback
  if (!headIndex?.stopList?.has(lower)) {
    for (const len of DERIV_INDEX.lengths) {
      if (lower.length < len + 2) continue;
      const tail = lower.slice(lower.length - len);
      const entries = DERIV_INDEX.bySuffix.get(tail);
      if (!entries) continue;
      const stem = lower.slice(0, lower.length - len);
      if (!HAS_VOWEL_RE.test(stem)) continue;
      for (const e of entries) {
        if (lower.length < e.minWordLen) continue;
        if (e.exclude?.has(lower)) continue;
        out.push({
          surface,
          lemma: stem + e.lemmaSuffix,
          head: stem + e.lemmaSuffix,
          prefix: "",
          gender: e.gender,
          number: e.number,
          cases: [...e.cases],
          definite: e.definite,
          source: "derivational-suffix",
          confidence: 0.85,
        });
      }
      if (out.length) return out;
    }
  }

  return out;
}
