import type { NameSpec } from "./declension.js";
import type { HeadIndex } from "./declension-v2.js";
import type { EngineDiagnostic } from "./pipeline.js";
import type { TokenizedDocument } from "./tokenize.js";

export interface SyntaxOptions {
  headIndex?: HeadIndex | null;
  frames?: Record<string, unknown>;
  names?: readonly NameSpec[];
  checkDualCasePreps?: boolean;
  checkObliqueSubjects?: boolean;
  checkFixedPreps?: boolean;
  checkV2Order?: boolean;
}

export function checkSyntax(
  docOrText: string | TokenizedDocument,
  options?: SyntaxOptions,
): EngineDiagnostic[];
