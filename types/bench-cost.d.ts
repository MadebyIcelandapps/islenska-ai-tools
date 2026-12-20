import type { BenchV2Case, BenchV2Domain } from "./bench-v2.js";

export interface TokenPair {
  id: string;
  domain: BenchV2Domain;
  stratum: "prose" | "placeholder-heavy";
  is: string;
  en: string;
}

export interface TokenPairsDoc {
  version: number;
  licence: string;
  description?: string;
  pairs: TokenPair[];
}

export interface TokenMetricsSummary {
  exact: boolean;
  method: "exact-measured" | "offline-estimate";
  tokenizerRevision: string | null;
  fxIskPerUsd: number | null;
  pairCount: number;
  totals: {
    is: { tokens: number; words: number; chars: number; usd: number | null };
    en: { tokens: number; words: number; chars: number; usd: number | null };
  };
  metrics: {
    tokenFertility: { is: number | null; en: number | null };
    tokensPer1000Chars: { is: number | null; en: number | null };
    icelandicFertilityRatio: number | null;
    tokensForEqualMeaning: number | null;
    actualUsdPer1000Words: { is: number | null; en: number | null };
    actualIskPer1000Words: { is: number | null; en: number | null };
    costRatioPer1000Words: number | null;
    costPremiumPct: number | null;
    inputTariffUsdPer1000Words: { is: number | null; en: number | null };
  };
  byStratum: Record<"prose" | "placeholder-heavy", Omit<TokenMetricsSummary, "exact" | "method" | "tokenizerRevision" | "fxIskPerUsd" | "byStratum">>;
}

export interface RosterModelConfig {
  id: string;
  provider: "openai" | "anthropic" | "gemini" | "openrouter" | "ollama" | "vllm";
  envVar?: string | null;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  pricingDate?: string;
  pricingSource?: string;
  temperature?: number;
  temperatureMode?: string;
  seed?: number;
  route?: string;
}

export interface RunCostPlan {
  exact: false;
  method: "offline-estimate";
  budgetCapUSD: number;
  fxIskPerUsd: number | null;
  fxSource: string | null;
  maxOutputTokens: number;
  retryBuffer: number;
  caseCount: number;
  tokenPairCount: number;
  totalCalls: number;
  withinBudget: boolean;
  totals: {
    realisticUSD: number;
    realisticISK: number | null;
    worstCaseUSD: number;
    worstCaseISK: number | null;
  };
  models: Array<Record<string, unknown>>;
}

export function countWordsUnicode(text: string): number;
export function countCodePoints(text: string): number;
export function estimateTokens(text: string, lang?: "is" | "en", opts?: { provider?: string }): number;
export function loadTokenPairs(file: string | URL): TokenPairsDoc;
export function computeTokenMetrics(
  pairs: TokenPair[],
  opts?: {
    exact?: boolean;
    tokenizerRevision?: string | null;
    countsById?: Record<string, { isTokens: number; enTokens: number; isUsd?: number; enUsd?: number; fxIskPerUsd?: number }> | null;
    fxIskPerUsd?: number | null;
    tariff?: { inputPerMillionUsd: number; outputPerMillionUsd?: number } | null;
    provider?: string;
  },
): TokenMetricsSummary;
export function estimateRunCost(
  cases: BenchV2Case[],
  tokenPairs: TokenPair[],
  rosterConfig: {
    budgetCapUSD?: number;
    fxIskPerUsd?: number | null;
    fxSource?: string | null;
    maxOutputTokens?: number;
    retryBuffer?: number;
    pricingDate?: string;
    models: RosterModelConfig[];
  },
): RunCostPlan;
