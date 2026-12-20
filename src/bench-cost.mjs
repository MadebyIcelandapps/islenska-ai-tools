// Icelandic token fertility and cost estimator (Íslenska-Bench v2, Section 8).
// Computes exact metrics when tokenizer/provider billing data is supplied,
// or clearly labelled offline estimates (exact: false) for zero-cost dry-runs.

import fs from "node:fs";
import { renderPromptV2 } from "./bench-v2.mjs";

const normText = (s) => String(s ?? "").normalize("NFC").replace(/\r\n?/g, "\n");
const WORD_RE = /\p{L}[\p{L}\p{M}]*(?:['’\-]\p{L}[\p{L}\p{M}]*)*/gu;

/** Counts words per Track 4 Section 8 (Unicode letters/marks, internal apostrophe/hyphen; numerals excluded). */
export function countWordsUnicode(text) {
  const nfc = normText(text);
  let count = 0;
  for (const _ of nfc.matchAll(WORD_RE)) count++;
  return count;
}

/** Counts Unicode code points after NFC and LF normalization (includes spaces, punctuation, newlines). */
export function countCodePoints(text) {
  const nfc = normText(text);
  let count = 0;
  for (const _ of nfc) count++;
  return count;
}

/**
 * Deterministic offline BPE token estimator when exact tokenizer segmentation is unavailable.
 * Empirically models the higher BPE fertility of inflected Icelandic (~2.15 tok/word, ~0.41 tok/char)
 * versus English (~1.32 tok/word, ~0.25 tok/char), plus punctuation/placeholder overhead.
 * Callers MUST surface `exact: false, method: "offline-estimate"` whenever using this estimator.
 */
export function estimateTokens(text, lang = "is", { provider = "default" } = {}) {
  const nfc = normText(text);
  if (!nfc.trim()) return 0;

  // Provider-specific small empirical multiplier differences (all conservative for ceiling safety)
  const providerMult =
    provider === "anthropic" ? 1.04 : provider === "gemini" ? 1.02 : provider === "openai" ? 1.0 : 1.02;

  const words = countWordsUnicode(nfc);
  const chars = countCodePoints(nfc);
  const nonAsciiLetters = (nfc.match(/[þðæöáéíóúýÞÐÆÖÁÉÍÓÚÝ]/g) || []).length;
  const digitsAndPunct = (nfc.match(/[\d{}%$:/.,\-_]/g) || []).length;

  let base;
  if (lang === "en") {
    base = Math.max(words * 1.32, chars / 4.0) + digitsAndPunct * 0.25;
  } else {
    // Icelandic inflections and compound morphology split into more subwords in English-centric BPE vocabularies
    base = Math.max(words * 2.15 + nonAsciiLetters * 0.12, chars / 2.65) + digitsAndPunct * 0.3;
  }
  return Math.max(1, Math.ceil(base * providerMult));
}

export function loadTokenPairs(file) {
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!doc || !Array.isArray(doc.pairs) || !doc.pairs.length) {
    throw new Error(`Invalid token-pairs file: ${file}`);
  }
  const seen = new Set();
  for (const p of doc.pairs) {
    if (!p || typeof p.id !== "string" || !p.id.trim()) throw new Error("Token pair missing id");
    if (seen.has(p.id)) throw new Error(`Duplicate token pair id "${p.id}"`);
    seen.add(p.id);
    if (typeof p.is !== "string" || !p.is.trim() || typeof p.en !== "string" || !p.en.trim()) {
      throw new Error(`Token pair "${p.id}" must have non-empty is and en text`);
    }
    if (!["prose", "placeholder-heavy"].includes(p.stratum)) {
      throw new Error(`Token pair "${p.id}" stratum must be "prose" or "placeholder-heavy"`);
    }
  }
  return doc;
}

const safeDiv = (num, den) => (den > 0 ? num / den : null);

function computeMetricsOverPairs(pairs, { exact, countsById, fxIskPerUsd, tariff, provider }) {
  let tIs = 0;
  let wIs = 0;
  let cIs = 0;
  let bIsUsd = 0;
  let bIsIsk = 0;
  let tEn = 0;
  let wEn = 0;
  let cEn = 0;
  let bEnUsd = 0;
  let bEnIsk = 0;
  let completePairs = 0;
  let hasActualBilling = true;
  let hasAllPairFx = true;

  const inRate = tariff && Number.isFinite(tariff.inputPerMillionUsd) ? tariff.inputPerMillionUsd : null;

  const topFx = Number.isFinite(fxIskPerUsd) && fxIskPerUsd > 0 ? fxIskPerUsd : null;

  for (const p of pairs) {
    const w_is = countWordsUnicode(p.is);
    const c_is = countCodePoints(p.is);
    const w_en = countWordsUnicode(p.en);
    const c_en = countCodePoints(p.en);

    let tokIs;
    let tokEn;
    let usdIs = null;
    let usdEn = null;
    let pairFx = topFx;

    if (exact) {
      const rec = countsById && countsById[p.id];
      if (!rec || !Number.isFinite(rec.isTokens) || !Number.isFinite(rec.enTokens)) continue;
      tokIs = rec.isTokens;
      tokEn = rec.enTokens;
      if (Number.isFinite(rec.isUsd) && Number.isFinite(rec.enUsd)) {
        usdIs = rec.isUsd;
        usdEn = rec.enUsd;
      } else {
        hasActualBilling = false;
      }
      if (rec.fxIskPerUsd !== undefined && rec.fxIskPerUsd !== null) {
        pairFx = Number.isFinite(rec.fxIskPerUsd) && rec.fxIskPerUsd > 0 ? rec.fxIskPerUsd : null;
      }
    } else {
      tokIs = estimateTokens(p.is, "is", { provider });
      tokEn = estimateTokens(p.en, "en", { provider });
      if (inRate !== null) {
        usdIs = (tokIs * inRate) / 1e6;
        usdEn = (tokEn * inRate) / 1e6;
      } else {
        hasActualBilling = false;
      }
    }

    completePairs++;
    tIs += tokIs;
    wIs += w_is;
    cIs += c_is;
    tEn += tokEn;
    wEn += w_en;
    cEn += c_en;

    if (usdIs !== null && usdEn !== null) {
      bIsUsd += usdIs;
      bEnUsd += usdEn;
      if (Number.isFinite(pairFx) && pairFx > 0) {
        bIsIsk += usdIs * pairFx;
        bEnIsk += usdEn * pairFx;
      } else {
        hasAllPairFx = false;
      }
    } else {
      hasAllPairFx = false;
    }
  }

  const effectiveBilling = completePairs > 0 && hasActualBilling;
  const effectiveFx = effectiveBilling && hasAllPairFx;

  const fertIs = safeDiv(tIs, wIs);
  const fertEn = safeDiv(tEn, wEn);
  const tokPer1000CharsIs = safeDiv(1000 * tIs, cIs);
  const tokPer1000CharsEn = safeDiv(1000 * tEn, cEn);
  const icelandicFertilityRatio = fertIs !== null && fertEn !== null && fertEn > 0 ? fertIs / fertEn : null;
  const tokensForEqualMeaning = safeDiv(tIs, tEn);

  const actualUsdPer1000WordsIs = effectiveBilling ? safeDiv(1000 * bIsUsd, wIs) : null;
  const actualUsdPer1000WordsEn = effectiveBilling ? safeDiv(1000 * bEnUsd, wEn) : null;
  const actualIskPer1000WordsIs = effectiveFx ? safeDiv(1000 * bIsIsk, wIs) : null;
  const actualIskPer1000WordsEn = effectiveFx ? safeDiv(1000 * bEnIsk, wEn) : null;

  const costRatioPer1000Words =
    actualUsdPer1000WordsIs !== null && actualUsdPer1000WordsEn !== null && actualUsdPer1000WordsEn > 0
      ? actualUsdPer1000WordsIs / actualUsdPer1000WordsEn
      : null;
  const costPremiumPct =
    effectiveBilling && bEnUsd > 0 ? 100 * (bIsUsd / bEnUsd - 1) : null;

  const inputTariffUsdPer1000WordsIs = inRate !== null ? safeDiv(1000 * ((tIs * inRate) / 1e6), wIs) : null;
  const inputTariffUsdPer1000WordsEn = inRate !== null ? safeDiv(1000 * ((tEn * inRate) / 1e6), wEn) : null;

  return {
    pairCount: completePairs,
    totals: {
      is: { tokens: tIs, words: wIs, chars: cIs, usd: effectiveBilling ? bIsUsd : null },
      en: { tokens: tEn, words: wEn, chars: cEn, usd: effectiveBilling ? bEnUsd : null },
    },
    metrics: {
      tokenFertility: { is: fertIs, en: fertEn },
      tokensPer1000Chars: { is: tokPer1000CharsIs, en: tokPer1000CharsEn },
      icelandicFertilityRatio,
      tokensForEqualMeaning,
      actualUsdPer1000Words: { is: actualUsdPer1000WordsIs, en: actualUsdPer1000WordsEn },
      actualIskPer1000Words: { is: actualIskPer1000WordsIs, en: actualIskPer1000WordsEn },
      costRatioPer1000Words,
      costPremiumPct,
      inputTariffUsdPer1000Words: { is: inputTariffUsdPer1000WordsIs, en: inputTariffUsdPer1000WordsEn },
    },
  };
}

/**
 * Computes all 8 Track 4 Section 8 metrics overall and separately for prose vs placeholder-heavy strata.
 */
export function computeTokenMetrics(
  pairs,
  {
    exact = false,
    tokenizerRevision = null,
    countsById = null,
    fxIskPerUsd = null,
    tariff = null,
    provider = "default",
  } = {},
) {
  const overall = computeMetricsOverPairs(pairs, { exact, countsById, fxIskPerUsd, tariff, provider });
  const prosePairs = pairs.filter((p) => p.stratum === "prose");
  const placeholderPairs = pairs.filter((p) => p.stratum === "placeholder-heavy");

  return {
    exact: Boolean(exact),
    method: exact ? "exact-measured" : "offline-estimate",
    tokenizerRevision,
    fxIskPerUsd,
    ...overall,
    byStratum: {
      prose: computeMetricsOverPairs(prosePairs, { exact, countsById, fxIskPerUsd, tariff, provider }),
      "placeholder-heavy": computeMetricsOverPairs(placeholderPairs, {
        exact,
        countsById,
        fxIskPerUsd,
        tariff,
        provider,
      }),
    },
  };
}

/**
 * Estimates realistic and worst-case ceiling USD + ISK spend for running a model roster
 * across the benchmark cases and optional bilingual token-cost control pairs.
 * Zero network calls, zero API spend.
 */
export function estimateRunCost(cases, tokenPairs, rosterConfig) {
  if (!rosterConfig || !Array.isArray(rosterConfig.models) || !rosterConfig.models.length) {
    throw new Error("estimateRunCost requires rosterConfig.models");
  }
  const budgetCapUSD = Number(rosterConfig.budgetCapUSD ?? 20);
  if (!Number.isFinite(budgetCapUSD) || budgetCapUSD <= 0) {
    throw new Error("estimateRunCost requires positive budgetCapUSD");
  }
  const fxIskPerUsd = Number.isFinite(rosterConfig.fxIskPerUsd) ? rosterConfig.fxIskPerUsd : null;
  if (fxIskPerUsd !== null && fxIskPerUsd <= 0) {
    throw new Error("estimateRunCost requires positive fxIskPerUsd when provided");
  }
  const maxOutputTokens = Number(rosterConfig.maxOutputTokens ?? 512);
  if (!Number.isFinite(maxOutputTokens) || maxOutputTokens <= 0) {
    throw new Error("estimateRunCost requires positive maxOutputTokens");
  }
  const retryBuffer = Number(rosterConfig.retryBuffer ?? 1.15);
  if (!Number.isFinite(retryBuffer) || retryBuffer < 1) {
    throw new Error("estimateRunCost requires retryBuffer >= 1");
  }
  const pairWrapperTokens = 32;
  const pairOutputTokens = 8;

  const modelEstimates = [];
  let totalRealisticUSD = 0;
  let totalWorstCaseUSD = 0;
  let totalCalls = 0;

  for (const m of rosterConfig.models) {
    if (
      !Number.isFinite(m.inputPerMillionUsd) ||
      !Number.isFinite(m.outputPerMillionUsd) ||
      m.inputPerMillionUsd < 0 ||
      m.outputPerMillionUsd < 0
    ) {
      throw new Error(`Model "${m.id}" is missing verified non-negative inputPerMillionUsd / outputPerMillionUsd pricing`);
    }

    let benchInputTokens = 0;
    let realisticBenchOutputTokens = 0;
    let worstBenchOutputTokens = 0;

    for (const c of cases) {
      const prompt = renderPromptV2(c);
      const promptText = [prompt.system || "", ...prompt.messages.map((msg) => msg.content)].join("\n");
      const inTok = estimateTokens(promptText, c.lang, { provider: m.provider }) + 24;
      benchInputTokens += inTok;

      // Realistic output estimate scaled from reference good reply (x1.65 headroom for verbose models)
      const goodTok = estimateTokens(c.good, c.lang, { provider: m.provider });
      const expectedOut = Math.min(maxOutputTokens, Math.max(32, Math.ceil(goodTok * 1.65)));
      realisticBenchOutputTokens += expectedOut;
      worstBenchOutputTokens += maxOutputTokens;
    }

    let pairInputTokens = 0;
    let pairOutTokens = 0;
    const hasPairs = Boolean(tokenPairs && tokenPairs.length);
    if (hasPairs) {
      // One empty-text wrapper baseline probe per model so provider chat-template overhead can be measured and subtracted
      pairInputTokens += pairWrapperTokens;
      pairOutTokens += pairOutputTokens;
    }
    for (const p of tokenPairs || []) {
      pairInputTokens += estimateTokens(p.is, "is", { provider: m.provider }) + pairWrapperTokens;
      pairInputTokens += estimateTokens(p.en, "en", { provider: m.provider }) + pairWrapperTokens;
      pairOutTokens += pairOutputTokens * 2;
    }

    const totalInTokens = benchInputTokens + pairInputTokens;
    const worstInTokens = Math.ceil(totalInTokens * 1.25 * retryBuffer);
    const worstOutTokens = Math.ceil((worstBenchOutputTokens + pairOutTokens) * retryBuffer);

    const realisticUSD =
      (totalInTokens * m.inputPerMillionUsd + (realisticBenchOutputTokens + pairOutTokens) * m.outputPerMillionUsd) /
      1e6;
    const worstCaseUSD =
      (worstInTokens * m.inputPerMillionUsd + worstOutTokens * m.outputPerMillionUsd) / 1e6;

    const plannedCalls = cases.length + (hasPairs ? tokenPairs.length * 2 + 1 : 0);
    totalCalls += plannedCalls;
    totalRealisticUSD += realisticUSD;
    totalWorstCaseUSD += worstCaseUSD;

    const tokenMetrics = tokenPairs && tokenPairs.length
      ? computeTokenMetrics(tokenPairs, {
          exact: false,
          fxIskPerUsd,
          tariff: { inputPerMillionUsd: m.inputPerMillionUsd, outputPerMillionUsd: m.outputPerMillionUsd },
          provider: m.provider,
        })
      : null;

    modelEstimates.push({
      id: m.id,
      provider: m.provider,
      envVar: m.envVar ?? null,
      pricingDate: m.pricingDate ?? rosterConfig.pricingDate ?? null,
      inputPerMillionUsd: m.inputPerMillionUsd,
      outputPerMillionUsd: m.outputPerMillionUsd,
      plannedCalls,
      estimatedTokens: {
        inputRealistic: totalInTokens,
        outputRealistic: realisticBenchOutputTokens + pairOutTokens,
        inputWorstCase: worstInTokens,
        outputWorstCase: worstOutTokens,
      },
      realisticUSD: Number(realisticUSD.toFixed(4)),
      realisticISK: fxIskPerUsd ? Math.round(realisticUSD * fxIskPerUsd) : null,
      worstCaseUSD: Number(worstCaseUSD.toFixed(4)),
      worstCaseISK: fxIskPerUsd ? Math.round(worstCaseUSD * fxIskPerUsd) : null,
      tokenEstimate: tokenMetrics
        ? {
            exact: false,
            tokensForEqualMeaning: tokenMetrics.metrics.tokensForEqualMeaning,
            icelandicFertilityRatio: tokenMetrics.metrics.icelandicFertilityRatio,
            costPremiumPct: tokenMetrics.metrics.costPremiumPct,
            inputIskPer1000WordsIs: tokenMetrics.metrics.actualIskPer1000Words.is,
            inputIskPer1000WordsEn: tokenMetrics.metrics.actualIskPer1000Words.en,
          }
        : null,
    });
  }

  return {
    exact: false,
    method: "offline-estimate",
    budgetCapUSD,
    fxIskPerUsd,
    fxSource: rosterConfig.fxSource ?? null,
    maxOutputTokens,
    retryBuffer,
    caseCount: cases.length,
    tokenPairCount: (tokenPairs || []).length,
    totalCalls,
    withinBudget: totalWorstCaseUSD <= budgetCapUSD,
    totals: {
      realisticUSD: Number(totalRealisticUSD.toFixed(4)),
      realisticISK: fxIskPerUsd ? Math.round(totalRealisticUSD * fxIskPerUsd) : null,
      worstCaseUSD: Number(totalWorstCaseUSD.toFixed(4)),
      worstCaseISK: fxIskPerUsd ? Math.round(totalWorstCaseUSD * fxIskPerUsd) : null,
    },
    models: modelEstimates,
  };
}
