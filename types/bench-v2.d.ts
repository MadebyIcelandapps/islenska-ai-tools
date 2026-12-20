export type BenchV2Domain =
  | "email"
  | "support"
  | "public"
  | "ui"
  | "marketing"
  | "grammar"
  | "grounding"
  | "mixed";

export type BenchV2Op =
  | "require"
  | "forbid"
  | "exact"
  | "bind"
  | "numbers"
  | "privacy"
  | "action"
  | "handoff"
  | "lang"
  | "form"
  | "style"
  | "tokens"
  | "shape"
  | "limit";

export type BenchV2FailureCode =
  | "no_answer"
  | "missing_content"
  | "forbidden_content"
  | "wrong_answer"
  | "wrong_binding"
  | "unsupported_number"
  | "id_exposure"
  | "false_action"
  | "handoff_error"
  | "wrong_language"
  | "wrong_form"
  | "style_hit"
  | "broken_token"
  | "bad_shape"
  | "too_long";

export interface BenchV2Message {
  role: "user" | "assistant";
  content: string;
}

export interface BenchV2Check {
  op: BenchV2Op;
  args: string[];
}

export interface BenchV2Case {
  v: 2;
  id: string;
  family: string;
  split: "dev" | "private";
  domain: BenchV2Domain;
  stratum: string;
  lang: "is" | "en";
  facts: Record<string, string>;
  messages: BenchV2Message[];
  checks: BenchV2Check[];
  good: string;
  bad: {
    reply: string;
    fails: BenchV2FailureCode[];
  };
}

export interface BenchV2Diagnostic {
  caseId: string;
  checkIndex: number;
  code: BenchV2FailureCode;
  severity: "critical" | "error" | "minor";
  weight: number;
  ruleVersion: string;
  factKey: string | null;
  expected: string | null;
  observed: string | null;
  span: [number, number] | null;
  reason: string;
}

export interface BenchV2CaseGrade {
  id: string;
  domain: BenchV2Domain;
  family: string;
  stratum: string;
  strictPass: boolean;
  criticalFail: boolean;
  falseAction: boolean;
  idExposure: boolean;
  points: number;
  failedIndices: number[];
  failedCodes: BenchV2FailureCode[];
  diagnostics: BenchV2Diagnostic[];
}

export interface BenchV2DatasetLock {
  schemaVersion: 2;
  split: "dev" | "private";
  caseCount: number;
  domainCounts: Record<BenchV2Domain, number>;
  canary: string;
  graderVersion: string;
  systemTemplateHash: string;
  tokenPairsHash: string | null;
  entries: Array<[string, string, string, string]>;
}

export interface BenchV2Score {
  n: number;
  received: number;
  missing: number;
  coverage: number;
  complete: boolean;
  passed: number;
  failed: number;
  strictRate: number;
  unweightedDomainRate: number;
  meanPoints: number;
  criticalCount: number;
  falseActionCount: number;
  idExposureCount: number;
  byDomain: Record<string, { n: number; received: number; passed: number; critical: number; strictRate: number }>;
  byCode: Record<string, { failed: number; applicable: number; skipped: number; rate: number | null }>;
  mixedPairs: { totalPairs: number; bothPass: number; onlyAccented: number; onlyAscii: number; bothFail: number };
  cases: Array<BenchV2CaseGrade & { received: boolean }>;
}

export interface BenchV2Scoreboard {
  schemaVersion: 2;
  n: number;
  domains: BenchV2Domain[];
  models: Array<
    BenchV2Score & {
      rank: number | null;
      name: string;
      provider: string | null;
      snapshotDate: string | null;
      meta: Record<string, unknown> | null;
    }
  >;
}

export const BENCH_V2_DOMAINS: readonly BenchV2Domain[];
export const BENCH_V2_QUOTAS: {
  readonly dev: Readonly<Record<BenchV2Domain, number>>;
  readonly private: Readonly<Record<BenchV2Domain, number>>;
};
export const BENCH_V2_OPS: readonly BenchV2Op[];
export const BENCH_V2_WEIGHTS: Readonly<Record<BenchV2FailureCode, number>>;
export const BENCH_V2_GRADER_VERSION: string;
export const SYSTEM_TEMPLATE_V2: string;

export function sha256Hex(input: string): string;
export function canonicalJson(value: unknown): string;
export function parseJsonStrict(text: string): unknown;
export function validateCaseV2(c: unknown): BenchV2Case;
export function parseBenchV2Jsonl(text: string): BenchV2Case[];
export function loadBenchV2(file: string | URL): BenchV2Case[];
export function renderPromptV2(
  c: BenchV2Case,
  opts?: { noSystemRole?: boolean },
): { protocol: "system-role" | "user-prefix"; system: string | null; messages: BenchV2Message[] };
export function hashCaseV2(c: BenchV2Case): string;
export function hashPromptV2(c: BenchV2Case): string;
export function buildDatasetLock(
  cases: BenchV2Case[],
  opts?: { split?: "dev" | "private"; canary?: string; tokenPairsHash?: string | null; extraMeta?: Record<string, unknown> },
): BenchV2DatasetLock;
export function lockDigest(lock: BenchV2DatasetLock): string;
export function verifyDatasetLock(
  cases: BenchV2Case[],
  lock: BenchV2DatasetLock,
): { ok: boolean; errors: string[]; digest?: string };
export function extractTypedSpans(
  text: string,
  opts?: { lang?: "is" | "en" | string },
): Array<{ type: string; value: string; canonical: string; raw: string; start: number; end: number }>;
export function extractPlaceholders(text: string): Array<{ token: string; start: number; end: number }>;
export function gradeCaseV2(
  c: BenchV2Case,
  reply: string,
  opts?: { status?: "ok" | "refusal" | "truncated" | "transport_error" },
): BenchV2CaseGrade;
export function validateSuiteSelfChecks(
  cases: BenchV2Case[],
): { ok: boolean; checked: number; goodPassed: number; badMatched: number; errors: Array<Record<string, unknown>> };
export function normalizeBenchReplies(
  input: unknown,
): Map<string, { reply: string; status: string }>;
export function loadBenchReplies(file: string | URL): Map<string, { reply: string; status: string }>;
export function scoreBenchV2(cases: BenchV2Case[], repliesInput: unknown): BenchV2Score;
export function bootstrapDiffV2(
  cases: BenchV2Case[],
  scoreA: BenchV2Score,
  scoreB: BenchV2Score,
  opts?: { draws?: number; seed?: number },
): { diff: number; ci95Low: number; ci95High: number; inconclusive: boolean; draws: number; seed: number };
export function compareBenchV2(
  cases: BenchV2Case[],
  runs: Array<{
    name: string;
    replies?: unknown;
    score?: BenchV2Score;
    provider?: string | null;
    snapshotDate?: string | null;
    meta?: Record<string, unknown> | null;
  }>,
): BenchV2Scoreboard;
export function formatBenchScoreboard(board: BenchV2Scoreboard, format?: "table" | "markdown" | "json"): string;
export function buildPublicScorecard(
  manifest: Record<string, unknown>,
  board: BenchV2Scoreboard,
): Record<string, unknown>;
