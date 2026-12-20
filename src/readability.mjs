// Module 6: Deterministic Icelandic register, LIX readability, AI-slop & Skýrt mál scorer.
// Pure browser-safe ESM (zero node:* imports, zero ML weights).

import { tokenize } from "./tokenize.mjs";

const DEF_SUFFIXES = [
  "arinnar", "urinn", "unum", "anna", "inni", "inum", "sins",
  "inn", "ina", "nar", "nir", "in", "ið", "na", "nu", "ns",
];

const NOMINAL_SUFFIX_RE = /(?:ing|ung|un|leiki|leika|semi|elsi|sla|slu|ni)(?:in|inn|ið|ina|inni|inum|ar|ir|um|a|u|s|arinnar)?$/i;

const BUREAUCRATIC_PASSIVE_RE =
  /(?<![\p{L}\p{N}_])(?:óskað\s+er\s+eftir|bent\s+er\s+á|tilkynnt\s+verður|verður\s+tilkynnt|verður\s+yfirfar\p{L}*|skal\s+lögð\s+fram|skal\s+lagt\s+fram|er\s+aflýst|ber\s+að)(?![\p{L}\p{N}_])/iu;

const GENERAL_PASSIVE_RE =
  /(?<![\p{L}\p{N}_])(?:verður|verða|var|voru)\s+\p{L}+(?:að|ið|inn|in|ið|ður|ð|t|nir|nar)(?![\p{L}\p{N}_])/iu;

const OFFICIALESE_MARKERS_RE =
  /(?<![\p{L}\p{N}_])(?:skal|ber\s+að|framkvæm\p{L}*\s+(?:bókun|greiðslu|breytingu|pöntun|skráningu)|(?:ofan|fram|neðan)greind\p{L}*|téð(?:ur|ri|um|an|s|a|ar|ir)?|vinsamlegast|sökum|þar\s+af\s+leiðandi|virðingarfyllst|eftirleiðis|velvirðingar|í\s+ljósi\s+þess\s+að|með\s+tilliti\s+til|að\s+\p{L}+\s+lok(?:inni|nu|num)|hlutaðeigandi)(?![\p{L}\p{N}_])/giu;

const IMPERSONAL_DIRECTIVE_RE =
  /(?<![\p{L}\p{N}_])(?:umsækjandi|viðskiptavinur|viðskiptavini|notandi|notanda|gestum)\s+(?:skal|ber\s+að|þarf\s+að)(?![\p{L}\p{N}_])/giu;

const AI_SLOP_LEXICAL_RE =
  /(?<![\p{L}\p{N}_])(?:sem\s+gervi\u0067reind|frábær\s+spurning|ég\s+er\s+hér\s+til\s+að\s+hjálpa|leyfðu\s+mér\s+að|hvort\s+sem\s+þú\s+ert|vegferð\p{L}*|heildarlausn\p{L}*|byltingarkennd\p{L}*|óaðfinnanleg\p{L}*|valdefl\p{L}*|uppgötv(?:aðu|ið)|nýstárleg\p{L}*\s+(?:lausn|nálgun|tækni)|spennandi\s+tækifær\p{L}*|á\s+\p{L}+(?:um|legum)\s+grundvelli|til\s+að\s+draga\s+(?:þetta\s+)?saman)(?![\p{L}\p{N}_])/giu;

const DIRECT_ADDRESS_WORDS = new Set(["þú", "þig", "þér", "þinn", "þín", "þitt", "þínum", "þinni", "þið", "ykkur", "ykkar", "við", "okkur", "okkar"]);
const THIRD_PERSON_ACTOR_WORDS = new Set(["umsækjandi", "umsækjanda", "viðskiptavinur", "viðskiptavini", "viðskiptavinum", "notandi", "notanda", "viðkomandi"]);

const NATURALNESS_CATS = new Set([
  "style-mistranslation", "style-calque", "style-jargon", "style-grammar",
  "declension", "preposition-case", "oblique-subject", "numeral-agreement", "split-compound",
]);

const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(v)));

/** Strip at most one postposed Icelandic definite article suffix for adjusted LIX length. */
export function effectiveWordLength(word) {
  const lower = word.toLowerCase();
  if (lower.length < 6) return lower.length;
  for (const suf of DEF_SUFFIXES) {
    if (lower.endsWith(suf) && lower.length - suf.length >= 3) {
      return lower.length - suf.length;
    }
  }
  return lower.length;
}

function lixGrade(score) {
  if (score < 30) return "very-easy";
  if (score < 40) return "easy";
  if (score < 50) return "medium";
  if (score < 60) return "difficult";
  return "very-difficult";
}

/**
 * Compute deterministic readability, Icelandic LIX, register, AI-slop and Skýrt mál subscores.
 */
export function scoreReadability(docOrText, diagnostics = [], { profile = "web-copy", allowedCompounds = null } = {}) {
  const doc = typeof docOrText === "string" ? tokenize(docOrText) : docOrText;
  const wordTokens = doc.tokens.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");
  const wordCount = wordTokens.length;
  const sentenceCount = doc.sentences.length;

  if (wordCount === 0 || sentenceCount === 0) {
    return {
      overallScore: 100,
      readabilityLix: {
        raw: 0,
        icelandicAdjusted: 0,
        grade: "very-easy",
        reliable: false,
        avgSentenceLength: 0,
        longWordRatioRaw: 0,
        longWordRatioAdjusted: 0,
      },
      register: "everyday",
      subscores: {
        naturalness: 100,
        plainness: 100,
        aiSlopIndex: 0,
        officialeseIndex: 0,
        sentenceClarity: 100,
      },
      metrics: {
        wordCount: 0,
        sentenceCount: 0,
        nominalizationRate: 0,
        passiveRate: 0,
        directAddressRatio: 1,
        sentenceLengthStdDev: 0,
        sentenceBurstinessCv: null,
        longSentenceCount: 0,
      },
      explanations: [],
    };
  }

  const explanations = [];
  const addExp = (metric, delta, reason, reasonIs) => {
    if (delta !== 0) explanations.push({ metric, delta: Math.round(delta * 10) / 10, reason, reasonIs });
  };

  // 1. LIX (both raw Nordic >6 and Icelandic-adjusted effective stem >7)
  let longRaw = 0;
  let longAdj = 0;
  let nominalCount = 0;
  let directAddressCount = 0;
  let thirdPersonActorCount = 0;
  let veryLongCompounds = 0;

  for (const w of wordTokens) {
    if (w.raw.length > 6) longRaw++;
    if (effectiveWordLength(w.raw) > 7) longAdj++;
    if (w.raw.length >= 6 && NOMINAL_SUFFIX_RE.test(w.lower)) nominalCount++;
    if (DIRECT_ADDRESS_WORDS.has(w.lower)) directAddressCount++;
    if (THIRD_PERSON_ACTOR_WORDS.has(w.lower)) thirdPersonActorCount++;
    if (w.raw.length > 16 && !allowedCompounds?.has(w.lower)) veryLongCompounds++;
  }

  const avgSentLen = wordCount / sentenceCount;
  const longRatioRaw = (100 * longRaw) / wordCount;
  const longRatioAdj = (100 * longAdj) / wordCount;
  const lixRaw = Math.round((avgSentLen + longRatioRaw) * 10) / 10;
  const lixAdj = Math.round((avgSentLen + longRatioAdj) * 10) / 10;
  const reliable = wordCount >= 30 && sentenceCount >= 2;

  // Sentence length stats, passive rate, dense punctuation
  const sentLengths = doc.sentences.map((s) => s.wordCount);
  const longSentenceCount = sentLengths.filter((l) => l > 25).length;
  const variance = sentLengths.reduce((acc, l) => acc + (l - avgSentLen) ** 2, 0) / sentenceCount;
  const stdDev = Math.sqrt(variance);
  const burstinessCv = sentenceCount >= 4 && avgSentLen > 0 ? Math.round((stdDev / avgSentLen) * 1000) / 1000 : null;

  let passiveSentences = 0;
  let densePunctSentences = 0;
  for (const s of doc.sentences) {
    if (BUREAUCRATIC_PASSIVE_RE.test(s.raw) || GENERAL_PASSIVE_RE.test(s.raw)) passiveSentences++;
    const punctCount = doc.tokens
      .slice(s.tokenStart, s.tokenEnd)
      .filter((t) => t.kind === "punct" && (t.raw === "," || t.raw === ";")).length;
    if (punctCount >= 3) densePunctSentences++;
  }

  const nominalizationRate = Math.round(((100 * nominalCount) / wordCount) * 10) / 10;
  const passiveRate = Math.round(((100 * passiveSentences) / sentenceCount) * 10) / 10;
  const actorTotal = directAddressCount + thirdPersonActorCount;
  const directAddressRatio = actorTotal > 0 ? Math.round((directAddressCount / actorTotal) * 100) / 100 : 1;

  // 2. Naturalness (objective default errors/warnings only; opt-in tone presets stay unscored)
  const denom = Math.max(wordCount, 25);
  let objErrors = 0;
  let objWarnings = 0;
  let calqueOrSlopDiags = 0;
  let adSpeakDiags = 0;
  let stiffDiags = 0;
  for (const d of diagnostics) {
    if (d.category === "style-ad-speak") adSpeakDiags++;
    if (d.category === "style-stiff") stiffDiags++;
    if (
      d.category === "style-calque" ||
      d.category === "style-ad-speak" ||
      d.category === "split-compound" ||
      d.category === "oblique-subject"
    ) {
      calqueOrSlopDiags++;
    }
    if (d.metadata?.preset) continue;
    if (NATURALNESS_CATS.has(d.category) || !d.category) {
      if (d.severity === "error") objErrors++;
      else if (d.severity === "warning") objWarnings++;
    }
  }
  const natPenalty = 18 * ((objErrors * 100) / denom) + 7 * ((objWarnings * 100) / denom);
  const naturalness = clamp(100 - natPenalty);
  if (natPenalty > 0) {
    addExp(
      "naturalness",
      -natPenalty,
      `${objErrors} objective error(s) and ${objWarnings} warning(s) across ${wordCount} words.`,
      `${objErrors} villur og ${objWarnings} viðvaranir í ${wordCount} orðum.`,
    );
  }

  // 3. Officialese index (0 = everyday, 100 = heavy institutional prose)
  const visibleSpace = doc.maskedText.replace(/\u0000/g, " ");
  const officialHits = (visibleSpace.match(OFFICIALESE_MARKERS_RE) ?? []).length;
  const impersonalHits = (visibleSpace.match(IMPERSONAL_DIRECTIVE_RE) ?? []).length;
  const officialDensity = ((officialHits + stiffDiags) * 100) / denom;
  const nomExcess = Math.max(0, nominalizationRate - 10);
  const passExcess = Math.max(0, passiveRate - 20);
  const longSentShare = (100 * longSentenceCount) / sentenceCount;
  const officialeseIndex = clamp(
    officialDensity * 9 + impersonalHits * 10 + nomExcess * 1.5 + passExcess * 0.45 + longSentShare * 0.25,
  );
  if (officialeseIndex >= 25) {
    addExp(
      "officialeseIndex",
      officialeseIndex,
      `Detected ${officialHits} officialese term(s), ${impersonalHits} impersonal directive(s), ${passiveRate}% passive sentences.`,
      `Fann ${officialHits} stofnanaorð, ${impersonalHits} ópersónuleg fyrirmæli og ${passiveRate}% þolmyndarsetningar.`,
    );
  }

  // 4. Plainness (100 = very plain, Skýrt mál friendly)
  let plainPenalty = 0;
  if (reliable && lixAdj > 38) {
    const p = (lixAdj - 38) * 1.5;
    plainPenalty += p;
    addExp(
      "plainness",
      -p,
      `Icelandic-adjusted LIX is ${lixAdj} (target <= 38 for plain web copy).`,
      `Íslenskt LIX-gildi er ${lixAdj} (markmið <= 38 fyrir skýrt mál).`,
    );
  }
  if (nominalizationRate > 10) {
    const p = (nominalizationRate - 10) * 2.0;
    plainPenalty += p;
  }
  if (passiveRate > 20) {
    const p = (passiveRate - 20) * 0.5;
    plainPenalty += p;
  }
  plainPenalty += officialDensity * 4;
  const plainness = clamp(100 - plainPenalty);

  // 5. AI-slop index (0 = human, 100 = heavy AI template output)
  const aiLexHits = (visibleSpace.match(AI_SLOP_LEXICAL_RE) ?? []).length;
  let aiSlop = ((aiLexHits * 2 + calqueOrSlopDiags) * 100) / denom * 5;
  if (burstinessCv !== null && burstinessCv < 0.25 && avgSentLen >= 13 && avgSentLen <= 22) {
    const uniformBoost = Math.min(15, (0.25 - burstinessCv) * 80);
    aiSlop += uniformBoost;
    addExp(
      "aiSlopIndex",
      uniformBoost,
      `Uniform sentence rhythm (CV ${burstinessCv}, avg ${avgSentLen.toFixed(1)} words/sentence).`,
      `Mjög einsleit setningalengd (CV ${burstinessCv}, meðaltal ${avgSentLen.toFixed(1)} orð í setningu).`,
    );
  }
  const aiSlopIndex = clamp(aiSlop);
  if (aiLexHits > 0) {
    addExp(
      "aiSlopIndex",
      aiSlopIndex,
      `Found ${aiLexHits} AI-template phrase(s) or hype clichés.`,
      `Fann ${aiLexHits} dæmigerða þýðingar- eða sölufrasa.`,
    );
  }

  // 6. Sentence clarity
  let clarityPenalty = 0;
  if (avgSentLen > 18) {
    const p = (avgSentLen - 18) * 2.2;
    clarityPenalty += p;
    addExp(
      "sentenceClarity",
      -p,
      `Average sentence length is ${avgSentLen.toFixed(1)} words (target <= 18).`,
      `Meðallengd setninga er ${avgSentLen.toFixed(1)} orð (markmið <= 18).`,
    );
  }
  if (longSentenceCount > 0) {
    const p = Math.min(30, longSentShare * 0.45);
    clarityPenalty += p;
    addExp(
      "sentenceClarity",
      -p,
      `${longSentenceCount} sentence(s) exceed 25 words.`,
      `${longSentenceCount} setning(ar) eru yfir 25 orð.`,
    );
  }
  if (veryLongCompounds > 0) {
    const p = Math.min(20, veryLongCompounds * 6);
    clarityPenalty += p;
    addExp(
      "sentenceClarity",
      -p,
      `${veryLongCompounds} long non-glossary word(s) exceed 16 characters.`,
      `${veryLongCompounds} löng samsett orð eru yfir 16 stafir.`,
    );
  }
  if (densePunctSentences > 0) {
    clarityPenalty += Math.min(15, (densePunctSentences / sentenceCount) * 20);
  }
  const sentenceClarity = clamp(100 - clarityPenalty);

  // 7. Register classification
  let register = "everyday";
  const aiSignalDensity = ((aiLexHits + calqueOrSlopDiags) * 100) / denom;
  const adDensity = (adSpeakDiags * 100) / denom;
  if (aiSlopIndex >= 35 || aiSignalDensity >= 3) {
    register = "ai-translated";
  } else if (officialeseIndex >= 35) {
    register = "formal-officialese";
  } else if (adDensity >= 2 && officialeseIndex < 25) {
    register = "promotional-hype";
  } else if (plainness >= 80 && sentenceClarity >= 80 && officialeseIndex < 15 && aiSlopIndex < 15) {
    register = "plain-public";
  }

  // 8. Profile-weighted overall score
  let overallScore;
  if (profile === "skyrt-mal") {
    overallScore = clamp(
      0.4 * plainness + 0.25 * sentenceClarity + 0.2 * naturalness + 0.15 * (100 - officialeseIndex),
    );
  } else if (profile === "customer-reply" || profile === "ui-strings") {
    // Short-text friendly weighting
    overallScore = clamp(0.55 * naturalness + 0.25 * (100 - aiSlopIndex) + 0.2 * sentenceClarity);
  } else {
    overallScore = clamp(
      0.35 * naturalness + 0.25 * plainness + 0.2 * (100 - aiSlopIndex) + 0.2 * sentenceClarity,
    );
  }

  return {
    overallScore,
    readabilityLix: {
      raw: lixRaw,
      icelandicAdjusted: lixAdj,
      grade: lixGrade(lixAdj),
      reliable,
      avgSentenceLength: Math.round(avgSentLen * 10) / 10,
      longWordRatioRaw: Math.round(longRatioRaw * 10) / 10,
      longWordRatioAdjusted: Math.round(longRatioAdj * 10) / 10,
    },
    register,
    subscores: {
      naturalness,
      plainness,
      aiSlopIndex,
      officialeseIndex,
      sentenceClarity,
    },
    metrics: {
      wordCount,
      sentenceCount,
      nominalizationRate,
      passiveRate,
      directAddressRatio,
      sentenceLengthStdDev: Math.round(stdDev * 10) / 10,
      sentenceBurstinessCv: burstinessCv,
      longSentenceCount,
    },
    explanations,
  };
}
