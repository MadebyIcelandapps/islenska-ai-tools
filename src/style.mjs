// Banned-phrase and house-style checker for Icelandic (and English) copy.
//
// Grammar tools find errors. This finds words that are correct Icelandic but
// wrong for your brand: stiff loan words, sales clichés, VAT talk in prices,
// the long dash. The lists are JSON files you own: rules/is/ holds the Icelandic
// rules, one file per group, and rules/en-house-style.json the English ones.
// Each rule says why, and what to say instead.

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

const BUNDLED = {
  is: new URL("../rules/is/", import.meta.url),
  en: new URL("../rules/en-house-style.json", import.meta.url),
};

/** Rules from a file or folder path, a parsed object, or a bundled name ("is", "en"). Bundled rules carry their language. */
export function loadRules(source = "is") {
  if (Array.isArray(source)) return source.flatMap((s) => loadRules(s));
  if (typeof source === "string") {
    const where = BUNDLED[source] ? fileURLToPath(BUNDLED[source]) : source;
    const lang = BUNDLED[source] ? source : undefined;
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
 * Defaults to the bundled Icelandic rules when rules is omitted.
 */
export function checkStyle(text, { rules = loadRules("is"), scope = "all", fileName, lang } = {}) {
  return checkStyleCore(text, { rules, scope, fileName, lang });
}

/**
 * The text with every matched rule's "replace" words swapped (capitals kept,
 * addresses and HTML markup untouched). Defaults to the bundled Icelandic rules.
 */
export function rewriteStyle(text, { rules = loadRules("is"), scope = "all", fileName, lang } = {}) {
  return rewriteStyleCore(text, { rules, scope, fileName, lang });
}
