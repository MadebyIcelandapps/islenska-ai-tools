import type { NameSpec } from "./declension.js";
import type { BridgeAdapter } from "./pipeline.js";

export interface GlossaryPreferredTerm {
  wrong: string;
  right: string;
  why?: string;
  severity?: "error" | "warning";
}

export interface GlossaryConfig {
  names?: readonly NameSpec[];
  allowedCompounds?: readonly string[];
  preferredTerms?: readonly GlossaryPreferredTerm[];
}

export interface GlossaryAdapter extends BridgeAdapter {
  names: NameSpec[];
  allowedCompounds: Set<string>;
  preferredTerms: GlossaryPreferredTerm[];
}

export function createGlossaryAdapter(config?: GlossaryConfig): GlossaryAdapter;
