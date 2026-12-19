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
  checkStyle,
  compileRule,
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
  detectLanguage,
  foreignSentences,
} from "./language.mjs";

export {
  extractDates,
  extractNumbers,
  untracedNumbers,
} from "./numbers.mjs";

export {
  LB,
  RB,
  escapeRe,
  keepCase,
  lineAt,
  lineCol,
  maskAddresses,
  visibleText,
} from "./text.mjs";
