export type Case = "nf" | "þf" | "þgf" | "ef";

export type PatternId =
  | "veikt-kk-i"
  | "veikt-kvk-a"
  | "sterkt-kk-ur"
  | "sterkt-kk-0"
  | "sterkt-kk-ll"
  | "sterkt-kvk-0"
  | "sterkt-kvk-u"
  | "sterkt-hk-0"
  | "sterkt-hk-i";

export interface PatternInfo {
  readonly label: string;
  readonly description: string;
  readonly example: string;
}

export interface CaseForms {
  nf: string;
  þf: string;
  þgf: string;
  ef: string;
}

export interface NameSpec {
  name?: string;
  pattern?: PatternId;
  forms?: CaseForms;
  wrongForms?: readonly string[];
  anyCase?: boolean;
  invariant?: boolean;
}

export interface Governor {
  word: string;
  cases: readonly Case[];
  kind?: string;
  ambiguous?: string;
  warnCases?: readonly Case[];
  warnReason?: string;
}

export interface DeclensionOptions {
  names: readonly NameSpec[];
  governors?: readonly Governor[];
  modifiers?: readonly string[];
  fileName?: string;
  maskedText?: string;
}

export interface DeclensionHit {
  index: number;
  line: number;
  column: number;
  governor: string | null;
  modifier?: string;
  found: string;
  expected: string[];
  cases: Case[];
  level: "error" | "warning";
  message: string;
}

export const CASES: readonly ["nf", "þf", "þgf", "ef"];
export const CASE_NAMES: Readonly<Record<Case, string>>;
export const PATTERNS: Readonly<Record<PatternId, PatternInfo>>;

export function formsOf(spec: Pick<NameSpec, "name" | "pattern" | "forms">): CaseForms;
export function wrongFormsOf(spec?: Pick<NameSpec, "name" | "pattern" | "wrongForms">): string[];
export function defaultGovernors(): Governor[];
export function defaultModifiers(): string[];
export function checkDeclension(text: string, options: DeclensionOptions): DeclensionHit[];
export function fixDeclension(text: string, options: DeclensionOptions): string;
