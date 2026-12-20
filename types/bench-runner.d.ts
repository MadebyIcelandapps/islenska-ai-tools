import type { BenchV2Case } from "./bench-v2.js";
import type { RosterModelConfig, RunCostPlan, TokenPair } from "./bench-cost.js";

export interface BenchAdapter {
  readonly id: string;
  readonly endpoint: string;
  readonly capabilities: {
    systemRole: boolean;
    temperature0: boolean;
    seed: boolean;
    reasoningEffort: boolean;
    caching: boolean;
  };
  render(c: BenchV2Case, opts?: Record<string, unknown>): Record<string, unknown>;
  renderTokenProbe(text: string, opts?: Record<string, unknown>): Record<string, unknown>;
  usage(raw: Record<string, unknown>): {
    inputTotal: number | null;
    cachedRead: number | null;
    cacheWrite: number | null;
    outputTotal: number | null;
    reasoningSubset: number | null;
  };
}

export const TOKEN_PROBE_INSTRUCTION: string;
export const BENCH_ADAPTERS: Readonly<Record<string, BenchAdapter>>;

export interface DryRunResult extends RunCostPlan {
  dryRun: true;
  liveCallsMade: 0;
  configHash: string;
  unsupportedNotes: string[];
  renderedSampleHashes: Record<string, string>;
}

export function dryRunBenchV2(
  cases: BenchV2Case[],
  tokenPairs: TokenPair[],
  config: {
    budgetCapUSD?: number;
    fxIskPerUsd?: number | null;
    fxSource?: string | null;
    maxOutputTokens?: number;
    retryBuffer?: number;
    models: RosterModelConfig[];
  },
): DryRunResult;

export function runBenchV2(
  cases: BenchV2Case[],
  tokenPairs: TokenPair[],
  config?: {
    dryRun?: boolean;
    allowPaidCalls?: boolean;
    budgetCapUSD?: number;
    fxIskPerUsd?: number | null;
    fxSource?: string | null;
    maxOutputTokens?: number;
    retryBuffer?: number;
    pricingDate?: string | null;
    models: RosterModelConfig[];
    transport?: (
      model: RosterModelConfig,
      request: Record<string, unknown>,
      caseObj:
        | BenchV2Case
        | { kind: "token-pair"; pair: TokenPair; lang: "is" | "en" }
        | { kind: "token-pair-baseline" },
    ) => Promise<{ returnedModel?: string; status?: string; reply?: string; rawUsage?: Record<string, unknown> }>;
  },
): Promise<
  | DryRunResult
  | {
      dryRun: false;
      plan: DryRunResult;
      recordsByModel: Record<string, unknown[]>;
      tokenPairBaselinesByModel: Record<string, unknown>;
      tokenPairRecordsByModel: Record<string, unknown[]>;
    }
>;
