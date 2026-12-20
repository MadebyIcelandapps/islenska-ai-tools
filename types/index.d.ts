export * from "./declension.js";
export * from "./style.js";
export * from "./evals.js";
export * from "./scoreboard.js";
export * from "./language.js";
export * from "./numbers.js";
export * from "./tokenize.js";
export * from "./declension-v2.js";
export * from "./syntax.js";
export * from "./numerals.js";
export * from "./cohesion.js";
export * from "./readability.js";
export * from "./profiles.js";
export * from "./pipeline.js";
export * from "./bin-api.js";
export * from "./glossary.js";
export * from "./bench-v2.js";
export * from "./bench-cost.js";
export * from "./bench-runner.js";
export * from "./site-check.js";

export interface LineCol {
  line: number;
  column: number;
}

export interface HtmlTokenSpan {
  kind: "html-comment" | "html-script" | "html-style" | "html-tag";
  start: number;
  end: number;
}

export const LB: string;
export const RB: string;

export function escapeRe(s: string): string;
export function maskAddresses(text: string): string;
export function scanHtmlTokens(text: string): HtmlTokenSpan[];
export function visibleText(fileName: string | undefined, text: string): string;
export function lineCol(text: string, index: number): LineCol;
export function lineAt(text: string, index: number): string;
export function keepCase(from: string, to: string): string;
