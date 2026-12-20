import type { Case, Governor, NameSpec } from "./declension.js";
import type { HeadIndex, NounGender, NounInflection, NounNumber } from "./declension-v2.js";
import type { EngineDiagnostic } from "./pipeline.js";
import type { TokenizedDocument } from "./tokenize.js";

export type NumeralValue = 1 | 2 | 3 | 4 | "both";

export type CountableNounTuple = readonly [
  lemma: string,
  gender: NounGender,
  pattern: string,
  extra?: Record<string, unknown>,
];

export interface CountableData {
  timeNouns?: readonly string[];
  pluraliaTantum?: readonly string[];
  nouns?: readonly CountableNounTuple[];
  sharedHeads?: readonly string[];
}

export interface CountableNounRecord {
  lemma: string;
  head: string;
  prefix: string;
  gender: NounGender;
  number: NounNumber;
  definite: boolean;
  cases: Case[];
  paradigm: NounInflection;
}

export interface CountableIndex {
  bySurface: Map<string, CountableNounRecord[]>;
  byLemma: Map<string, NounInflection>;
  timeNouns: Set<string>;
  pluraliaTantum: Set<string>;
}

export interface NumeralOptions {
  countableIndex?: CountableIndex | null;
  headIndex?: HeadIndex | null;
  governors?: readonly Governor[];
  modifiers?: readonly string[];
  names?: readonly NameSpec[];
}

export function inflectNumeral(value: NumeralValue, gender: NounGender, caseName: Case): string[];
export function buildCountableIndex(
  countableData?: CountableData | null,
  headIndex?: HeadIndex | null,
): CountableIndex;
export function checkNumerals(
  docOrText: string | TokenizedDocument,
  options?: NumeralOptions,
): EngineDiagnostic[];
