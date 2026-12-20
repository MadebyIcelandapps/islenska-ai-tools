import type { Case, CaseForms, NameSpec, PatternId, PatternInfo } from "./declension.js";
export { CASES, PATTERNS, checkDeclension, fixDeclension, formsOf, wrongFormsOf } from "./declension.js";

export type NounGender = "kk" | "kvk" | "hk";
export type NounNumber = "sg" | "pl";

export type CompoundHeadTuple = readonly [
  lemma: string,
  gender: NounGender,
  pattern: string,
  extra?: Record<string, unknown>,
];

export interface CompoundHeadObject {
  lemma: string;
  gender: NounGender;
  pattern: string;
  extra?: Record<string, unknown>;
}

export type CompoundHeadEntry = CompoundHeadTuple | CompoundHeadObject;

export interface NounInflection {
  lemma: string;
  gender: NounGender;
  invariant?: boolean;
  sgIndef?: CaseForms;
  sgDef?: CaseForms;
  plIndef?: CaseForms;
  plDef?: CaseForms;
}

export interface HeadSurfaceRecord {
  head: string;
  gender: NounGender;
  number: NounNumber;
  definite: boolean;
  cases: Case[];
  pattern: string;
}

export interface HeadIndex {
  exactMap: Map<string, HeadSurfaceRecord[]>;
  suffixMap: Map<string, HeadSurfaceRecord[]>;
  byLemma: Map<string, NounInflection>;
  stopList: Set<string>;
  maxSuffixLen: number;
}

export interface NounAnalysis {
  surface: string;
  lemma: string;
  head: string;
  prefix: string;
  gender: NounGender;
  number: NounNumber;
  cases: Case[];
  definite: boolean;
  source: "configured" | "head-exact" | "compound-head" | "derivational-suffix";
  confidence: number;
}

export const PATTERNS_V2: Readonly<Record<string, PatternInfo & { gender?: NounGender }>>;

export function applyUUmlaut(stem: string, options?: { polysyllabicBeforeU?: boolean }): string;
export function reverseUUmlaut(stem: string): string;
export function applySyncope(stem: string): string;
export function attachDefinite(
  indefForm: string,
  gender: NounGender,
  number: NounNumber,
  caseName: Case,
  options?: { defShort?: boolean },
): string;
export function inflectNoun(spec?: {
  name?: string;
  pattern?: PatternId | string;
  gender?: NounGender;
  forms?: CaseForms;
  invariant?: boolean;
  extra?: Record<string, unknown>;
}): NounInflection;
export function buildHeadIndex(
  headsInput?: readonly CompoundHeadEntry[] | { heads?: readonly CompoundHeadEntry[]; stopList?: readonly string[] },
  stopListInput?: readonly string[],
): HeadIndex;
export function resolveCompoundHead(surface: string, headIndex: HeadIndex | null): NounAnalysis | null;
export function analyzeNoun(
  surface: string,
  options?: { headIndex?: HeadIndex | null; names?: readonly NameSpec[] },
): NounAnalysis[];
