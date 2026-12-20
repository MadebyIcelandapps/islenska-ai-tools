import type { NameSpec } from "./declension.js";
import type { EngineDiagnostic } from "./pipeline.js";
import type { ReadabilityReport } from "./readability.js";
import type { StyleRule } from "./style.js";

export interface ExtractedSiteSections {
  url: string;
  isHtml: boolean;
  htmlLang: string | null;
  title: string;
  metaDescription: string;
  headings: Array<{ tag: string; text: string }>;
  controls: Array<{ tag: string; text: string }>;
  paragraphs: string[];
}

export interface SiteAuditSection {
  id: string;
  labelIs: string;
  labelEn: string;
  text: string;
  fixedText: string;
  wordCount: number;
  errorCount: number;
  warningCount: number;
  diagnostics: EngineDiagnostic[];
  readability: ReadabilityReport | null;
}

export interface SiteAuditReport {
  url: string;
  isHtml: boolean;
  htmlLang: string | null;
  title: string;
  metaDescription: string;
  score: number;
  verdict: { code: string; is: string; en: string };
  stats: {
    words: number;
    headings: number;
    controls: number;
    paragraphs: number;
    errors: number;
    warnings: number;
  };
  byCategory: {
    grammar: number;
    style: number;
    declension: number;
    ui: number;
    other: number;
  };
  readability: ReadabilityReport | null;
  pageChecks: Array<{ id: string; ok: boolean; severity: "pass" | "warning" | "error"; labelIs: string; labelEn: string }>;
  uiLeftovers: Array<{
    ruleId: string;
    category: "ui";
    severity: "error";
    where: string;
    match: string;
    replacement: string;
    message: string;
  }>;
  sections: SiteAuditSection[];
}

export function decodeHtmlEntities(input: string): string;
export function extractSiteSections(input: string, opts?: { url?: string }): ExtractedSiteSections;
export function validatePublicSiteUrl(rawUrl: string): { href: string; hostname: string; isDotIs: boolean };
export function fetchSiteHtml(
  rawUrl: string,
  opts?: { fetchImpl?: typeof fetch; timeoutMs?: number; maxBytes?: number; maxRedirects?: number },
): Promise<{ url: string; hostname: string; html: string; truncated: boolean }>;
export function auditSiteHtml(
  html: string,
  opts?: {
    url?: string;
    rules?: StyleRule[];
    resources?: Record<string, unknown>;
    brandNames?: NameSpec[];
    presets?: string[];
    profile?: string;
    scope?: "all" | "product";
  },
): SiteAuditReport;
