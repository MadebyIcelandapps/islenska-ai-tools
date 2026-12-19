#!/usr/bin/env node
// Build (or --check) the zero-backend browser bundle under web/lib/ and web/rules-bundle.json.
//
//   node scripts/build-web.mjs          # copy core modules and generate web/rules-bundle.json
//   node scripts/build-web.mjs --check  # exit 0 when up to date, 1 when drifted

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateRules } from "../src/style-core.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CORE_MODULES = [
  "text.mjs",
  "language.mjs",
  "numbers.mjs",
  "style-core.mjs",
  "declension-core.mjs",
];

const NODE_IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["']node:/;

export function assertBrowserSafe(source, fileLabel) {
  if (NODE_IMPORT_RE.test(source)) {
    throw new Error(`${fileLabel} contains a node:* import and cannot be bundled for the browser`);
  }
}

function pickRule(rule, lang) {
  const out = {
    id: rule.id,
    lang,
  };
  if (rule.group !== undefined) out.group = rule.group;
  out.why = rule.why;
  out.pattern = rule.pattern;
  if (rule.flags !== undefined) out.flags = rule.flags;
  out.scope = rule.scope ?? "all";
  out.severity = rule.severity ?? "error";
  if (rule.langNeutral === true) out.langNeutral = true;
  if (rule.allowMarker !== undefined) out.allowMarker = rule.allowMarker;
  if (rule.suggest !== undefined) out.suggest = rule.suggest;
  if (rule.replace !== undefined) out.replace = rule.replace;
  if (rule.basis !== undefined) out.basis = rule.basis;
  return out;
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadUniqueRules(files, lang) {
  const rules = [];
  const seen = new Set();
  for (const file of files) {
    const parsed = validateRules(loadJson(file));
    for (const r of parsed) {
      if (seen.has(r.id)) throw new Error(`duplicate ${lang} rule id: ${r.id}`);
      seen.add(r.id);
      rules.push(pickRule(r, lang));
    }
  }
  return rules;
}

export function buildBundle(rootDir = ROOT) {
  const pkg = loadJson(path.join(rootDir, "package.json"));
  const isDir = path.join(rootDir, "rules", "is");
  const isFiles = fs
    .readdirSync(isDir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => path.join(isDir, f));
  const enFile = path.join(rootDir, "rules", "en-house-style.json");
  const govFile = path.join(rootDir, "rules", "governors.json");

  const isRules = loadUniqueRules(isFiles, "is");
  const enRules = loadUniqueRules([enFile], "en");
  const govData = loadJson(govFile);
  if (!Array.isArray(govData.governors) || !Array.isArray(govData.modifiers)) {
    throw new Error("rules/governors.json must contain governors and modifiers arrays");
  }

  return {
    version: pkg.version,
    counts: {
      is: isRules.length,
      en: enRules.length,
      governors: govData.governors.length,
      modifiers: govData.modifiers.length,
    },
    is: isRules,
    en: enRules,
    governors: govData.governors,
    modifiers: govData.modifiers,
  };
}

export function formatBundle(bundle) {
  const encode = (value) =>
    JSON.stringify(value)
      .replaceAll("\u2014", "\\u2014")
      .replaceAll("\u2013", "\\u2013");
  const formatArray = (name, items, trailingComma = true) => {
    const comma = trailingComma ? "," : "";
    if (!items.length) return `  "${name}": []${comma}`;
    return `  "${name}": [\n${items.map((item) => `    ${encode(item)}`).join(",\n")}\n  ]${comma}`;
  };

  return [
    "{",
    `  "version": ${encode(bundle.version)},`,
    `  "counts": ${encode(bundle.counts)},`,
    formatArray("is", bundle.is, true),
    formatArray("en", bundle.en, true),
    formatArray("governors", bundle.governors, true),
    formatArray("modifiers", bundle.modifiers, false),
    "}",
    "",
  ].join("\n");
}

export function runBuild({ check = false, rootDir = ROOT } = {}) {
  const srcDir = path.join(rootDir, "src");
  const webDir = path.join(rootDir, "web");
  const libDir = path.join(webDir, "lib");
  const bundlePath = path.join(webDir, "rules-bundle.json");

  const moduleSources = new Map();
  for (const file of CORE_MODULES) {
    const srcPath = path.join(srcDir, file);
    const content = fs.readFileSync(srcPath, "utf8");
    assertBrowserSafe(content, `src/${file}`);
    moduleSources.set(file, content);
  }

  const bundle = buildBundle(rootDir);
  const formattedBundle = formatBundle(bundle);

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
    return { ok: drifted.length === 0, drifted, counts: bundle.counts };
  }

  fs.mkdirSync(libDir, { recursive: true });
  for (const [file, content] of moduleSources) {
    fs.writeFileSync(path.join(libDir, file), content, "utf8");
  }
  fs.writeFileSync(bundlePath, formattedBundle, "utf8");
  return { ok: true, drifted: [], counts: bundle.counts };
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
  if (check) {
    if (!res.ok) {
      console.error(`Web bundle is out of date: ${res.drifted.join(", ")}. Run: node scripts/build-web.mjs`);
      process.exit(1);
    }
    console.log(
      `OK web/lib (${CORE_MODULES.length} modules) and web/rules-bundle.json (${is} IS, ${en} EN, ${governors} governors, ${modifiers} modifiers)`,
    );
    process.exit(0);
  }
  console.log(
    `Built web/lib (${CORE_MODULES.length} modules) and web/rules-bundle.json (${is} IS, ${en} EN, ${governors} governors, ${modifiers} modifiers)`,
  );
}
