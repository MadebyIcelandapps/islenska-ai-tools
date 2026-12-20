// Module 4: Icelandic numeral 1-4, compound 21-94 and báðir gender/case/number agreement.
// Pure browser-safe ESM (zero node:* imports).

import { keepCase } from "./text.mjs";
import { tokenize } from "./tokenize.mjs";
import { CASES, inflectNoun, analyzeNoun } from "./declension-v2.mjs";

const NUMERAL_TABLE = {
  1: {
    nf: { kk: ["einn"], kvk: ["ein"], hk: ["eitt"] },
    þf: { kk: ["einn"], kvk: ["eina"], hk: ["eitt"] },
    þgf: { kk: ["einum"], kvk: ["einni"], hk: ["einu"] },
    ef: { kk: ["eins"], kvk: ["einnar"], hk: ["eins"] },
  },
  2: {
    nf: { kk: ["tveir"], kvk: ["tvær"], hk: ["tvö"] },
    þf: { kk: ["tvo"], kvk: ["tvær"], hk: ["tvö"] },
    þgf: { kk: ["tveimur", "tveim"], kvk: ["tveimur", "tveim"], hk: ["tveimur", "tveim"] },
    ef: { kk: ["tveggja"], kvk: ["tveggja"], hk: ["tveggja"] },
  },
  3: {
    nf: { kk: ["þrír"], kvk: ["þrjár"], hk: ["þrjú"] },
    þf: { kk: ["þrjá"], kvk: ["þrjár"], hk: ["þrjú"] },
    þgf: { kk: ["þremur", "þrem"], kvk: ["þremur", "þrem"], hk: ["þremur", "þrem"] },
    ef: { kk: ["þriggja"], kvk: ["þriggja"], hk: ["þriggja"] },
  },
  4: {
    nf: { kk: ["fjórir"], kvk: ["fjórar"], hk: ["fjögur"] },
    þf: { kk: ["fjóra"], kvk: ["fjórar"], hk: ["fjögur"] },
    þgf: { kk: ["fjórum"], kvk: ["fjórum"], hk: ["fjórum"] },
    ef: { kk: ["fjögurra"], kvk: ["fjögurra"], hk: ["fjögurra"] },
  },
  both: {
    nf: { kk: ["báðir"], kvk: ["báðar"], hk: ["bæði"] },
    þf: { kk: ["báða"], kvk: ["báðar"], hk: ["bæði"] },
    þgf: { kk: ["báðum"], kvk: ["báðum"], hk: ["báðum"] },
    ef: { kk: ["beggja"], kvk: ["beggja"], hk: ["beggja"] },
  },
};

const FORM_TO_VALUE = new Map();
for (const [valKey, casesObj] of Object.entries(NUMERAL_TABLE)) {
  const value = valKey === "both" ? "both" : Number(valKey);
  for (const gendersObj of Object.values(casesObj)) {
    for (const forms of Object.values(gendersObj)) {
      for (const f of forms) FORM_TO_VALUE.set(f, value);
    }
  }
}

const COMPOUND_PREFIXES = new Set([
  "tuttugu", "þrjátíu", "fjörutíu", "fimmtíu", "sextíu", "sjötíu", "áttatíu", "níutíu",
  "hundrað", "hundruð",
]);

const HEDGES = new Set(["rúmlega", "tæplega", "næstum", "aðeins", "bara", "sirka", "um", "það", "bil", "allt", "að"]);
// Pure single-case dative prepositions ("með" governs þf OR þgf, handled via governors.json).
const DAT_PREPS = new Set(["frá", "hjá", "af", "úr"]);
const GEN_PREPS = new Set(["til", "án", "vegna", "milli", "innan", "utan"]);
const MULTI_DAT_FRAMES = new Set([
  "bíða eftir", "bíð eftir", "bíður eftir", "bíðum eftir", "bíddu eftir", "beið eftir", "biðu eftir", "beðið eftir",
  "leita að", "leitar að", "leitum að", "leituðu að", "leitaðu að", "leitað að",
  "á eftir", "á undan", "á móti", "í átt að", "við hliðina á",
]);
const POST_DAT_WORDS = new Set(["síðar", "áður", "fyrr"]);
const COPULAS = new Set(["er", "eru", "var", "voru", "sé", "séu", "verður", "verða"]);

/** Exact inflected numeral forms for value (1|2|3|4|"both"), gender (kk|kvk|hk) and case (nf|þf|þgf|ef). */
export function inflectNumeral(value, gender, caseName) {
  const forms = NUMERAL_TABLE[value]?.[caseName]?.[gender];
  return forms ? [...forms] : [];
}

/** Compile rules/countable-nouns.json (+ optional shared headIndex paradigms) into fast surface maps. */
export function buildCountableIndex(countableData, headIndex = null) {
  const bySurface = new Map();
  const byLemma = new Map();
  const timeNouns = new Set((countableData?.timeNouns ?? []).map((w) => w.toLowerCase()));
  const pluraliaTantum = new Set((countableData?.pluraliaTantum ?? []).map((w) => w.toLowerCase()));

  const registerParadigm = (lemma, p) => {
    byLemma.set(lemma.toLowerCase(), p);
    const register = (quad, number, definite) => {
      if (!quad) return;
      for (const c of CASES) {
        const surf = quad[c].toLowerCase();
        let arr = bySurface.get(surf);
        if (!arr) {
          arr = [];
          bySurface.set(surf, arr);
        }
        let rec = arr.find((r) => r.lemma === lemma && r.number === number && r.definite === definite);
        if (!rec) {
          rec = { lemma, head: lemma, prefix: "", gender: p.gender, number, definite, cases: [], paradigm: p };
          arr.push(rec);
        }
        if (!rec.cases.includes(c)) rec.cases.push(c);
      }
    };
    register(p.sgIndef, "sg", false);
    register(p.sgDef, "sg", true);
    register(p.plIndef, "pl", false);
    register(p.plDef, "pl", true);
  };

  for (const item of countableData?.nouns ?? []) {
    const [lemma, gender, pattern, extra] = item;
    registerParadigm(lemma, inflectNoun({ name: lemma, gender, pattern, extra: extra ?? {} }));
  }
  for (const lemma of countableData?.sharedHeads ?? []) {
    const p = headIndex?.byLemma?.get(lemma.toLowerCase());
    if (p && !byLemma.has(lemma.toLowerCase())) registerParadigm(lemma, p);
  }
  return { bySurface, byLemma, timeNouns, pluraliaTantum };
}

function makeDiag(ruleId, severity, confidence, startTok, endTok, text, message, messageIs, suggest, replacement) {
  const safeToAutoFix = severity === "error" && replacement !== null && confidence >= 0.9;
  return {
    id: `${ruleId}:${startTok.start}:${endTok.end}`,
    ruleId,
    module: "numerals",
    category: "numeral-agreement",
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

function resolveRequiredCases(words, numStartIdx, afterNounLower, nounRec, countableIndex, govMap, multiGovMap) {
  // 1. Post-NP temporal postpositions ("tveimur dögum síðar", "þremur vikum áður")
  if (afterNounLower && POST_DAT_WORDS.has(afterNounLower) && countableIndex?.timeNouns?.has(nounRec.lemma.toLowerCase())) {
    return ["þgf"];
  }

  // 2. Pre-numeral governor (skipping hedges like "rúmlega", "aðeins", "bara" and range "tveggja og")
  let p = numStartIdx - 1;
  if (p >= 1 && (words[p].lower === "og" || words[p].lower === "eða") && FORM_TO_VALUE.has(words[p - 1].lower)) {
    p -= 2;
  }
  while (p >= 0 && HEDGES.has(words[p].lower)) {
    // Keep "um" as governor unless it's "um það bil"
    if (words[p].lower === "um" && !(words[p + 1]?.lower === "það" && words[p + 2]?.lower === "bil")) break;
    if (words[p].lower === "að" && words[p - 1]?.lower === "allt") {
      return ["þgf"];
    }
    p--;
  }
  if (p >= 0) {
    // Check 3-word and 2-word multi-word governors first (e.g. "bíð eftir", "á eftir", "í gegnum").
    if (p >= 2) {
      const tri = `${words[p - 2].lower} ${words[p - 1].lower} ${words[p].lower}`;
      if (MULTI_DAT_FRAMES.has(tri)) return ["þgf"];
      if (multiGovMap?.has(tri)) return multiGovMap.get(tri).cases;
    }
    if (p >= 1) {
      const bi = `${words[p - 1].lower} ${words[p].lower}`;
      if (MULTI_DAT_FRAMES.has(bi)) return ["þgf"];
      if (multiGovMap?.has(bi)) return multiGovMap.get(bi).cases;
    }

    const gw = words[p].lower;
    const isTime = countableIndex?.timeNouns?.has(nounRec.lemma.toLowerCase());
    // "í" + time noun can be duration (þf: "í tvær vikur") OR containment (þgf: "sjö dagar í einni viku").
    // Allowing both ["þf", "þgf"] keeps valid containment datives while still catching nominative/gender/mismatch errors.
    if (gw === "í" && isTime) return ["þf", "þgf"];
    if (gw === "fyrir" && isTime) {
      if (afterNounLower === "síðan") return ["þgf"];
      return ["þf", "þgf"];
    }
    if (gw === "um") return ["þf"];
    if (DAT_PREPS.has(gw)) return ["þgf"];
    if (GEN_PREPS.has(gw)) return ["ef"];
    if (govMap?.has(gw)) {
      const gov = govMap.get(gw);
      if (gov?.cases?.length) return gov.cases;
    }
  }
  return null;
}

function resolveNounForNumeral(tok, countableIndex, headIndex, names) {
  const lower = tok.lower;
  if (countableIndex?.pluraliaTantum?.has(lower)) return null;
  const direct = countableIndex?.bySurface?.get(lower);
  if (direct?.length) return direct;
  if (headIndex) {
    const analyzed = analyzeNoun(tok.raw, { headIndex, names });
    if (analyzed.length) {
      return analyzed.map((a) => ({
        ...a,
        paradigm: headIndex.byLemma.get(a.head.toLowerCase()) ?? null,
      }));
    }
  }
  return null;
}

function getNounForm(rec, targetNumber, targetCase, definite) {
  const p = rec.paradigm;
  if (!p) return null;
  const quad =
    targetNumber === "pl"
      ? definite
        ? p.plDef
        : p.plIndef
      : definite
        ? p.sgDef
        : p.sgIndef;
  if (!quad || !quad[targetCase]) return null;
  return (rec.prefix || "") + quad[targetCase];
}

/**
 * Run Module 4 numeral agreement checks (1-4, compound 21-94, báðir).
 */
export function checkNumerals(
  docOrText,
  { countableIndex = null, headIndex = null, governors = [], modifiers = [], names = [] } = {},
) {
  const doc = typeof docOrText === "string" ? tokenize(docOrText) : docOrText;
  const modSet = new Set(modifiers.map((m) => String(m).toLowerCase()));
  const govMap = new Map();
  const multiGovMap = new Map();
  for (const g of governors) {
    if (typeof g?.word !== "string" || g.ambiguous) continue;
    if (g.word.includes(" ")) multiGovMap.set(g.word.toLowerCase(), g);
    else govMap.set(g.word.toLowerCase(), g);
  }
  const out = [];

  for (const sent of doc.sentences) {
    if (sent.lang === "en" || sent.lang === "da") continue;
    const words = doc.tokens.slice(sent.tokenStart, sent.tokenEnd).filter((t) => t.kind === "word" || t.kind === "compound-hyphen");

    for (let i = 0; i < words.length; i++) {
      const tok = words[i];
      const value = FORM_TO_VALUE.get(tok.lower);
      if (value === undefined) continue;

      // Detect compound numeral prefix ("[tuttugu|þrjátíu|...] og [1-4]")
      let spanStartIdx = i;
      let isCompoundNumeral = false;
      if (
        value !== "both" &&
        i >= 2 &&
        words[i - 1].lower === "og" &&
        COMPOUND_PREFIXES.has(words[i - 2].lower) &&
        words[i - 1].id === tok.id - 1 &&
        words[i - 2].id === tok.id - 2
      ) {
        spanStartIdx = i - 2;
        isCompoundNumeral = true;
      }

      // Guard: correlative "bæði ... og" ("bæði dagar og nætur")
      if (tok.lower === "bæði") {
        const hasCorrelativeOg = words.slice(i + 1, i + 7).some((w) => w.lower === "og");
        if (hasCorrelativeOg) continue;
      }

      // Require strict token adjacency in doc.tokens (no intervening numbers, punctuation, symbols or hard boundaries).
      const rawNext = doc.tokens[tok.id + 1];
      if (
        !rawNext ||
        rawNext.sentenceId !== sent.id ||
        rawNext.hasHardBoundaryBefore ||
        rawNext.hasNewlineBefore ||
        (rawNext.kind !== "word" && rawNext.kind !== "compound-hyphen")
      ) {
        continue;
      }
      if (rawNext.lower === "og" || rawNext.lower === "eða" || rawNext.lower === "af") continue;

      // Guard: predicative/idiomatic "einn" ("Þau eru ein heima", "einn daginn")
      if (value === 1 && !isCompoundNumeral) {
        if (rawNext.lower === "heima" || rawNext.lower === "sér" || rawNext.lower === "daginn") continue;
        if (i > 0 && COPULAS.has(words[i - 1].lower) && rawNext.lower === "heima") continue;
      }

      // Locate target noun (adjacent token, or skipping at most 1 strictly adjacent modifier adjective)
      let nounTok = rawNext;
      let nounCands = resolveNounForNumeral(nounTok, countableIndex, headIndex, names);
      if (!nounCands && modSet.has(rawNext.lower)) {
        const afterMod = doc.tokens[tok.id + 2];
        if (
          afterMod &&
          afterMod.sentenceId === sent.id &&
          !afterMod.hasHardBoundaryBefore &&
          !afterMod.hasNewlineBefore &&
          (afterMod.kind === "word" || afterMod.kind === "compound-hyphen")
        ) {
          nounTok = afterMod;
          nounCands = resolveNounForNumeral(nounTok, countableIndex, headIndex, names);
        }
      }
      if (!nounCands?.length) continue;

      // Require unambiguous gender on the target noun
      const genders = new Set(nounCands.map((n) => n.gender));
      if (genders.size !== 1) continue;
      const gender = [...genders][0];
      const expectedNumber = value === 1 ? "sg" : "pl";

      // Check if noun's grammatical number matches the numeral (e.g. "*tuttugu og einn nætur" -> singular!)
      const numberMatches = nounCands.some((n) => n.number === expectedNumber);
      const primaryNoun = nounCands.find((n) => n.number === expectedNumber) ?? nounCands[0];

      // Determine governed case(s)
      const afterNounTok = doc.tokens[nounTok.id + 1];
      const afterNounLower = afterNounTok && afterNounTok.sentenceId === sent.id ? afterNounTok.lower : null;
      const governedCases = resolveRequiredCases(words, spanStartIdx, afterNounLower, primaryNoun, countableIndex, govMap, multiGovMap);

      const targetCases = governedCases ? governedCases : [...primaryNoun.cases];

      // Require an intersecting case where BOTH numeral and noun agree (in expectedNumber & gender).
      const hasSharedCase = targetCases.some(
        (c) =>
          inflectNumeral(value, gender, c).includes(tok.lower) &&
          nounCands.some((n) => n.number === expectedNumber && n.cases.includes(c)),
      );
      if (hasSharedCase) continue;

      const allowedNumForms = new Set();
      for (const c of targetCases) {
        for (const f of inflectNumeral(value, gender, c)) allowedNumForms.add(f);
      }
      const numeralMatches = allowedNumForms.has(tok.lower);
      const matchingNounCases = governedCases
        ? governedCases.filter((c) => nounCands.some((n) => n.number === expectedNumber && n.cases.includes(c)))
        : primaryNoun.cases;
      const nounCaseMatches = !governedCases || matchingNounCases.length > 0;

      // Pick canonical repair case: prefer a governed case the noun already bears (e.g. "fyrir tvo dögum" -> þgf).
      const chosenCase =
        (matchingNounCases.length > 0 && matchingNounCases[0]) ||
        (governedCases && governedCases[0]) ||
        (primaryNoun.cases.includes("nf") ? "nf" : primaryNoun.cases[0]) ||
        "nf";
      const expectedNum = keepCase(tok.raw, inflectNumeral(value, gender, chosenCase)[0] ?? tok.raw);

      // Multi-token replacement is only safe when tok and nounTok are strictly adjacent with pure horizontal space.
      const adjacentNoun = nounTok.id === tok.id + 1;
      const gap = adjacentNoun ? doc.text.slice(tok.end, nounTok.start) : "";
      const cleanGap = adjacentNoun && /^[ \t]+$/.test(gap);

      if (!numberMatches && adjacentNoun) {
        // Both numeral and noun number need updating (e.g. "tuttugu og einn nætur" -> "tuttugu og ein nótt" / "eina nótt")
        const fixedNoun = getNounForm(primaryNoun, expectedNumber, chosenCase, primaryNoun.definite);
        const sug = fixedNoun ? `${expectedNum} ${keepCase(nounTok.raw, fixedNoun)}` : expectedNum;
        const repl = fixedNoun && cleanGap ? `${expectedNum}${gap}${keepCase(nounTok.raw, fixedNoun)}` : null;
        out.push(
          makeDiag(
            "numerals/number-agreement",
            "error",
            0.94,
            tok,
            nounTok,
            doc.text,
            `Final numeral "${tok.raw}" requires ${expectedNumber === "sg" ? "singular" : "plural"} ${gender} agreement ("${sug}").`,
            `Töluorðið „${tok.raw}“ krefst ${expectedNumber === "sg" ? "eintölu" : "fleirtölu"} og samræmis við kyn: „${sug}“.`,
            sug,
            repl,
          ),
        );
      } else if (numberMatches && nounCaseMatches) {
        // Pure numeral gender or case error (e.g. "tvo krónur" -> "tvær", "fyrir tvo dögum" -> "tveimur", "báðir börnin" -> "bæði")
        const ruleId = value === "both" ? "numerals/badir-agreement" : governedCases ? "numerals/case-agreement" : "numerals/gender-agreement";
        out.push(
          makeDiag(
            ruleId,
            "error",
            0.96,
            tok,
            tok,
            doc.text,
            `Numeral "${tok.raw}" does not agree with "${nounTok.raw}" (${gender}, ${chosenCase}). Use "${expectedNum}".`,
            `Töluorðið „${tok.raw}“ samræmist ekki „${nounTok.raw}“. Notaðu „${expectedNum}“.`,
            expectedNum,
            expectedNum,
          ),
        );
      } else if (!numeralMatches || !nounCaseMatches) {
        // Both numeral and noun case mismatched after governor (e.g. "um tveir tímar" -> "um tvo tíma")
        const fixedNoun = getNounForm(primaryNoun, expectedNumber, chosenCase, primaryNoun.definite);
        const sug = fixedNoun && adjacentNoun ? `${expectedNum} ${keepCase(nounTok.raw, fixedNoun)}` : expectedNum;
        const repl = fixedNoun && cleanGap ? `${expectedNum}${gap}${keepCase(nounTok.raw, fixedNoun)}` : null;
        out.push(
          makeDiag(
            "numerals/case-agreement",
            "error",
            0.94,
            tok,
            adjacentNoun ? nounTok : tok,
            doc.text,
            `Numeral phrase requires ${chosenCase} case ("${sug}").`,
            `Töluorð og nafnorð þurfa hér að standa í réttu falli: „${sug}“.`,
            sug,
            repl,
          ),
        );
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
