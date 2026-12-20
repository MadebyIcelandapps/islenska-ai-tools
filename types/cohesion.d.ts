import type { NameSpec } from "./declension.js";
import type { HeadIndex } from "./declension-v2.js";
import type { EngineDiagnostic } from "./pipeline.js";
import type { TokenizedDocument } from "./tokenize.js";

export interface SplitCompoundsData {
  tier1?: readonly (readonly [string, string])[];
  tier2?: readonly (readonly [string, string, string?])[];
  boundStems?: readonly string[];
}

export interface CohesionOptions {
  headIndex?: HeadIndex | null;
  splitData?: SplitCompoundsData | null;
  names?: readonly NameSpec[];
  allowedCompounds?: ReadonlySet<string> | null;
  checkSplitCompounds?: boolean;
  enableProductiveSplitWarn?: boolean;
  checkPronounConsistency?: boolean;
}

export function checkCohesion(
  docOrText: string | TokenizedDocument,
  options?: CohesionOptions,
): EngineDiagnostic[];
