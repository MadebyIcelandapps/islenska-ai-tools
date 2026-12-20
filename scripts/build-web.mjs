#!/usr/bin/env node
// Build (or --check) the zero-backend Engine v2 browser bundle under web/lib/ and web/rules-bundle.json.
//
//   node scripts/build-web.mjs          # minify core modules + generate web/rules-bundle.json
//   node scripts/build-web.mjs --check  # exit 0 when up to date, 1 when drifted

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateRules } from "../src/style-core.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CORE_MODULES = [
  "text.mjs",
  "language.mjs",
  "numbers.mjs",
  "style-core.mjs",
  "declension-core.mjs",
  "tokenize.mjs",
  "declension-v2.mjs",
  "syntax.mjs",
  "numerals.mjs",
  "cohesion.mjs",
  "readability.mjs",
  "profiles.mjs",
  "pipeline-core.mjs",
];

export const BRIDGE_MODULES = [
  "bridges/bin-api.mjs",
  "bridges/glossary.mjs",
  "site-check.mjs",
];

export const ALL_WEB_MODULES = [...CORE_MODULES, ...BRIDGE_MODULES];

const NODE_IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["']node:/;

export function assertBrowserSafe(source, fileLabel) {
  if (NODE_IMPORT_RE.test(source)) {
    throw new Error(`${fileLabel} contains a node:* import and cannot be bundled for the browser`);
  }
}

const REGEX_PREV_KEYWORDS = new Set([
  "return", "case", "throw", "in", "of", "typeof", "void", "delete", "new", "yield", "await", "else", "do",
]);
const CONDITION_KEYWORDS = new Set(["if", "while", "for", "with"]);
const IDENT_CHAR_RE = /[A-Za-z0-9_$]/;

function needsTokenSeparator(prevCh, nextCh) {
  if (!prevCh || !nextCh) return false;
  if (IDENT_CHAR_RE.test(prevCh) && IDENT_CHAR_RE.test(nextCh)) return true;
  if ((prevCh === "+" && nextCh === "+") || (prevCh === "-" && nextCh === "-")) return true;
  if (prevCh === "/" && (nextCh === "/" || nextCh === "*")) return true;
  return false;
}

/**
 * Deterministic, zero-dependency JS comment and indentation stripper for browser bundles.
 * Safely handles strings, nested template literals (${...}), regex literals after control
 * headers (if/while/for/with), CR-only comments, and ASI-significant multiline block comments.
 */
export function minifyJs(src) {
  let out = "";
  const n = src.length;
  let i = 0;
  let lastNonWs = "";
  let lastWord = "";
  let afterConditionClose = false;
  const parenStack = []; // true if matching '(' belongs to if/while/for/with header
  const templateBraceStack = []; // brace depth inside active ${...} template expressions

  const canStartRegex = () => {
    if (afterConditionClose) return true;
    if (!lastNonWs) return true;
    if ("([{:;,=!?&|+-*%^~<>".includes(lastNonWs)) return true;
    if (REGEX_PREV_KEYWORDS.has(lastWord)) return true;
    return false;
  };

  const scanTemplateChunk = () => {
    // Assumes src[i] is '`' (start of template) or '}' (resuming after ${...}).
    out += src[i];
    i++;
    while (i < n) {
      const c = src[i];
      if (c === "\\") {
        out += src.slice(i, Math.min(n, i + 2));
        i += 2;
        continue;
      }
      if (c === "`") {
        out += "`";
        i++;
        lastNonWs = "`";
        lastWord = "";
        afterConditionClose = false;
        return;
      }
      if (c === "$" && src[i + 1] === "{") {
        out += "${";
        i += 2;
        templateBraceStack.push(0);
        lastNonWs = "{";
        lastWord = "";
        afterConditionClose = false;
        return;
      }
      out += c;
      i++;
    }
  };

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];

    // String literals
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < n && src[j] !== q) {
        if (src[j] === "\\") j += 2;
        else j++;
      }
      out += src.slice(i, Math.min(n, j + 1));
      lastNonWs = q;
      lastWord = "";
      afterConditionClose = false;
      i = j + 1;
      continue;
    }

    // Template literals (stack-safe for nested templates, comments and ${...} expressions)
    if (ch === "`") {
      scanTemplateChunk();
      continue;
    }

    // Single-line comment (handle LF, CR, LS, PS line terminators)
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && src[i] !== "\n" && src[i] !== "\r" && src[i] !== "\u2028" && src[i] !== "\u2029") i++;
      continue;
    }

    // Block comment (preserve newline for ASI or space when separating tokens like const/**/x)
    if (ch === "/" && next === "*") {
      let j = i + 2;
      let hasLineBreak = false;
      while (j < n && !(src[j] === "*" && src[j + 1] === "/")) {
        if (src[j] === "\n" || src[j] === "\r" || src[j] === "\u2028" || src[j] === "\u2029") hasLineBreak = true;
        j++;
      }
      i = Math.min(n, j + 2);
      const prevCh = out[out.length - 1] || "";
      const nextCh = src[i] || "";
      if (hasLineBreak) {
        if (out.length > 0 && !"\n;{,[(:&|".includes(prevCh)) out += "\n";
      } else if (needsTokenSeparator(prevCh, nextCh)) {
        out += " ";
      }
      continue;
    }

    // Regex literal
    if (ch === "/" && canStartRegex()) {
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === "[") inClass = true;
        else if (src[j] === "]") inClass = false;
        else if (!inClass && src[j] === "/") break;
        else if (src[j] === "\n" || src[j] === "\r") break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out += src.slice(i, j);
      lastNonWs = "/";
      lastWord = "";
      afterConditionClose = false;
      i = j;
      continue;
    }

    // Collapse newlines
    if (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029") {
      while (
        i < n &&
        (src[i] === "\n" || src[i] === "\r" || src[i] === "\u2028" || src[i] === "\u2029" || src[i] === " " || src[i] === "\t")
      ) {
        i++;
      }
      if (out.length > 0 && !"\n;{,[(:&|".includes(out[out.length - 1])) out += "\n";
      continue;
    }

    // Collapse horizontal whitespace safely
    if (ch === " " || ch === "\t") {
      while (i < n && (src[i] === " " || src[i] === "\t")) i++;
      const prevCh = out[out.length - 1] || "";
      const nextCh = src[i] || "";
      const dropAfter = "\n ([{,;=&|?:<>*%!".includes(prevCh);
      const dropBefore = "\n\r)]},;=&|?:<>*%".includes(nextCh);
      if (out.length > 0 && (!dropAfter && !dropBefore || needsTokenSeparator(prevCh, nextCh))) {
        out += " ";
      }
      continue;
    }

    // Track braces inside template literal ${...} expressions
    if (templateBraceStack.length > 0) {
      if (ch === "{") {
        templateBraceStack[templateBraceStack.length - 1]++;
      } else if (ch === "}") {
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          scanTemplateChunk();
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1]--;
      }
    }

    // Track parentheses for control-statement headers (if/while/for/with (...) /regex/)
    if (ch === "(") {
      parenStack.push(CONDITION_KEYWORDS.has(lastWord));
      out += ch;
      lastNonWs = ch;
      lastWord = "";
      afterConditionClose = false;
      i++;
      continue;
    }
    if (ch === ")") {
      afterConditionClose = parenStack.length > 0 ? Boolean(parenStack.pop()) : false;
      out += ch;
      lastNonWs = ch;
      lastWord = "";
      i++;
      continue;
    }

    // Track identifier words for regex-vs-division and condition-header detection
    if (IDENT_CHAR_RE.test(ch)) {
      let j = i;
      while (j < n && IDENT_CHAR_RE.test(src[j])) j++;
      const word = src.slice(i, j);
      out += word;
      lastWord = word;
      lastNonWs = word[word.length - 1];
      afterConditionClose = false;
      i = j;
      continue;
    }

    out += ch;
    lastNonWs = ch;
    lastWord = "";
    afterConditionClose = false;
    i++;
  }

  return out.trim() + "\n";
}

/** Verify generated ESM syntax using Node's native V8 parser (--check). */
export function verifyModuleSyntax(code, label) {
  const res = spawnSync(process.execPath, ["--check", "--input-type=module"], {
    input: code,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`Minified module ${label} failed V8 syntax check:\n${res.stderr || res.stdout}`);
  }
}

function pickRule(rule, lang, preset) {
  const out = {
    id: rule.id,
    lang,
  };
  if (rule.group !== undefined) out.group = rule.group;
  if (preset !== undefined) out.preset = preset;
  else if (rule.preset !== undefined) out.preset = rule.preset;
  out.why = rule.why;
  out.pattern = rule.pattern;
  if (rule.flags !== undefined) out.flags = rule.flags;
  if (rule.scope && rule.scope !== "all") out.scope = rule.scope;
  const sev = preset !== undefined ? "warning" : (rule.severity ?? "error");
  if (sev !== "error") out.severity = sev;
  if (rule.langNeutral === true) out.langNeutral = true;
  if (rule.allowMarker !== undefined) out.allowMarker = rule.allowMarker;
  if (rule.suggest !== undefined) out.suggest = rule.suggest;
  if (rule.replace !== undefined) out.replace = rule.replace;
  return out;
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadUniqueRules(files, lang, preset) {
  const rules = [];
  const seen = new Set();
  for (const file of files) {
    const parsed = validateRules(loadJson(file));
    for (const r of parsed) {
      if (seen.has(r.id)) throw new Error(`duplicate ${preset ?? lang} rule id: ${r.id}`);
      seen.add(r.id);
      rules.push(pickRule(r, lang, preset));
    }
  }
  return rules;
}

const PRESET_NAMES = ["plain", "casual", "no-hype"];

export function buildBundle(rootDir = ROOT) {
  const pkg = loadJson(path.join(rootDir, "package.json"));
  const isDir = path.join(rootDir, "rules", "is");
  const isFiles = fs
    .readdirSync(isDir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => path.join(isDir, f));
  const presetsDir = path.join(rootDir, "rules", "presets");
  const presets = {};
  const presetCounts = {};
  for (const name of PRESET_NAMES) {
    const presetFile = path.join(presetsDir, `${name}.json`);
    const list = fs.existsSync(presetFile) ? loadUniqueRules([presetFile], "is", name) : [];
    presets[name] = list;
    presetCounts[name] = list.length;
  }

  const govData = loadJson(path.join(rootDir, "rules", "governors.json"));
  if (!Array.isArray(govData.governors) || !Array.isArray(govData.modifiers)) {
    throw new Error("rules/governors.json must contain governors and modifiers arrays");
  }
  const headsData = loadJson(path.join(rootDir, "rules", "compound-heads.json"));
  const countableData = loadJson(path.join(rootDir, "rules", "countable-nouns.json"));
  const syntaxFrames = loadJson(path.join(rootDir, "rules", "syntax-frames.json"));
  const splitData = loadJson(path.join(rootDir, "rules", "split-compounds.json"));

  // Deduplicate countable nouns that already exist identically in compoundHeads.
  const headByLemma = new Map(headsData.heads.map((h) => [h[0].toLowerCase(), h]));
  const extraCountable = [];
  const sharedHeads = [];
  for (const item of countableData.nouns) {
    const head = headByLemma.get(item[0].toLowerCase());
    if (head && JSON.stringify(head) === JSON.stringify(item)) {
      sharedHeads.push(item[0]);
    } else {
      extraCountable.push(item);
    }
  }

  const isRules = loadUniqueRules(isFiles, "is");
  // No English rules are bundled by default (matching loadRules("en") === []).
  const enRules = [];

  return {
    version: pkg.version,
    counts: {
      is: isRules.length,
      en: 0,
      presets: presetCounts,
      governors: govData.governors.length,
      modifiers: govData.modifiers.length,
      compoundHeads: headsData.heads.length,
      countableNouns: countableData.nouns.length,
      splitCompounds: splitData.tier1.length + splitData.tier2.length,
    },
    is: isRules,
    en: enRules,
    presets,
    governors: govData.governors,
    modifiers: govData.modifiers,
    compoundHeads: { heads: headsData.heads, stopList: headsData.stopList },
    countableNouns: {
      timeNouns: countableData.timeNouns,
      pluraliaTantum: countableData.pluraliaTantum,
      nouns: extraCountable,
      sharedHeads,
    },
    syntaxFrames: {
      obliqueVerbs: syntaxFrames.obliqueVerbs,
      auxiliaries: syntaxFrames.auxiliaries,
      adverbs: syntaxFrames.adverbs,
      fixedAccPreps: syntaxFrames.fixedAccPreps,
      fixedDatPreps: syntaxFrames.fixedDatPreps,
      goalVerbs: syntaxFrames.goalVerbs,
      stativeVerbs: syntaxFrames.stativeVerbs,
      motionParticiples: syntaxFrames.motionParticiples,
      activityMotionVerbs: syntaxFrames.activityMotionVerbs,
      idiomAllowlist: syntaxFrames.idiomAllowlist,
      frontedTimePhrases: syntaxFrames.frontedTimePhrases,
      v2FiniteVerbs: syntaxFrames.v2FiniteVerbs,
    },
    splitCompounds: {
      tier1: splitData.tier1,
      tier2: splitData.tier2,
      boundStems: splitData.boundStems,
    },
  };
}

export function formatBundle(bundle) {
  return (
    JSON.stringify(bundle)
      .replaceAll("\u2014", "\\u2014")
      .replaceAll("\u2013", "\\u2013") + "\n"
  );
}

export function runBuild({ check = false, rootDir = ROOT } = {}) {
  const srcDir = path.join(rootDir, "src");
  const webDir = path.join(rootDir, "web");
  const libDir = path.join(webDir, "lib");
  const bundlePath = path.join(webDir, "rules-bundle.json");

  const moduleSources = new Map();
  for (const file of ALL_WEB_MODULES) {
    const srcPath = path.join(srcDir, file);
    const content = fs.readFileSync(srcPath, "utf8");
    assertBrowserSafe(content, `src/${file}`);
    const minified = minifyJs(content);
    verifyModuleSyntax(minified, `web/lib/${file}`);
    moduleSources.set(file, minified);
  }

  const bundle = buildBundle(rootDir);
  const formattedBundle = formatBundle(bundle);

  const coreBuffers = CORE_MODULES.map((f) => Buffer.from(moduleSources.get(f), "utf8"));
  coreBuffers.push(Buffer.from(formattedBundle, "utf8"));
  // Separate-file gzip total matches real static HTTP delivery; concatenated total is reported alongside it.
  const coreGzipSeparateBytes = coreBuffers.reduce((sum, buf) => sum + zlib.gzipSync(buf, { level: 9 }).length, 0);
  const coreGzipConcatBytes = zlib.gzipSync(Buffer.concat(coreBuffers), { level: 9 }).length;
  const coreGzipBytes = coreGzipSeparateBytes;

  if (check) {
    const drifted = [];
    for (const [file, expected] of moduleSources) {
      const target = path.join(libDir, file);
      if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== expected) {
        drifted.push(`web/lib/${file}`);
      }
    }
    if (!fs.existsSync(bundlePath) || fs.readFileSync(bundlePath, "utf8") !== formattedBundle) {
      drifted.push("web/rules-bundle.json");
    }
    return {
      ok: drifted.length === 0,
      drifted,
      counts: bundle.counts,
      coreGzipBytes,
      coreGzipSeparateBytes,
      coreGzipConcatBytes,
    };
  }

  fs.mkdirSync(libDir, { recursive: true });
  for (const [file, content] of moduleSources) {
    const outPath = path.join(libDir, file);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, "utf8");
  }
  fs.writeFileSync(bundlePath, formattedBundle, "utf8");
  return {
    ok: true,
    drifted: [],
    counts: bundle.counts,
    coreGzipBytes,
    coreGzipSeparateBytes,
    coreGzipConcatBytes,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== "--check");
  if (unknown.length > 0) {
    console.error(`Unknown option(s): ${unknown.join(", ")}\nUsage: node scripts/build-web.mjs [--check]`);
    process.exit(2);
  }
  const check = args.includes("--check");
  const res = runBuild({ check });
  const { is, en, governors, modifiers } = res.counts;
  const sepKb = (res.coreGzipSeparateBytes / 1024).toFixed(2);
  const catKb = (res.coreGzipConcatBytes / 1024).toFixed(2);
  if (check) {
    if (!res.ok) {
      console.error(`Web bundle is out of date: ${res.drifted.join(", ")}. Run: node scripts/build-web.mjs`);
      process.exit(1);
    }
    console.log(
      `OK web/lib (${CORE_MODULES.length} core + ${BRIDGE_MODULES.length} bridge modules) and web/rules-bundle.json (${is} IS, ${en} EN, ${governors} governors, ${modifiers} modifiers, separate ${sepKb} KB / concat ${catKb} KB gzipped)`,
    );
    process.exit(0);
  }
  console.log(
    `Built web/lib (${CORE_MODULES.length} core + ${BRIDGE_MODULES.length} bridge modules) and web/rules-bundle.json (${is} IS, ${en} EN, ${governors} governors, ${modifiers} modifiers, separate ${sepKb} KB / concat ${catKb} KB gzipped)`,
  );
}
