import type { TonePreset, StyleScope } from "./style.js";

export type ProfileName =
  | "objective"
  | "customer-reply"
  | "web-copy"
  | "skyrt-mal"
  | "ui-strings"
  | "email";

export interface ProfileModules {
  readonly style: boolean;
  readonly declension: boolean;
  readonly syntax: boolean;
  readonly numerals: boolean;
  readonly splitCompounds: boolean;
  readonly pronounCohesion: boolean;
  readonly numbersLocale: boolean;
  readonly readability: boolean;
}

export interface ProfileSyntaxOptions {
  readonly checkDualCasePreps: boolean;
  readonly checkObliqueSubjects: boolean;
  readonly checkFixedPreps: boolean;
  readonly checkV2Order: boolean;
}

export interface EngineProfile {
  readonly name: ProfileName;
  readonly styleScope: StyleScope;
  readonly defaultPresets: readonly TonePreset[];
  readonly maskEmailQuotes: boolean;
  readonly modules: ProfileModules;
  readonly syntaxOptions: ProfileSyntaxOptions;
}

export const PROFILES: Readonly<Record<ProfileName, EngineProfile>>;
export const PROFILE_NAMES: readonly ProfileName[];

export function resolveProfile(name?: ProfileName): EngineProfile;
