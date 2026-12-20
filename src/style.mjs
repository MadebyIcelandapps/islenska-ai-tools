// Natural Icelandic style, calque, grammar and AI-output checker.
//
// Three-layer public architecture:
//   1. Default rules (rules/is/, ON by default): objective Icelandic errors only
//      (mistranslations, unnatural English calques, grammar/case/formatting, raw English jargon).
//   2. Opt-in tone presets (rules/presets/, OFF by default, warning-only):
//      "plain" (formal officialese, stiff coinages, phrasing preferences),
//      "casual" (uncontracted questions like "Vilt þú" -> "Viltu"),
//      "no-hype" (marketing clichés and repeated exclamation marks).
//   3. Personal/brand house rules: never bundled; pass custom rules via loadRules(fileOrObj).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateRules,
  compileRule,
  checkStyle as checkStyleCore,
  rewriteStyle as rewriteStyleCore,
} from "./style-core.mjs";

export { validateRules, compileRule };

export const PRESETS = Object.freeze(["plain", "casual", "no-hype"]);

const BUNDLED_DEFAULT = {
  is: new URL("../rules/is/", import.meta.url),
};

const BUNDLED_PRESETS = {
  plain: new URL("../rules/presets/plain.json", import.meta.url),
  casual: new URL("../rules/presets/casual.json", import.meta.url),
  "no-hype": new URL("../rules/presets/no-hype.json", import.meta.url),
};

/** Load one opt-in tone preset ("plain", "casual", or "no-hype"). Always warning-only, OFF by default. */
export function loadPreset(name) {
  if (typeof name !== "string" || !Object.hasOwn(BUNDLED_PRESETS, name)) {
    throw new Error(`unknown preset "${name}". Valid presets: ${PRESETS.join(", ")}`);
  }
  const where = fileURLToPath(BUNDLED_PRESETS[name]);
  const parsed = JSON.parse(fs.readFileSync(where, "utf8"));
  return validateRules(parsed).map((r) => ({ lang: "is", preset: name, ...r, severity: "warning" }));
}

/**
 * Load rules from a file or folder path, a parsed object, a default bundle ("is",
 * or "en" which returns []), or an opt-in tone preset ("plain", "casual", "no-hype").
 */
export function loadRules(source = "is") {
  if (Array.isArray(source)) {
    const all = source.flatMap((s) => loadRules(s));
    return all;
  }
  if (typeof source === "string") {
    if (source === "en") return [];
    if (Object.hasOwn(BUNDLED_PRESETS, source)) return loadPreset(source);
    const where = BUNDLED_DEFAULT[source] ? fileURLToPath(BUNDLED_DEFAULT[source]) : source;
    const lang = BUNDLED_DEFAULT[source] ? source : undefined;
    const files = fs.statSync(where).isDirectory()
      ? fs.readdirSync(where).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(where, f))
      : [where];
    const rules = files.flatMap((f) => loadRules(JSON.parse(fs.readFileSync(f, "utf8"))));
    const ids = new Set();
    for (const r of rules) {
      if (ids.has(r.id)) throw new Error(`rule id twice: ${r.id}`);
      ids.add(r.id);
    }
    return lang ? rules.map((r) => ({ lang, ...r })) : rules;
  }
  return validateRules(source);
}

/**
 * Every hit: [{ rule, severity, line, column, match, why, suggest, context }].
 * Defaults to the bundled objective Icelandic rules (opt-in tone presets are OFF unless passed).
 */
export function checkStyle(text, { rules = loadRules("is"), presets = [], scope = "all", fileName, lang } = {}) {
  const effectiveRules = presets.length ? [...rules, ...presets.flatMap((p) => loadPreset(p))] : rules;
  return checkStyleCore(text, { rules: effectiveRules, scope, fileName, lang });
}

/**
 * The text with every matched rule's "replace" words swapped (capitals kept,
 * addresses and HTML markup untouched). Defaults to the bundled objective Icelandic rules.
 */
export function rewriteStyle(text, { rules = loadRules("is"), presets = [], scope = "all", fileName, lang } = {}) {
  const effectiveRules = presets.length ? [...rules, ...presets.flatMap((p) => loadPreset(p))] : rules;
  return rewriteStyleCore(text, { rules: effectiveRules, scope, fileName, lang });
}
