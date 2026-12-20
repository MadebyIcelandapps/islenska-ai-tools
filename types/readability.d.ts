import type { EngineDiagnostic } from "./pipeline.js";
import type { TokenizedDocument } from "./tokenize.js";

export type ReadabilityRegister =
  | "everyday"
  | "plain-public"
  | "formal-officialese"
  | "promotional-hype"
  | "ai-translated";

export interface ReadabilityLix {
  raw: number;
  icelandicAdjusted: number;
  grade: "very-easy" | "easy" | "medium" | "difficult" | "very-difficult";
  reliable: boolean;
  avgSentenceLength: number;
  longWordRatioRaw: number;
  longWordRatioAdjusted: number;
}

export interface ReadabilitySubscores {
  naturalness: number;
  plainness: number;
  aiSlopIndex: number;
  officialeseIndex: number;
  sentenceClarity: number;
}

export interface ReadabilityMetrics {
  wordCount: number;
  sentenceCount: number;
  nominalizationRate: number;
  passiveRate: number;
  directAddressRatio: number;
  sentenceLengthStdDev: number;
  sentenceBurstinessCv: number | null;
  longSentenceCount: number;
}

export interface ReadabilityExplanation {
  metric: string;
  delta: number;
  reason: string;
  reasonIs: string;
}

export interface ReadabilityReport {
  overallScore: number;
  readabilityLix: ReadabilityLix;
  register: ReadabilityRegister;
  subscores: ReadabilitySubscores;
  metrics: ReadabilityMetrics;
  explanations: ReadabilityExplanation[];
}

export interface ReadabilityOptions {
  profile?: string;
  allowedCompounds?: ReadonlySet<string> | null;
}

export function effectiveWordLength(word: string): number;
export function scoreReadability(
  docOrText: string | TokenizedDocument,
  diagnostics?: readonly Partial<EngineDiagnostic>[],
  options?: ReadabilityOptions,
): ReadabilityReport;
