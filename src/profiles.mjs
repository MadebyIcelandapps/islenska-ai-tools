// Domain profiles matrix for Engine v2 (zero node:* imports).
// Layer 1 objective rules + v2 structural checks ON by default; Layer 2 presets OFF by default (except skyrt-mal).

const BASE_MODS = Object.freeze({
  style: true,
  declension: true,
  syntax: true,
  numerals: true,
  splitCompounds: true,
  pronounCohesion: true,
  numbersLocale: true,
  readability: true,
});

const BASE_SYNTAX = Object.freeze({
  checkDualCasePreps: true,
  checkObliqueSubjects: true,
  checkFixedPreps: true,
  checkV2Order: true,
});

const makeProfile = (name, extra = {}) =>
  Object.freeze({
    name,
    styleScope: extra.styleScope ?? "all",
    defaultPresets: Object.freeze(extra.defaultPresets ?? []),
    maskEmailQuotes: Boolean(extra.maskEmailQuotes),
    modules: Object.freeze({ ...BASE_MODS, ...(extra.modules ?? {}) }),
    syntaxOptions: Object.freeze({ ...BASE_SYNTAX, ...(extra.syntaxOptions ?? {}) }),
  });

export const PROFILES = Object.freeze({
  objective: makeProfile("objective"),
  "customer-reply": makeProfile("customer-reply"),
  "web-copy": makeProfile("web-copy", { styleScope: "product" }),
  "skyrt-mal": makeProfile("skyrt-mal", { styleScope: "product", defaultPresets: ["plain"] }),
  "ui-strings": makeProfile("ui-strings", {
    styleScope: "product",
    modules: { pronounCohesion: false, readability: false },
    syntaxOptions: { checkDualCasePreps: false, checkV2Order: false },
  }),
  email: makeProfile("email", { maskEmailQuotes: true }),
});

export const PROFILE_NAMES = Object.freeze(Object.keys(PROFILES));

export function resolveProfile(name = "objective") {
  if (!Object.hasOwn(PROFILES, name)) {
    throw new Error(`unknown profile "${name}". Valid profiles: ${PROFILE_NAMES.join(", ")}`);
  }
  return PROFILES[name];
}
