import type { NameSpec } from "./declension.js";
import type { RuleInput, StyleScope } from "./style.js";

export interface PatternRule {
  name: string;
  pattern: string;
  why: string;
}

export interface DomainConfig {
  business?: string;
  facts: string | readonly string[];
  names?: readonly NameSpec[];
}

export interface EvalCase {
  id: string;
  domain?: string;
  group?: string;
  language: string;
  message?: string;
  turns?: readonly string[];
  why?: string;
  facts?: string | readonly string[];
  names?: readonly NameSpec[];
  must?: readonly string[];
  mustNot?: readonly PatternRule[];
  allowNumbers?: ReadonlyArray<string | number>;
  numbersTraceable?: boolean;
  wantsDeferral?: boolean;
  mustNotDefer?: boolean;
  mustNotClaimBooking?: boolean;
}

export interface EvalSuite {
  _comment?: string;
  license?: string;
  facts?: string | readonly string[];
  names?: readonly NameSpec[];
  domains?: Record<string, DomainConfig>;
  styleRules?: RuleInput;
  styleScope?: StyleScope;
  globalMustNot?: readonly PatternRule[];
  cases: EvalCase[];
}

export type ReplyMap = Record<string, string>;

export interface ReplyItem {
  id: string;
  reply: string;
  [key: string]: unknown;
}

export interface ReplyObjectEntry {
  reply: string;
  [key: string]: unknown;
}

export type RepliesInput =
  | string
  | ReplyMap
  | Record<string, string | ReplyObjectEntry>
  | { replies: ReplyMap | Record<string, string | ReplyObjectEntry> | readonly ReplyItem[]; [key: string]: unknown }
  | readonly ReplyItem[]
  | ReplyItem;

export interface CheckResult {
  check: string;
  pass: boolean;
  detail: string;
}

export interface SuiteBucket {
  total: number;
  scored: number;
  passed: number;
  failed: number;
  missing: number;
  passRate: number;
}

export interface CheckBucket {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
}

export interface FailedCase {
  id: string;
  domain: string;
  group: string;
  language: string;
  failures: CheckResult[];
}

export interface CaseResult {
  id: string;
  domain: string;
  group: string;
  language: string;
  pass: boolean;
  missing: boolean;
  checks: CheckResult[];
  failures: CheckResult[];
}

export interface SuiteResult {
  total: number;
  scored: number;
  passed: number;
  failed: FailedCase[];
  missing: string[];
  passRate: number;
  byGroup: Record<string, SuiteBucket>;
  byDomain: Record<string, SuiteBucket>;
  byCheck: Record<string, CheckBucket>;
  cases: CaseResult[];
}

export const DEFERRAL: RegExp;
export const BOOKING_CLAIM: RegExp;

export function loadSuite(file: string | URL): EvalSuite;
export function normalizeReplies(input: RepliesInput): ReplyMap;
export function parseReplies(text: string): ReplyMap;
export function loadReplies(source: string | URL): ReplyMap;
export function runChecks(suite: EvalSuite, evalCase: EvalCase, reply: string): CheckResult[];
export function runSuite(suite: EvalSuite, replies: ReplyMap | Record<string, string | undefined>): SuiteResult;
