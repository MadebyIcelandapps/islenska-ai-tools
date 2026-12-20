// Node entry point for Engine v2 unified pipeline.
// Lazily loads and caches MIT rule tables from rules/ once per process.

import fs from "node:fs";
import { PRESETS, loadPreset, loadRules } from "./style.mjs";
import { defaultGovernors, defaultModifiers } from "./declension.mjs";
import { buildHeadIndex } from "./declension-v2.mjs";
import { buildCountableIndex } from "./numerals.mjs";
import { PROFILES, PROFILE_NAMES, resolveProfile } from "./profiles.mjs";
import { analyzeCore, analyzeWithBridgesCore, createKnownWordChecker } from "./pipeline-core.mjs";

export { PROFILES, PROFILE_NAMES, resolveProfile, analyzeCore, analyzeWithBridgesCore, createKnownWordChecker };

let cachedResources = null;

function readRuleJson(relPath) {
  return JSON.parse(fs.readFileSync(new URL(relPath, import.meta.url), "utf8"));
}

/** Lazily load and cache all bundled Engine v2 rule tables and indices. */
export function defaultResources() {
  if (cachedResources) return cachedResources;
  const headsData = readRuleJson("../rules/compound-heads.json");
  const countableData = readRuleJson("../rules/countable-nouns.json");
  const syntaxFrames = readRuleJson("../rules/syntax-frames.json");
  const splitData = readRuleJson("../rules/split-compounds.json");

  const headIndex = buildHeadIndex(headsData);
  const countableIndex = buildCountableIndex(countableData, headIndex);
  const presetRulesMap = Object.fromEntries(PRESETS.map((p) => [p, loadPreset(p)]));

  cachedResources = {
    isRules: loadRules("is"),
    presetRulesMap,
    governors: defaultGovernors(),
    modifiers: defaultModifiers(),
    headIndex,
    countableIndex,
    syntaxFrames,
    splitData,
  };
  return cachedResources;
}

/** Synchronous, zero-I/O Engine v2 analysis using bundled MIT rules and structural modules. */
export function analyze(text, options = {}) {
  return analyzeCore(text, options, defaultResources());
}

/** Async Engine v2 analysis with opt-in bridges (external bridges disabled unless allowExternalData: true). */
export function analyzeWithBridges(text, options = {}, bridges = [], bridgeOptions = {}) {
  return analyzeWithBridgesCore(text, options, defaultResources(), bridges, bridgeOptions);
}
