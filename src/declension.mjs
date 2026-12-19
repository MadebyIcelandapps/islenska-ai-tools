// Node entry point for the Icelandic name declension checker.
// Re-exports the pure browser-safe core from ./declension-core.mjs and wires the
// bundled rules/governors.json as default governors and modifiers.

import fs from "node:fs";
import {
  CASES,
  CASE_NAMES,
  PATTERNS,
  formsOf,
  wrongFormsOf,
  checkDeclension as checkDeclensionCore,
  fixDeclension as fixDeclensionCore,
} from "./declension-core.mjs";

export { CASES, CASE_NAMES, PATTERNS, formsOf, wrongFormsOf };

const GOVERNORS_FILE = new URL("../rules/governors.json", import.meta.url);
let cachedRules = null;

function loadRulesFile() {
  if (!cachedRules) {
    const parsed = JSON.parse(fs.readFileSync(GOVERNORS_FILE, "utf8"));
    cachedRules = {
      governors: parsed.governors,
      modifiers: parsed.modifiers ?? [],
    };
  }
  return cachedRules;
}

/** The bundled list of words that govern a case (see rules/governors.json). */
export function defaultGovernors() {
  return loadRulesFile().governors.slice();
}

/** The bundled list of curated intervening adjectives and modifiers (see rules/governors.json). */
export function defaultModifiers() {
  return loadRulesFile().modifiers.slice();
}

function withDefaults(options = {}) {
  const rules = options.governors === undefined || options.modifiers === undefined ? loadRulesFile() : null;
  return {
    ...options,
    governors: options.governors === undefined ? rules.governors : options.governors,
    modifiers: options.modifiers === undefined ? rules.modifiers : options.modifiers,
  };
}

/**
 * Check name declension using bundled governors and modifiers by default.
 * Pass explicit governors/modifiers to override.
 */
export function checkDeclension(text, options) {
  return checkDeclensionCore(text, withDefaults(options));
}

/** Fix every unambiguous declension error using bundled governors and modifiers by default. */
export function fixDeclension(text, options) {
  return fixDeclensionCore(text, withDefaults(options));
}
