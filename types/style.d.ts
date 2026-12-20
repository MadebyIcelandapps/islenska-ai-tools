export type StyleScope = "all" | "product";
export type StyleSeverity = "error" | "warning" | "warn";
export type StyleBasis = "native" | "grammar" | "ai" | "house";
export type TonePreset = "plain" | "casual" | "no-hype";
export type BundledRuleset = "is" | "en" | TonePreset;

export const PRESETS: readonly TonePreset[];

export interface StyleRuleEvidence {
  flagged: string;
  natural: string;
}

export interface StyleRuleExamples {
  bad: string[];
  good: string[];
}

export interface StyleRule {
  id: string;
  why: string;
  pattern: string;
  flags?: string;
  group?: string;
  preset?: TonePreset;
  scope?: StyleScope;
  severity?: StyleSeverity;
  suggest?: string;
  replace?: Record<string, string>;
  allowMarker?: string;
  lang?: string;
  langNeutral?: boolean;
  basis?: StyleBasis;
  origin?: string;
  evidence?: StyleRuleEvidence;
  examples?: StyleRuleExamples;
}

export interface StyleRuleBundle {
  rules: readonly StyleRule[];
  lang?: string;
  group?: string;
  preset?: TonePreset;
  _comment?: string;
}

export type RuleSource = BundledRuleset | (string & {}) | StyleRuleBundle;
export type RuleInput = RuleSource | readonly RuleInput[];

export interface StyleOptions {
  rules?: readonly StyleRule[];
  presets?: readonly TonePreset[];
  scope?: StyleScope;
  fileName?: string;
  lang?: "auto" | (string & {});
  maskedText?: string;
}

export interface StyleHit {
  rule: string;
  severity: StyleSeverity;
  line: number;
  column: number;
  match: string;
  why: string;
  suggest?: string;
  context: string;
}

export function validateRules(source: StyleRuleBundle | readonly StyleRule[]): StyleRule[];
export function compileRule(rule: Pick<StyleRule, "pattern" | "flags">): RegExp;
export function loadPreset(name: TonePreset): StyleRule[];
export function loadRules(source?: RuleInput): StyleRule[];
export function checkStyle(text: string, options?: StyleOptions): StyleHit[];
export function rewriteStyle(text: string, options?: StyleOptions): string;
