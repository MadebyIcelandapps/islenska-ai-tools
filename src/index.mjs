// Root entry point re-exporting all public APIs from islenska-ai-tools.

export {
  CASES,
  CASE_NAMES,
  PATTERNS,
  checkDeclension,
  defaultGovernors,
  defaultModifiers,
  fixDeclension,
  formsOf,
  wrongFormsOf,
} from "./declension.mjs";

export {
  PRESETS,
  checkStyle,
  compileRule,
  loadPreset,
  loadRules,
  rewriteStyle,
  validateRules,
} from "./style.mjs";

export {
  BOOKING_CLAIM,
  DEFERRAL,
  loadReplies,
  loadSuite,
  normalizeReplies,
  parseReplies,
  runChecks,
  runSuite,
} from "./evals.mjs";

export {
  compareModels,
  formatScoreboardJson,
  formatScoreboardMarkdown,
  formatScoreboardTable,
} from "./scoreboard.mjs";

export {
  detectAsciiIcelandic,
  detectLanguage,
  foldIcelandic,
  foreignSentences,
} from "./language.mjs";

export {
  extractDates,
  extractNumbers,
  untracedNumbers,
  validateKennitala,
  validateLocaleNumbers,
} from "./numbers.mjs";

export {
  LB,
  RB,
  escapeRe,
  keepCase,
  lineAt,
  lineCol,
  maskAddresses,
  scanHtmlTokens,
  visibleText,
} from "./text.mjs";

export {
  buildLineStarts,
  foldWord,
  maskDocument,
  offsetToLineCol,
  tokenize,
} from "./tokenize.mjs";

export {
  PATTERNS_V2,
  analyzeNoun,
  applySyncope,
  applyUUmlaut,
  attachDefinite,
  buildHeadIndex,
  inflectNoun,
  resolveCompoundHead,
  reverseUUmlaut,
} from "./declension-v2.mjs";

export { checkSyntax } from "./syntax.mjs";

export {
  buildCountableIndex,
  checkNumerals,
  inflectNumeral,
} from "./numerals.mjs";

export { checkCohesion } from "./cohesion.mjs";

export {
  effectiveWordLength,
  scoreReadability,
} from "./readability.mjs";

export {
  PROFILES,
  PROFILE_NAMES,
  resolveProfile,
} from "./profiles.mjs";

export {
  analyze,
  analyzeCore,
  analyzeWithBridges,
  analyzeWithBridgesCore,
  createKnownWordChecker,
  defaultResources,
} from "./pipeline.mjs";

export {
  BIN_API_BASE,
  BIN_ATTRIBUTION,
  createBinApiAdapter,
  lookupBinWord,
} from "./bridges/bin-api.mjs";

export { createGlossaryAdapter } from "./bridges/glossary.mjs";
