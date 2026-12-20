import type { EngineDiagnostic } from "./pipeline.js";

export interface ExtractedDate {
  raw: string;
  day: number;
  month: number;
  year: number | null;
  key: string;
  monthDay: string;
  index: number;
  end: number;
}

export interface ExtractedNumber {
  raw: string;
  value: number | string;
  index: number;
}

export interface UntracedNumbersOptions {
  allowUpTo?: number;
  allow?: ReadonlyArray<string | number>;
}

export interface LocaleNumberDiagnostic extends EngineDiagnostic {
  module: "numbers";
  category: "numbers";
  column: number;
}

export interface KennitalaValidation {
  valid: boolean;
  kind: "individual" | "organization" | null;
  masked: string;
  reason?: string;
}

export interface LocaleNumberOptions {
  lang?: "is" | "en" | "da" | (string & {});
  fileName?: string;
}

export function extractDates(text: string): ExtractedDate[];
export function extractNumbers(text: string): ExtractedNumber[];
export function untracedNumbers(
  reply: string,
  sources: ReadonlyArray<string | null | undefined>,
  options?: UntracedNumbersOptions,
): ExtractedNumber[];
export function validateLocaleNumbers(
  text: string,
  options?: LocaleNumberOptions,
): LocaleNumberDiagnostic[];
export function validateKennitala(raw: string): KennitalaValidation;
