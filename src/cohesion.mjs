// Module 5: Split-compound (sérritun) detector & paragraph-level pronoun gender consistency tracker.
// Pure browser-safe ESM (zero node:* imports).

import { tokenize } from "./tokenize.mjs";
import { analyzeNoun } from "./declension-v2.mjs";

const GENITIVE_DEF_RE = /(?:sins|arinnar|innar|nnar|anna|ns)$/i;
const GENITIVE_PREPS = new Set(["til", "vegna", "án", "milli", "auk", "meðal", "innan", "utan"]);
const GENITIVE_DETS = new Set([
  "þessarar", "þessa", "okkar", "ykkar", "þeirra", "hans", "hennar", "þess",
  "nýrrar", "nýs", "góðrar", "góðs", "tveggja", "þriggja", "fjögurra", "beggja",
  "allra", "hverrar", "hvers", "einnar", "eins",
]);
const VERB_HOMOGRAPH_T2 = new Set(["verð", "skrá", "tími", "ráð", "mál", "koma", "tala"]);
const NOM_PRONOUNS = new Set(["ég", "þú", "hann", "hún", "það", "við", "þið", "þeir", "þær", "þau"]);
const ADJECTIVE_T1 = new Set([
  "ný", "nýr", "nýja", "nýju", "nýtt", "góð", "góður", "góða", "góðu", "gott",
  "íslensk", "íslenskur", "íslenska", "íslensku", "stór", "stóra", "lítil", "litla",
  "opin", "opna", "lokuð", "lokaða", "laus", "lausa", "frí", "ókeypis",
]);
const TRANSITIVE_VERBS = new Set([
  "bóka", "senda", "sendu", "bjóða", "bjóðum", "sjá", "sjáum", "fá", "fáum",
  "kaupa", "selja", "nota", "notum", "velja", "finna", "opna", "loka", "halda",
]);
const ADVERBIAL_T2 = new Set([
  "daglega", "strax", "oft", "alltaf", "aldrei", "núna", "bráðum", "fljótt",
  "vel", "illa", "hér", "þar", "inn", "út", "upp", "niður", "saman",
]);

// Pronoun cohesion constants
const ENTITY_VERBS = new Set([
  "gildir", "kostar", "tekur", "hefst", "endar", "opnar", "lokar", "kemur",
  "berst", "sendist", "birtist", "virkar", "svarar", "fylgir", "dugar", "nær",
  "inniheldur", "býður", "krefst", "felur",
]);
const COPULA_VERBS = new Set(["er", "verður", "var", "sé", "hefur"]);
const ENTITY_PREDICATES = new Set([
  "opin", "opið", "opinn", "lokuð", "lokað", "lokaður", "staðfest", "staðfestur",
  "gild", "gilt", "gildur", "virk", "virkt", "virkur", "tilbúin", "tilbúið", "tilbúinn",
  "send", "sent", "sendur", "komin", "komið", "kominn", "bókuð", "bókað", "bókaður",
  "uppfærð", "uppfært", "uppfærður", "uppseld", "uppselt", "uppseldur", "laus", "laust",
]);
const WEATHER_OR_EVAL_PREDS = new Set([
  "rignir", "snjóar", "kólnar", "hlýnar", "birtir", "dimmir", "hvessir",
  "leitt", "synd", "gott", "slæmt", "frábært", "rétt", "rangt", "eðlilegt",
  "skiljanlegt", "auðvelt", "erfitt", "hægt", "ómögulegt", "nauðsynlegt",
  "mikilvægt", "satt", "ljóst", "víst", "kalt", "hlýtt", "bjart", "dimmt",
  "sumar", "vetur", "þýðir", "veldur", "vantar", "þarf", "borgar",
]);
const FINITE_CLAUSE_VERBS = new Set([
  "er", "eru", "var", "voru", "verður", "verða", "hefur", "hafa", "hefst",
  "kostar", "kosta", "gildir", "gilda", "opnar", "opna", "lokar", "loka",
  "tekur", "taka", "svarar", "svara", "kemur", "koma", "féll", "fellur",
  "sendist", "birtist", "virkar", "fylgir", "býður", "gefur", "fer", "fór",
]);

function makeDiag(ruleId, category, severity, confidence, startTok, endTok, text, message, messageIs, suggest, replacement) {
  const safeToAutoFix = severity === "error" && replacement !== null && confidence >= 0.9;
  return {
    id: `${ruleId}:${startTok.start}:${endTok.end}`,
    ruleId,
    module: "cohesion",
    category,
    severity,
    confidence,
    start: startTok.start,
    end: endTok.end,
    line: startTok.line,
    col: startTok.col,
    endLine: endTok.endLine,
    endCol: endTok.endCol,
    match: text.slice(startTok.start, endTok.end),
    message,
    messageIs,
    suggest,
    replacement,
    safeToAutoFix,
    source: "core",
  };
}

function buildSplitLookup(splitData) {
  const tier1 = new Map();
  for (const [stem, head] of splitData?.tier1 ?? []) {
    const key = `${stem.toLowerCase()}\0${head.toLowerCase()}`;
    tier1.set(key, true);
  }
  const tier2 = new Map();
  for (const [stem, head, altSuggest] of splitData?.tier2 ?? []) {
    const key = `${stem.toLowerCase()}\0${head.toLowerCase()}`;
    tier2.set(key, altSuggest || null);
  }
  const boundStems = new Set((splitData?.boundStems ?? []).map((s) => s.toLowerCase()));
  return { tier1, tier2, boundStems };
}

function checkSplitCompoundsInDoc(doc, { headIndex, splitData, enableProductiveSplitWarn = true, allowedCompounds = null }) {
  if (!headIndex || !splitData) return [];
  const { tier1, tier2, boundStems } = buildSplitLookup(splitData);
  const diagnostics = [];

  for (const sent of doc.sentences) {
    if (sent.lang === "en" || sent.lang === "da") continue;
    for (let idx = sent.tokenStart; idx < sent.tokenEnd - 1; idx++) {
      const t1 = doc.tokens[idx];
      const t2 = doc.tokens[idx + 1];

      // Guard 5: must be adjacent plain words on the same line, no hard boundary, no mid-sentence proper noun t2
      if (t1.kind !== "word" || t2.kind !== "word") continue;
      if (t2.hasNewlineBefore || t2.hasHardBoundaryBefore) continue;
      if (!t2.hasSpaceBefore) continue;
      if (t2.isCapitalized && !t1.isAllCaps) continue;

      const w1 = t1.lower;
      const w2 = t2.lower;

      // Guard 1: definite genitive on t1, or genitive determiner/preposition before t1 when t2 is definite/separate
      if (GENITIVE_DEF_RE.test(w1)) continue;
      if (ADJECTIVE_T1.has(w1) || NOM_PRONOUNS.has(w1) || ADVERBIAL_T2.has(w2)) continue;

      const prev = idx > sent.tokenStart ? doc.tokens[idx - 1] : null;
      const prev2 = idx - 1 > sent.tokenStart ? doc.tokens[idx - 2] : null;

      // Guard 3: direct object after transitive verb followed by adverb/separate noun when not Tier 1
      const prevIsGenPrep =
        (prev && (GENITIVE_PREPS.has(prev.lower) || GENITIVE_DETS.has(prev.lower))) ||
        (prev2 && prev && `${prev2.lower} ${prev.lower}` === "í stað");

      // Resolve t2 as an exact head (any inflected form of a known head noun)
      const headMatches = headIndex.exactMap.get(w2);
      if (!headMatches?.length) continue;

      // Check Guard 1 with definite t2 after genitive prep/det (e.g. "vegna bókunar kerfisins", "til þjónustu síðunnar")
      const t2HasDefinite = headMatches.some((h) => h.definite);
      const t2AllDefinite = headMatches.every((h) => h.definite);
      const t2HasGenitive = headMatches.some((h) => h.cases.includes("ef"));
      if (prevIsGenPrep && (t2AllDefinite || (t2HasDefinite && t2HasGenitive))) continue;

      // Check Tier 1 curated match
      let matchedTier = null;
      let tier2Alt = null;
      for (const h of headMatches) {
        const key = `${w1}\0${h.head.toLowerCase()}`;
        if (tier1.has(key)) {
          matchedTier = 1;
          break;
        }
        if (tier2.has(key)) {
          matchedTier = 2;
          tier2Alt = tier2.get(key);
        }
      }

      if (!matchedTier && enableProductiveSplitWarn && boundStems.has(w1)) {
        // Guard 2 & 3 for Layer B productive heuristic: stricter against verb homographs and transitive-verb objects
        if (VERB_HOMOGRAPH_T2.has(w2) && !t2AllDefinite) continue;
        if (prev && TRANSITIVE_VERBS.has(prev.lower)) continue;
        if (prev && NOM_PRONOUNS.has(prev.lower)) continue;
        matchedTier = 3;
      }

      if (!matchedTier) continue;

      const joined = t1.raw + t2.lower;
      if (allowedCompounds?.has(joined.toLowerCase())) continue;
      // Only auto-fix when purely horizontal whitespace separates t1 and t2 (never overwrite inline tags like <em>).
      const gap = doc.text.slice(t1.end, t2.start);
      const canAutoReplace = /^[ \t]+$/.test(gap);

      if (matchedTier === 1) {
        diagnostics.push(
          makeDiag(
            "cohesion/split-compound",
            "split-compound",
            "error",
            0.96,
            t1,
            t2,
            doc.text,
            `Split Icelandic compound "${t1.raw} ${t2.raw}" should be written as one word: "${joined}".`,
            `Samsett orð á að skrifa í einu orði: „${joined}“.`,
            joined,
            canAutoReplace ? joined : null,
          ),
        );
      } else if (matchedTier === 2) {
        const suggestText = tier2Alt ? `${joined} (${tier2Alt})` : joined;
        diagnostics.push(
          makeDiag(
            "cohesion/split-compound-warn",
            "split-compound",
            "warning",
            0.85,
            t1,
            t2,
            doc.text,
            `Possible split compound "${t1.raw} ${t2.raw}". Prefer one word "${joined}".`,
            `Hugsanleg sérritun: skrifaðu frekar í einu orði „${joined}“.`,
            suggestText,
            null,
          ),
        );
      } else {
        diagnostics.push(
          makeDiag(
            "cohesion/split-compound-productive",
            "split-compound",
            "warning",
            0.8,
            t1,
            t2,
            doc.text,
            `Possible split compound "${t1.raw} ${t2.raw}". Icelandic usually joins these into "${joined}".`,
            `Hugsanleg sérritun: íslenska skrifar þetta oftast í einu orði „${joined}“.`,
            joined,
            null,
          ),
        );
      }
    }
  }

  return diagnostics;
}

function collectSentenceReferents(sent, doc, { headIndex, names }) {
  const referents = [];
  let seenFiniteVerb = false;

  for (let idx = sent.tokenStart; idx < sent.tokenEnd; idx++) {
    const tok = doc.tokens[idx];
    if (tok.kind !== "word" && tok.kind !== "compound-hyphen") continue;
    if (FINITE_CLAUSE_VERBS.has(tok.lower)) {
      seenFiniteVerb = true;
      continue;
    }
    const analyses = analyzeNoun(tok.raw, { headIndex, names });
    if (!analyses.length) continue;

    // Require unambiguous gender across all analyses for this token, AND strictly singular!
    // (Neuter plural "-in" like "börnin", "húsin", "kerfin" resolve to number: "pl" and are skipped.)
    const genders = new Set(analyses.map((a) => a.gender));
    if (genders.size !== 1) continue;
    const gender = [...genders][0];
    const hasSg = analyses.some((a) => a.number === "sg");
    const hasPl = analyses.some((a) => a.number === "pl");
    if (!hasSg || (hasPl && gender === "hk" && tok.lower.endsWith("in"))) {
      // Neuter plural definite ("börnin", "húsin") is plural, not singular feminine!
      continue;
    }

    const isDefinite = analyses.some((a) => a.definite);
    const isConfigured = analyses.some((a) => a.source === "configured");
    if (!isDefinite && !isConfigured && seenFiniteVerb) continue;

    // Skip mid-sentence personal names that weren't configured as brands
    if (idx > sent.tokenStart && tok.isCapitalized && !isConfigured) continue;

    const salience = !seenFiniteVerb ? 1.0 : 0.45;
    referents.push({
      lemma: analyses[0].lemma,
      surface: tok.raw,
      gender,
      salience,
    });
  }
  return referents;
}

function checkPronounConsistencyInDoc(doc, { headIndex, names = [] }) {
  if (!headIndex) return [];
  const diagnostics = [];
  let prevParaId = -1;
  let window = []; // up to last 2 sentences' referents: { sentId, referents }

  for (const sent of doc.sentences) {
    if (sent.paragraphId !== prevParaId) {
      window = [];
      prevParaId = sent.paragraphId;
    }
    if (sent.lang === "en" || sent.lang === "da") {
      window = [];
      continue;
    }

    const toks = doc.tokens.slice(sent.tokenStart, sent.tokenEnd);
    const words = toks.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");

    // Check if sentence starts with "Það" (not inside quotes)
    if (!sent.inQuote && words.length >= 2 && words[0].lower === "það") {
      const thadTok = words[0];
      const vTok = words[1];
      const nextWord = words[2] ?? null;

      // Skip dummy/expletive "það ... að" in the same clause
      const hasAdInfinitive = words.slice(1, 7).some((w) => w.lower === "að");
      // Skip existential "það eru ..."
      const isExistential = vTok.lower === "eru" || vTok.lower === "voru" || vTok.lower === "verða";
      // Skip weather / propositional evaluation (incl. "Það kemur fram ...")
      const isWeatherOrEval =
        WEATHER_OR_EVAL_PREDS.has(vTok.lower) ||
        (vTok.lower === "kemur" && (nextWord?.lower === "fram" || nextWord?.lower === "í")) ||
        (COPULA_VERBS.has(vTok.lower) && nextWord && WEATHER_OR_EVAL_PREDS.has(nextWord.lower));

      // Require entity-selecting predicate
      let isEntityPredicate = ENTITY_VERBS.has(vTok.lower);
      if (!isEntityPredicate && COPULA_VERBS.has(vTok.lower) && nextWord) {
        if (ENTITY_PREDICATES.has(nextWord.lower)) {
          isEntityPredicate = true;
        } else if (nextWord.lower === "verið" && words[3] && ENTITY_PREDICATES.has(words[3].lower)) {
          isEntityPredicate = true;
        } else if (nextWord.lower === "í" && words[3]?.lower === "boði") {
          isEntityPredicate = true;
        }
      }

      if (!hasAdInfinitive && !isExistential && !isWeatherOrEval && isEntityPredicate && window.length > 0) {
        // Evaluate salience across S_{i-1} (decay 1.0) and S_{i-2} (decay 0.5)
        let hasNeuter = false;
        let topNonNeuter = null;
        for (let k = window.length - 1; k >= 0; k--) {
          const decay = k === window.length - 1 ? 1.0 : 0.5;
          for (const ref of window[k].referents) {
            if (ref.gender === "hk") {
              hasNeuter = true;
            } else {
              const score = ref.salience * decay;
              if (!topNonNeuter || score > topNonNeuter.score) {
                topNonNeuter = { ...ref, score };
              }
            }
          }
          // If S_{i-1} had referents, do not pull weaker referents from S_{i-2}
          if (k === window.length - 1 && window[k].referents.length > 0) break;
        }

        if (!hasNeuter && topNonNeuter && topNonNeuter.score >= 0.8) {
          const pronoun = topNonNeuter.gender === "kvk" ? "Hún" : "Hann";
          const genderLabel = topNonNeuter.gender === "kvk" ? "feminine" : "masculine";
          const genderLabelIs = topNonNeuter.gender === "kvk" ? "kvenkyns" : "karlkyns";
          diagnostics.push(
            makeDiag(
              "cohesion/pronoun-gender",
              "pronoun-cohesion",
              "warning",
              0.82,
              thadTok,
              thadTok,
              doc.text,
              `"${thadTok.raw}" may refer to ${genderLabel} "${topNonNeuter.surface}". In Icelandic use "${pronoun}" instead of neuter "það".`,
              `„${thadTok.raw}“ virðist vísa í ${genderLabelIs} orðið „${topNonNeuter.surface}“. Notaðu frekar „${pronoun}“.`,
              pronoun,
              null,
            ),
          );
        }
      }
    }

    const refs = collectSentenceReferents(sent, doc, { headIndex, names });
    window.push({ sentId: sent.id, referents: refs });
    if (window.length > 2) window.shift();
  }

  return diagnostics;
}

/**
 * Run Module 5 cohesion checks (split compounds + paragraph-level pronoun gender consistency).
 */
export function checkCohesion(
  docOrText,
  {
    headIndex = null,
    splitData = null,
    names = [],
    allowedCompounds = null,
    checkSplitCompounds = true,
    enableProductiveSplitWarn = true,
    checkPronounConsistency = true,
  } = {},
) {
  const doc = typeof docOrText === "string" ? tokenize(docOrText) : docOrText;
  const out = [];
  if (checkSplitCompounds) {
    out.push(...checkSplitCompoundsInDoc(doc, { headIndex, splitData, enableProductiveSplitWarn, allowedCompounds }));
  }
  if (checkPronounConsistency) {
    out.push(...checkPronounConsistencyInDoc(doc, { headIndex, names }));
  }
  return out.sort((a, b) => a.start - b.start);
}
