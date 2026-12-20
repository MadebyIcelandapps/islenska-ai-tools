import type { NameSpec } from "./declension.js";
import type { TonePreset, StyleRule, StyleScope } from "./style.js";
import type { ProfileName } from "./profiles.js";
import type { ReadabilityReport } from "./readability.js";
import type { LanguageDetection } from "./language.js";
import type { DocumentFormat, TokenizedDocument } from "./tokenize.js";

export { PROFILES, PROFILE_NAMES, resolveProfile } from "./profiles.js";

export interface EngineDiagnostic {
  id: string;
  ruleId: string;
  module: string;
  category: string;
  severity: "error" | "warning" | "info";
  confidence: number;
  start: number;
  end: number;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  match: string;
  message: string;
  messageIs?: string;
  suggest?: string | null;
  replacement?: string | null;
  safeToAutoFix: boolean;
  source: string;
  metadata?: Record<string, unknown>;
}

export interface AnalyzeOptions {
  profile?: ProfileName;
  enabledModules?: Record<string, boolean>;
  presets?: readonly TonePreset[];
  rules?: readonly StyleRule[];
  extraRules?: readonly StyleRule[];
  disabledRules?: readonly string[];
  scope?: StyleScope;
  lang?: "auto" | "is" | "en" | "all";
  names?: readonly NameSpec[];
  allowedCompounds?: readonly string[];
  glossary?: {
    names?: readonly NameSpec[];
    allowedCompounds?: readonly string[] | ReadonlySet<string>;
  } | null;
  expectLang?: "is" | "en" | "da";
  facts?: readonly string[];
  format?: DocumentFormat | "auto";
  fileName?: string;
  maskEmailQuotes?: boolean;
}

export interface BridgeRunContext {
  knownLookup?: (word: string) => boolean;
}

export interface BridgeRunResult {
  ok?: boolean;
  skipped?: boolean;
  aborted?: boolean;
  error?: string;
  stats?: {
    attempted: number;
    succeeded: number;
    failed: number;
    matched: number;
  };
  diagnostics?: EngineDiagnostic[];
  enrichments?: Record<string, unknown>[];
}

export interface BridgeAdapter {
  name: string;
  sendsDataExternally: boolean;
  run(
    doc: TokenizedDocument,
    coreResult: AnalysisResult,
    signal?: AbortSignal | null,
    context?: BridgeRunContext | null,
  ): Promise<BridgeRunResult>;
}

export interface BridgeStatus {
  name: string;
  ok: boolean;
  skipped?: boolean;
  aborted?: boolean;
  latencyMs: number;
  diagnosticCount: number;
  stats?: {
    attempted: number;
    succeeded: number;
    failed: number;
    matched: number;
  };
  error?: string;
}

export interface AnalysisResult {
  text: string;
  profile: ProfileName;
  language: LanguageDetection;
  tokens: TokenizedDocument;
  diagnostics: EngineDiagnostic[];
  scores: ReadabilityReport;
  summary: {
    errors: number;
    warnings: number;
    infos: number;
    fixable: number;
  };
  applySafeFixes(): string;
}

export interface AnalysisWithBridgesResult extends AnalysisResult {
  enrichments: Record<string, unknown>[];
  bridgeStatus: BridgeStatus[];
}

export interface BridgeExecutionOptions {
  timeoutMs?: number;
  allowExternalData?: boolean;
  signal?: AbortSignal | null;
}

export function defaultResources(): Record<string, unknown>;
export function createKnownWordChecker(resources?: Record<string, unknown>): (word: string) => boolean;
export function analyzeCore(
  text: string,
  options?: AnalyzeOptions,
  resources?: Record<string, unknown>,
): AnalysisResult;
export function analyzeWithBridgesCore(
  text: string,
  options?: AnalyzeOptions,
  resources?: Record<string, unknown>,
  bridges?: readonly BridgeAdapter[],
  bridgeOptions?: BridgeExecutionOptions,
): Promise<AnalysisWithBridgesResult>;
export function analyze(text: string, options?: AnalyzeOptions): AnalysisResult;
export function analyzeWithBridges(
  text: string,
  options?: AnalyzeOptions,
  bridges?: readonly BridgeAdapter[],
  bridgeOptions?: BridgeExecutionOptions,
): Promise<AnalysisWithBridgesResult>;
