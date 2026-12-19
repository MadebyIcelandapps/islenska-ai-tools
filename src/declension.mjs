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

function loadRulesFile() {
  return JSON.parse(fs.readFileSync(GOVERNORS_FILE, "utf8"));
}

/** The bundled list of words that govern a case (see rules/governors.json). */
export function defaultGovernors() {
  return loadRulesFile().governors;
}

/** The bundled list of curated intervening adjectives and modifiers (see rules/governors.json). */
export function defaultModifiers() {
  return loadRulesFile().modifiers ?? [];
}

function withDefaults(options = {}) {
  return {
    ...options,
    governors: options.governors === undefined ? defaultGovernors() : options.governors,
    modifiers: options.modifiers === undefined ? defaultModifiers() : options.modifiers,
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
