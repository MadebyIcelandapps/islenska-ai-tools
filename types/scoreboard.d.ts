import type { CheckBucket, EvalSuite, RepliesInput, SuiteBucket } from "./evals.js";

export interface ModelInput {
  name: string;
  replies: RepliesInput;
}

export type ModelsInput = readonly ModelInput[] | Record<string, RepliesInput>;

export type CaseOutcome = "pass" | "fail" | "missing";

export interface ScoreboardModelRow {
  rank: number;
  name: string;
  total: number;
  scored: number;
  passed: number;
  failed: number;
  missing: number;
  passRate: number;
  byDomain: Record<string, SuiteBucket>;
  byGroup: Record<string, SuiteBucket>;
  byCheck: Record<string, CheckBucket>;
  failedIds: string[];
}

export interface ScoreboardCaseRow {
  id: string;
  domain: string;
  group: string;
  language: string;
  results: Record<string, CaseOutcome>;
  failures: Record<string, string[]>;
}

export interface Scoreboard {
  suite: {
    total: number;
    domains: string[];
    groups: string[];
  };
  models: ScoreboardModelRow[];
  domains: string[];
  groups: string[];
  checks: string[];
  cases: ScoreboardCaseRow[];
  disagreements: ScoreboardCaseRow[];
}

export interface FormatScoreboardOptions {
  maxDisagreements?: number;
}

export function compareModels(suite: EvalSuite, models: ModelsInput): Scoreboard;
export function formatScoreboardTable(board: Scoreboard, options?: FormatScoreboardOptions): string;
export function formatScoreboardMarkdown(board: Scoreboard, options?: FormatScoreboardOptions): string;
export function formatScoreboardJson(board: Scoreboard): string;
