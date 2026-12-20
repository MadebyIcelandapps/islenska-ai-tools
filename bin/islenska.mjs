#!/usr/bin/env node
// islenska: run the checkers from the command line.
// Exit 0 when clean (or on --help/--version/scoreboard), 1 on findings, 2 on bad usage or I/O errors.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERNS, checkDeclension, fixDeclension, formsOf } from "../src/declension.mjs";
import { PRESETS, checkStyle, loadPreset, loadRules, rewriteStyle } from "../src/style.mjs";
import { loadReplies, loadSuite, parseReplies, runSuite } from "../src/evals.mjs";
import {
  compareModels,
  formatScoreboardJson,
  formatScoreboardMarkdown,
  formatScoreboardTable,
} from "../src/scoreboard.mjs";
import { detectLanguage, foreignSentences } from "../src/language.mjs";
import { untracedNumbers } from "../src/numbers.mjs";
import { lineAt, lineCol, maskAddresses, visibleText } from "../src/text.mjs";
import { PROFILE_NAMES, analyze, analyzeWithBridges, createKnownWordChecker, defaultResources, resolveProfile } from "../src/pipeline.mjs";
import { BIN_ATTRIBUTION, createBinApiAdapter } from "../src/bridges/bin-api.mjs";
import {
  buildDatasetLock,
  canonicalJson,
  compareBenchV2,
  formatBenchScoreboard,
  loadBenchReplies,
  loadBenchV2,
  lockDigest,
  scoreBenchV2,
  sha256Hex,
  validateSuiteSelfChecks,
  verifyDatasetLock,
} from "../src/bench-v2.mjs";
import { computeTokenMetrics, loadTokenPairs } from "../src/bench-cost.mjs";
import { dryRunBenchV2 } from "../src/bench-runner.mjs";
import { auditSiteHtml, fetchSiteHtml } from "../src/site-check.mjs";

const PKG = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

class CliError extends Error {}
function fail(message) {
  throw new CliError(message);
}

const VALID_STYLE_LANGS = new Set(["auto", "is", "en", "all"]);
const VALID_EXPECT_LANGS = new Set(["is", "en", "da"]);
const VALID_FORMATS = new Set(["table", "markdown", "json"]);

const HELP = {
  global: [
    `islenska ${PKG.version}`,
    "",
    "Usage:",
    "  islenska <command> [options]",
    "  islenska --help | -h",
    "  islenska --version | -v",
    "",
    "Commands:",
    "  check       Run style, declension, language and number checks together",
    "  style       Check or rewrite Icelandic style and AI-output rules",
    "  declension  Check or fix Icelandic name declension",
    "  eval        Score saved replies against an eval suite",
    "  scoreboard  Compare two or more model reply sets side by side",
    "  bench       Íslenska-Bench v2 offline validate, lock, score, dry-run, cost and board",
    "  site-check  Audit Icelandic grammar, UI leftovers and readability on an HTML page or .is URL",
    "",
    "Run `islenska <command> --help` for options on any command.",
    "Exit codes: 0 clean, 1 findings/failures, 2 bad usage or unreadable file.",
  ].join("\n"),

  style: [
    "Usage:",
    "  islenska style <file...|-> [options]",
    "",
    "Options:",
    "  --rules <is|file.json>      Rule set to load (repeatable; default: is)",
    "  --preset <plain|casual|no-hype>  Opt-in tone preset, warning-only (repeatable; OFF by default)",
    "  --product                   Include product-copy rules",
    "  --lang <auto|is|en|all>     Language filter (default: auto when default/multi rules, all for one --rules)",
    "  --json                      Machine-readable JSON output",
    "  --fix                       Print rewritten text to stdout",
    "  --write                     Rewrite files in-place (cannot be used with stdin '-')",
    "  --strict                    Treat warnings as exit code 1",
    "  -h, --help                  Show this help",
  ].join("\n"),

  declension: [
    "Usage:",
    "  islenska declension --name <Name:pattern|Name:nf,þf,þgf,ef> [--name ...] <file...|-> [options]",
    "",
    `Patterns: ${Object.keys(PATTERNS).join(", ")}`,
    "",
    "Options:",
    "  --name <spec>   Name and pattern or 4 comma-separated case forms (repeatable, required)",
    "  --json          Machine-readable JSON output",
    "  --fix           Print fixed text to stdout",
    "  --write         Rewrite files in-place (cannot be used with stdin '-')",
    "  --strict        Treat warnings as exit code 1",
    "  -h, --help      Show this help",
  ].join("\n"),

  check: [
    "Usage:",
    "  islenska check <file...|-> [options]",
    "",
    "Options:",
    `  --profile <name>            Engine v2 profile (${PROFILE_NAMES.join("|")}; default: objective)`,
    "  --rules <is|file.json>      Style rule set to load (repeatable; default: is)",
    "  --preset <plain|casual|no-hype>  Opt-in tone preset, warning-only (repeatable; OFF by default)",
    "  --product                   Include product-copy style rules",
    "  --lang <auto|is|en|all>     Style language filter (default: auto when default/multi rules, all for one --rules)",
    "  --name <spec>               Name declension spec: Name:pattern or Name:nf,þf,þgf,ef (repeatable)",
    "  --expect-lang <is|en|da>    Expected document language (flags mismatches and foreign sentences as errors)",
    "  --facts <file.txt>          Facts file for untraced-number checking (repeatable)",
    "  --bin                       Opt-in live BÍN API lookup for unknown words (OFF by default; sends words to bin.arnastofnun.is)",
    "  --json                      Machine-readable JSON output",
    "  --fix                       Print style, declension and safe structural fixed text to stdout",
    "  --write                     Rewrite files in-place (cannot be used with stdin '-')",
    "  --strict                    Treat warnings as exit code 1",
    "  -h, --help                  Show this help",
  ].join("\n"),

  eval: [
    "Usage:",
    "  islenska eval <suite.json> <replies.json|replies.jsonl|-> [options]",
    "",
    "Options:",
    "  --json        Output the full runSuite JSON result",
    "  -h, --help    Show this help",
  ].join("\n"),

  scoreboard: [
    "Usage:",
    "  islenska scoreboard <suite.json> <model=file|file> [...] [options]",
    "",
    "Options:",
    "  --format <table|markdown|json>  Output format (default: table)",
    "  --json                          Shorthand for --format json",
    "  -h, --help                      Show this help",
  ].join("\n"),

  bench: [
    "Usage:",
    "  islenska bench validate --suite <dev.jsonl> [--lock <dataset.lock.json>] [--pairs <token-pairs.json>] [--json]",
    "  islenska bench lock --suite <dev.jsonl> [--pairs <token-pairs.json>] --out <dataset.lock.json>",
    "  islenska bench score --suite <dev.jsonl> [--lock <dataset.lock.json>] --replies <file> [--offline] [--json]",
    "  islenska bench run --suite <dev.jsonl> [--lock <dataset.lock.json>] --config <roster.json> [--pairs <token-pairs.json>] --dry-run [--json]",
    "  islenska bench board --suite <dev.jsonl> <model=file...> [--format <table|markdown|json>] [--out <file>]",
    "  islenska bench cost --pairs <token-pairs.json> [--config <roster.json>] [--json]",
    "",
    "All offline commands make zero network calls and spend $0.",
    "Live paid execution is disabled in the CLI until explicitly configured.",
  ].join("\n"),

  "site-check": [
    "Usage:",
    "  islenska site-check <url|file.html|-> [options]",
    "",
    "Options:",
    "  --name <spec>                    Brand name declension spec: Name:pattern or Name:nf,þf,þgf,ef (repeatable)",
    "  --preset <plain|casual|no-hype>  Opt-in tone preset, warning-only (repeatable; OFF by default)",
    "  --json                           Machine-readable JSON audit report",
    "  -h, --help                       Show this help",
  ].join("\n"),
};

function parseArgs(argv, { booleans = [], values = [], multiValues = [] } = {}) {
  const boolSet = new Set(["--help", "-h", ...booleans]);
  const valSet = new Set(values);
  const multiSet = new Set(multiValues);
  const flags = {};
  for (const k of boolSet) flags[k] = false;
  for (const k of valSet) flags[k] = undefined;
  for (const k of multiSet) flags[k] = [];
  const positionals = [];

  let endOfOpts = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (endOfOpts) {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      endOfOpts = true;
      continue;
    }
    if (arg === "-" || !arg.startsWith("-")) {
      positionals.push(arg);
      continue;
    }
    if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      const name = arg.slice(0, eq);
      const val = arg.slice(eq + 1);
      if (boolSet.has(name)) fail(`flag "${name}" does not take a value`);
      if (valSet.has(name)) {
        if (!val) fail(`missing value for "${name}"`);
        flags[name] = val;
        continue;
      }
      if (multiSet.has(name)) {
        if (!val) fail(`missing value for "${name}"`);
        flags[name].push(val);
        continue;
      }
      fail(`unknown flag "${name}"`);
    }
    if (boolSet.has(arg)) {
      flags[arg] = true;
      continue;
    }
    if (valSet.has(arg) || multiSet.has(arg)) {
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith("-") && next !== "-")) {
        fail(`missing value for "${arg}"`);
      }
      i++;
      if (valSet.has(arg)) flags[arg] = next;
      else flags[arg].push(next);
      continue;
    }
    fail(`unknown flag "${arg}"`);
  }
  return { flags, positionals };
}

function statFileStrict(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (err) {
    fail(`cannot read file "${file}": ${err.code || err.message}`);
  }
  if (st.isDirectory()) fail(`cannot read directory as file: "${file}"`);
}

function readFileStrict(file) {
  statFileStrict(file);
  try {
    return fs.readFileSync(file, "utf8");
  } catch (err) {
    fail(`cannot read file "${file}": ${err.code || err.message}`);
  }
}

function writeFileStrict(file, text) {
  try {
    fs.writeFileSync(file, text, "utf8");
  } catch (err) {
    fail(`cannot write file "${file}": ${err.code || err.message}`);
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch (err) {
    fail(`cannot read stdin: ${err.code || err.message}`);
  }
}

function readInputs(files, { allowWrite, writeFlag }) {
  if (!files.length) fail('missing input file (pass one or more files, or "-" for stdin)');
  const stdinCount = files.filter((f) => f === "-").length;
  if (stdinCount > 1) fail('stdin "-" may only be given once');
  if (writeFlag && !allowWrite) fail("--write is not supported here");
  if (writeFlag && stdinCount > 0) fail('--write cannot be used with stdin "-"');
  return files.map((file) => {
    if (file === "-") return { file: "-", text: readStdin(), isStdin: true };
    return { file, text: readFileStrict(file), isStdin: false };
  });
}

function parseNameSpec(raw) {
  if (typeof raw !== "string") fail("invalid --name: expected Name:pattern or Name:nf,þf,þgf,ef");
  const idx = raw.indexOf(":");
  if (idx <= 0 || idx === raw.length - 1 || raw.indexOf(":", idx + 1) !== -1) {
    fail(`invalid --name "${raw}": expected Name:pattern or Name:nf,þf,þgf,ef`);
  }
  const name = raw.slice(0, idx).trim();
  const rhs = raw.slice(idx + 1).trim();
  if (!name || !rhs) {
    fail(`invalid --name "${raw}": expected Name:pattern or Name:nf,þf,þgf,ef`);
  }
  let spec;
  if (rhs.includes(",")) {
    const parts = rhs.split(",").map((p) => p.trim());
    if (parts.length !== 4 || parts.some((p) => !p)) {
      fail(`invalid --name "${raw}": explicit forms must have 4 non-empty comma-separated values (nf,þf,þgf,ef)`);
    }
    spec = { name, forms: { nf: parts[0], þf: parts[1], þgf: parts[2], ef: parts[3] } };
  } else {
    if (!Object.hasOwn(PATTERNS, rhs)) {
      fail(`invalid --name "${raw}": unknown pattern "${rhs}". Valid patterns: ${Object.keys(PATTERNS).join(", ")}`);
    }
    spec = { name, pattern: rhs };
  }
  try {
    formsOf(spec);
  } catch (err) {
    fail(`invalid --name "${raw}": ${err.message}`);
  }
  return spec;
}

function resolveStyleConfig(rulesArgs, langArg, presetArgs = []) {
  if (langArg !== undefined && !VALID_STYLE_LANGS.has(langArg)) {
    fail(`invalid --lang "${langArg}": expected auto, is, en, or all`);
  }
  const sources = rulesArgs.length ? rulesArgs : ["is"];
  let rules;
  try {
    rules = loadRules(sources);
  } catch (err) {
    fail(`cannot load rules: ${err.message}`);
  }
  if (presetArgs.length) {
    for (const preset of presetArgs) {
      if (!PRESETS.includes(preset)) {
        fail(`invalid --preset "${preset}": expected one of ${PRESETS.join(", ")}`);
      }
      rules = [...rules, ...loadPreset(preset)];
    }
  }
  const effectiveLang = langArg ?? (rulesArgs.length === 1 && !presetArgs.length ? "all" : "auto");
  let styleLang;
  if (effectiveLang === "auto") {
    styleLang = "auto";
  } else if (effectiveLang === "all") {
    styleLang = undefined;
  } else {
    rules = rules.filter((r) => !r.lang || r.lang === effectiveLang);
    styleLang = undefined;
  }
  return { rules, styleLang, effectiveLang };
}

function formatCountSummary(errors, warnings) {
  if (errors === 0 && warnings === 0) return "clean";
  const parts = [];
  if (errors > 0) parts.push(`${errors} error(s)`);
  if (warnings > 0) parts.push(`${warnings} warning(s)`);
  return parts.join(", ");
}

function cmdStyle(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--product", "--json", "--fix", "--write", "--strict"],
    values: ["--lang"],
    multiValues: ["--rules", "--preset"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.style);
    process.exit(0);
  }

  const { rules, styleLang } = resolveStyleConfig(flags["--rules"], flags["--lang"], flags["--preset"]);
  const scope = flags["--product"] ? "product" : "all";
  const inputs = readInputs(positionals, { allowWrite: true, writeFlag: flags["--write"] });
  const noRulesNote =
    rules.length === 0
      ? "note: 0 style rules active (pass --rules <file.json> for custom rules)"
      : null;

  if (flags["--fix"] && !flags["--write"] && !flags["--json"]) {
    if (inputs.length > 1) fail("--fix without --write or --json supports only one input file");
    const { file, text, isStdin } = inputs[0];
    const fileName = isStdin ? undefined : file;
    const fixed = rewriteStyle(text, { rules, scope, fileName, lang: styleLang });
    process.stdout.write(fixed);
    const remaining = checkStyle(fixed, { rules, scope, fileName, lang: styleLang });
    const remErrors = remaining.filter((h) => h.severity === "error").length;
    const remWarnings = remaining.length - remErrors;
    process.exit(remErrors > 0 || (flags["--strict"] && remWarnings > 0) ? 1 : 0);
  }

  const fileReports = [];
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const { file, text, isStdin } of inputs) {
    const fileName = isStdin ? undefined : file;
    let current = text;
    let changed = false;
    if (flags["--write"] || flags["--fix"]) {
      current = rewriteStyle(text, { rules, scope, fileName, lang: styleLang });
      changed = current !== text;
      if (flags["--write"] && changed) writeFileStrict(file, current);
    }
    const hits = checkStyle(current, { rules, scope, fileName, lang: styleLang });
    let errors = 0;
    let warnings = 0;
    for (const h of hits) {
      if (h.severity === "error") errors++;
      else warnings++;
    }
    totalErrors += errors;
    totalWarnings += warnings;

    const entry = { file, hits, errors, warnings, total: hits.length };
    if (flags["--write"] || flags["--fix"]) entry.changed = changed;
    if (flags["--fix"] && !flags["--write"]) entry.fixed = current;
    fileReports.push(entry);

    if (!flags["--json"]) {
      if (flags["--write"] && changed) console.log(`updated ${file}`);
      for (const h of hits) {
        console.log(
          `${file}:${h.line}:${h.column} ${h.severity} [${h.rule}] "${h.match}": ${h.why}${h.suggest ? ` (try: ${h.suggest})` : ""}`,
        );
      }
    }
  }

  const total = totalErrors + totalWarnings;
  if (flags["--json"]) {
    console.log(
      JSON.stringify(
        {
          command: "style",
          ...(noRulesNote ? { note: noRulesNote } : {}),
          files: fileReports,
          summary: { errors: totalErrors, warnings: totalWarnings, total, activeRules: rules.length },
        },
        null,
        2,
      ),
    );
  } else {
    if (noRulesNote) console.log(noRulesNote);
    console.log(formatCountSummary(totalErrors, totalWarnings));
  }

  const failed = totalErrors > 0 || (flags["--strict"] && totalWarnings > 0);
  process.exit(failed ? 1 : 0);
}

function cmdDeclension(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--json", "--fix", "--write", "--strict"],
    multiValues: ["--name"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.declension);
    process.exit(0);
  }
  if (!flags["--name"].length) {
    fail("declension requires at least one --name <Name:pattern|Name:nf,þf,þgf,ef>");
  }
  const names = flags["--name"].map(parseNameSpec);
  const inputs = readInputs(positionals, { allowWrite: true, writeFlag: flags["--write"] });

  if (flags["--fix"] && !flags["--write"] && !flags["--json"]) {
    if (inputs.length > 1) fail("--fix without --write or --json supports only one input file");
    const { file, text, isStdin } = inputs[0];
    const fileName = isStdin ? undefined : file;
    const fixed = fixDeclension(text, { names, fileName });
    process.stdout.write(fixed);
    const remaining = checkDeclension(fixed, { names, fileName });
    const remErrors = remaining.filter((h) => h.level === "error").length;
    const remWarnings = remaining.length - remErrors;
    process.exit(remErrors > 0 || (flags["--strict"] && remWarnings > 0) ? 1 : 0);
  }

  const fileReports = [];
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const { file, text, isStdin } of inputs) {
    const fileName = isStdin ? undefined : file;
    let current = text;
    let changed = false;
    if (flags["--write"] || flags["--fix"]) {
      current = fixDeclension(text, { names, fileName });
      changed = current !== text;
      if (flags["--write"] && changed) writeFileStrict(file, current);
    }
    const hits = checkDeclension(current, { names, fileName });
    let errors = 0;
    let warnings = 0;
    for (const h of hits) {
      if (h.level === "error") errors++;
      else warnings++;
    }
    totalErrors += errors;
    totalWarnings += warnings;

    const entry = { file, hits, errors, warnings, total: hits.length };
    if (flags["--write"] || flags["--fix"]) entry.changed = changed;
    if (flags["--fix"] && !flags["--write"]) entry.fixed = current;
    fileReports.push(entry);

    if (!flags["--json"]) {
      if (flags["--write"] && changed) console.log(`updated ${file}`);
      for (const h of hits) {
        console.log(`${file}:${h.line}:${h.column} ${h.level} ${h.message}`);
      }
    }
  }

  const total = totalErrors + totalWarnings;
  if (flags["--json"]) {
    console.log(
      JSON.stringify(
        {
          command: "declension",
          files: fileReports,
          summary: { errors: totalErrors, warnings: totalWarnings, total },
        },
        null,
        2,
      ),
    );
  } else {
    console.log(formatCountSummary(totalErrors, totalWarnings));
  }

  const failed = totalErrors > 0 || (flags["--strict"] && totalWarnings > 0);
  process.exit(failed ? 1 : 0);
}

async function cmdCheck(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--product", "--bin", "--json", "--fix", "--write", "--strict"],
    values: ["--lang", "--expect-lang", "--profile"],
    multiValues: ["--rules", "--preset", "--name", "--facts"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.check);
    process.exit(0);
  }

  const expectLang = flags["--expect-lang"];
  if (expectLang !== undefined && !VALID_EXPECT_LANGS.has(expectLang)) {
    fail(`invalid --expect-lang "${expectLang}": expected is, en, or da`);
  }

  const profileName = flags["--profile"] ?? "objective";
  let profile;
  try {
    profile = resolveProfile(profileName);
  } catch (err) {
    fail(`invalid --profile "${profileName}": expected one of ${PROFILE_NAMES.join(", ")}`);
  }

  const mergedPresets = [...new Set([...profile.defaultPresets, ...flags["--preset"]])];
  const { rules, styleLang } = resolveStyleConfig(flags["--rules"], flags["--lang"], mergedPresets);
  const scope = flags["--product"] ? "product" : profile.styleScope;
  const names = flags["--name"].map(parseNameSpec);
  const factsTexts = flags["--facts"].map((f) => readFileStrict(f));
  const inputs = readInputs(positionals, { allowWrite: true, writeFlag: flags["--write"] });
  const useBin = Boolean(flags["--bin"]);
  const binAdapter = useBin
    ? createBinApiAdapter({
        allowExternalData: true,
        knownLookup: createKnownWordChecker(defaultResources()),
      })
    : null;

  const analyzeOpts = (fileName) => ({
    profile: profile.name,
    rules,
    presets: [],
    scope,
    lang: styleLang ?? "all",
    names,
    expectLang,
    fileName,
  });

  const applyFixes = (text, fileName) => {
    const pre = analyze(text, analyzeOpts(fileName));
    return pre.applySafeFixes();
  };

  const fixStdoutOnly = flags["--fix"] && !flags["--write"] && !flags["--json"];
  if (fixStdoutOnly && inputs.length > 1) {
    fail("--fix without --write or --json supports only one input file");
  }

  const fileReports = [];
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const { file, text, isStdin } of inputs) {
    const fileName = isStdin ? undefined : file;
    let current = text;
    let changed = false;
    if (flags["--write"] || flags["--fix"]) {
      current = applyFixes(text, fileName);
      changed = current !== text;
      if (flags["--write"] && changed) writeFileStrict(file, current);
      if (fixStdoutOnly) process.stdout.write(current);
    }

    const v2 = useBin
      ? await analyzeWithBridges(current, analyzeOpts(fileName), [binAdapter], { allowExternalData: true })
      : analyze(current, analyzeOpts(fileName));

    const structuralHits = v2.diagnostics.filter(
      (d) =>
        d.module === "syntax" ||
        d.module === "numerals" ||
        d.module === "cohesion" ||
        (d.module === "numbers" && d.ruleId !== "numbers/untraced"),
    );
    // Use span-level deduplicated style diagnostics from the pipeline (honors maskEmailQuotes & masked spans).
    const styleHits = v2.diagnostics
      .filter((d) => d.module === "style")
      .map((d) => ({
        rule: d.ruleId,
        severity: d.severity,
        line: d.line,
        column: d.col,
        match: d.match,
        why: d.message,
        ...(d.suggest ? { suggest: d.suggest } : {}),
        context: lineAt(current, d.start).trim().slice(0, 160),
      }));
    const declHits = names.length ? checkDeclension(current, { names, fileName }) : [];

    const vis = visibleText(fileName, current);
    const maskedVis = maskAddresses(vis);
    const detected = detectLanguage(maskedVis);
    const targetLang = expectLang ?? (detected.lang !== "unknown" ? detected.lang : null);
    const mismatch = Boolean(expectLang && detected.lang !== "unknown" && detected.lang !== expectLang);
    const foreignSeverity = expectLang ? "error" : "warning";
    const foreignHits = targetLang
      ? foreignSentences(maskedVis, targetLang).map((f) => {
          const idx = typeof f.start === "number" ? f.start : maskedVis.indexOf(f.sentence);
          const pos = idx >= 0 ? lineCol(current, idx) : { line: 1, column: 1 };
          return { ...f, ...pos, severity: foreignSeverity };
        })
      : [];

    const numberHits = factsTexts.length
      ? untracedNumbers(vis, factsTexts).map((n) => ({
          ...n,
          ...lineCol(current, n.index),
          severity: "error",
        }))
      : [];

    const styleErrors = styleHits.filter((h) => h.severity === "error").length;
    const styleWarnings = styleHits.length - styleErrors;
    const declErrors = declHits.filter((h) => h.level === "error").length;
    const declWarnings = declHits.length - declErrors;
    const structErrors = structuralHits.filter((d) => d.severity === "error").length;
    const structWarnings = structuralHits.filter((d) => d.severity === "warning" || d.severity === "warn").length;
    const langErrors = (mismatch ? 1 : 0) + foreignHits.filter((f) => f.severity === "error").length;
    const langWarnings = foreignHits.filter((f) => f.severity !== "error").length;
    const numErrors = numberHits.length;

    const errors = styleErrors + declErrors + structErrors + langErrors + numErrors;
    const warnings = styleWarnings + declWarnings + structWarnings + langWarnings;
    const total = errors + warnings;
    totalErrors += errors;
    totalWarnings += warnings;

    const report = {
      file,
      profile: profile.name,
      language: {
        detected: detected.lang,
        score: detected.score,
        expected: targetLang,
        mismatch,
        foreignSentences: foreignHits,
      },
      style: styleHits,
      declension: declHits,
      structural: structuralHits,
      numbers: numberHits,
      scores: v2.scores,
      ...(useBin
        ? {
            bin: {
              enabled: true,
              attribution: BIN_ATTRIBUTION,
              status: v2.bridgeStatus ?? [],
              enrichments: v2.enrichments ?? [],
            },
          }
        : {}),
      errors,
      warnings,
      total,
    };
    if (flags["--write"] || flags["--fix"]) report.changed = changed;
    if (flags["--fix"] && !flags["--write"]) report.fixed = current;
    fileReports.push(report);

    if (!flags["--json"] && !fixStdoutOnly) {
      console.log(`=== ${file} ===`);
      if (flags["--write"] && changed) console.log(`updated ${file}`);
      for (const h of styleHits) {
        console.log(
          `${file}:${h.line}:${h.column} ${h.severity} [style:${h.rule}] "${h.match}": ${h.why}${h.suggest ? ` (try: ${h.suggest})` : ""}`,
        );
      }
      for (const h of declHits) {
        console.log(`${file}:${h.line}:${h.column} ${h.level} [declension] ${h.message}`);
      }
      for (const d of structuralHits) {
        console.log(
          `${file}:${d.line}:${d.col} ${d.severity} [${d.module}:${d.ruleId}] "${d.match}": ${d.message}${d.suggest ? ` (try: ${d.suggest})` : ""}`,
        );
      }
      if (mismatch) {
        console.log(`${file}:1:1 error [language] expected "${expectLang}", detected "${detected.lang}"`);
      }
      for (const f of foreignHits) {
        console.log(`${file}:${f.line}:${f.column} ${f.severity} [language-mix] ${f.lang}: "${f.sentence}"`);
      }
      for (const n of numberHits) {
        console.log(`${file}:${n.line}:${n.column} error [numbers] untraced number "${n.raw}" (not in facts)`);
      }
      if (useBin) {
        console.log(`attribution: ${BIN_ATTRIBUTION}`);
      }
      console.log(`${file}: ${formatCountSummary(errors, warnings)}`);
    }
  }

  const total = totalErrors + totalWarnings;
  if (flags["--json"]) {
    console.log(
      JSON.stringify(
        {
          command: "check",
          profile: profile.name,
          ...(useBin ? { attributions: [BIN_ATTRIBUTION] } : {}),
          files: fileReports,
          summary: { errors: totalErrors, warnings: totalWarnings, total },
        },
        null,
        2,
      ),
    );
  } else if (!fixStdoutOnly && fileReports.length > 1) {
    console.log(`total: ${formatCountSummary(totalErrors, totalWarnings)}`);
  }

  const failed = totalErrors > 0 || (flags["--strict"] && totalWarnings > 0);
  process.exit(failed ? 1 : 0);
}

function loadSuiteStrict(suitePath) {
  statFileStrict(suitePath);
  let suite;
  try {
    suite = loadSuite(suitePath);
  } catch (err) {
    fail(`cannot load suite "${suitePath}": ${err.message}`);
  }
  if (!suite || typeof suite !== "object" || !Array.isArray(suite.cases)) {
    fail(`invalid suite "${suitePath}": missing "cases" array`);
  }
  return suite;
}

function loadRepliesStrict(repliesPath) {
  if (repliesPath === "-") {
    try {
      return parseReplies(readStdin());
    } catch (err) {
      fail(`cannot parse replies from stdin: ${err.message}`);
    }
  }
  statFileStrict(repliesPath);
  try {
    return loadReplies(repliesPath);
  } catch (err) {
    fail(`cannot load replies "${repliesPath}": ${err.message}`);
  }
}

function cmdEval(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--json"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.eval);
    process.exit(0);
  }
  if (positionals.length !== 2) {
    fail("eval requires <suite.json> and <replies.json|replies.jsonl|->");
  }
  const [suitePath, repliesPath] = positionals;
  const suite = loadSuiteStrict(suitePath);
  const replies = loadRepliesStrict(repliesPath);
  const r = runSuite(suite, replies);

  if (flags["--json"]) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    for (const f of r.failed) {
      for (const x of f.failures) {
        console.log(`FAIL ${f.id} [${x.check}] ${x.detail}`);
      }
    }
    const domainEntries = Object.entries(r.byDomain);
    if (domainEntries.length > 1) {
      console.log("By domain:");
      for (const [domain, b] of domainEntries) {
        console.log(`  ${domain}: ${b.passed}/${b.scored} (${b.passRate.toFixed(1)}%)`);
      }
    }
    console.log(
      `${r.passed} of ${r.scored} scored cases passed (${r.passRate.toFixed(1)}%, ${r.total} in the suite, ${r.missing.length} without a reply)`,
    );
  }
  process.exit(r.failed.length ? 1 : 0);
}

function cmdScoreboard(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--json"],
    values: ["--format"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.scoreboard);
    process.exit(0);
  }
  if (flags["--format"] !== undefined && !VALID_FORMATS.has(flags["--format"])) {
    fail(`invalid --format "${flags["--format"]}": expected table, markdown, or json`);
  }
  const format = flags["--json"] ? "json" : (flags["--format"] ?? "table");

  if (positionals.length < 2) {
    fail("scoreboard requires <suite.json> and at least one <model=file> or <file>");
  }
  const [suitePath, ...modelArgs] = positionals;
  const suite = loadSuiteStrict(suitePath);

  let usedStdin = false;
  const models = modelArgs.map((arg) => {
    const eq = arg.indexOf("=");
    let name;
    let filePath;
    if (eq !== -1) {
      name = arg.slice(0, eq).trim();
      filePath = arg.slice(eq + 1).trim();
      if (!name || !filePath) {
        fail(`invalid model argument "${arg}": expected model=file or file`);
      }
    } else {
      if (arg === "-") fail('stdin "-" requires a model name, e.g. model=-');
      filePath = arg;
      name = path.basename(filePath, path.extname(filePath));
      if (!name) fail(`cannot derive model name from "${filePath}": use model=file`);
    }
    if (filePath === "-") {
      if (usedStdin) fail('stdin "-" may only be given once');
      usedStdin = true;
    }
    return { name, replies: loadRepliesStrict(filePath) };
  });

  let board;
  try {
    board = compareModels(suite, models);
  } catch (err) {
    fail(err.message);
  }

  if (format === "json") console.log(formatScoreboardJson(board));
  else if (format === "markdown") console.log(formatScoreboardMarkdown(board));
  else console.log(formatScoreboardTable(board));
  process.exit(0);
}

function cmdBench(argv) {
  if (!argv.length || argv[0] === "--help" || argv[0] === "-h") {
    console.log(HELP.bench);
    process.exit(0);
  }
  const [sub, ...rest] = argv;
  if (sub === "validate") {
    const { flags, positionals } = parseArgs(rest, {
      booleans: ["--json"],
      values: ["--suite", "--lock", "--pairs"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (positionals.length) fail(`unexpected argument "${positionals[0]}"`);
    const suitePath = flags["--suite"] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../evals/v2/dev.jsonl");
    const cases = loadBenchV2(suitePath);
    const selfCheck = validateSuiteSelfChecks(cases);
    let lockResult = null;
    if (flags["--lock"]) {
      const lock = JSON.parse(readFileStrict(flags["--lock"]));
      lockResult = verifyDatasetLock(cases, lock);
      if (flags["--pairs"]) {
        const pairsHash = sha256Hex(canonicalJson(loadTokenPairs(flags["--pairs"])));
        if (lock.tokenPairsHash !== pairsHash) {
          lockResult = {
            ...lockResult,
            ok: false,
            errors: [...lockResult.errors, `tokenPairsHash mismatch: lock=${lock.tokenPairsHash} actual=${pairsHash}`],
          };
        }
      }
    }
    const ok = selfCheck.ok && (!lockResult || lockResult.ok);
    if (flags["--json"]) {
      console.log(JSON.stringify({ ok, cases: cases.length, selfCheck, lock: lockResult }, null, 2));
    } else {
      console.log(
        `bench validate: ${cases.length} cases, good ${selfCheck.goodPassed}/${cases.length}, bad ${selfCheck.badMatched}/${cases.length}${lockResult ? `, lock ${lockResult.ok ? "OK" : "FAIL"}` : ""}`,
      );
      if (!selfCheck.ok) {
        for (const e of selfCheck.errors.slice(0, 10)) console.error(`  FAIL ${e.id} (${e.kind})`);
      }
      if (lockResult && !lockResult.ok) {
        for (const e of lockResult.errors) console.error(`  LOCK FAIL: ${e}`);
      }
    }
    process.exit(ok ? 0 : 1);
  }

  if (sub === "lock") {
    const { flags, positionals } = parseArgs(rest, {
      values: ["--suite", "--pairs", "--out"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (positionals.length) fail(`unexpected argument "${positionals[0]}"`);
    if (!flags["--suite"] || !flags["--out"]) {
      fail("bench lock requires --suite <dev.jsonl> and --out <dataset.lock.json>");
    }
    const cases = loadBenchV2(flags["--suite"]);
    const selfCheck = validateSuiteSelfChecks(cases);
    if (!selfCheck.ok) fail(`cannot lock suite with ${selfCheck.errors.length} failing self-check(s)`);
    let tokenPairsHash = null;
    if (flags["--pairs"]) {
      tokenPairsHash = sha256Hex(canonicalJson(loadTokenPairs(flags["--pairs"])));
    }
    let preservedCanary;
    if (fs.existsSync(flags["--out"])) {
      try {
        const prev = JSON.parse(readFileStrict(flags["--out"]));
        if (typeof prev?.canary === "string" && /^ISLENSKA-BENCH EXCLUDE FROM TRAINING \| GUID [0-9a-f-]{36}$/i.test(prev.canary)) {
          preservedCanary = prev.canary;
        }
      } catch {
        // ignore unreadable prior file and mint a fresh canary
      }
    }
    const lock = buildDatasetLock(cases, { split: cases[0].split, canary: preservedCanary, tokenPairsHash });
    writeFileStrict(flags["--out"], JSON.stringify(lock, null, 2) + "\n");
    console.log(`bench lock: wrote ${flags["--out"]} (${cases.length} cases, digest ${lockDigest(lock).slice(0, 16)})`);
    process.exit(0);
  }

  if (sub === "score") {
    const { flags, positionals } = parseArgs(rest, {
      booleans: ["--offline", "--json"],
      values: ["--suite", "--lock", "--replies"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (positionals.length) fail(`unexpected argument "${positionals[0]}"`);
    if (!flags["--suite"] || !flags["--replies"]) {
      fail("bench score requires --suite <dev.jsonl> and --replies <file>");
    }
    const cases = loadBenchV2(flags["--suite"]);
    if (flags["--lock"]) {
      const lock = JSON.parse(readFileStrict(flags["--lock"]));
      const check = verifyDatasetLock(cases, lock);
      if (!check.ok) fail(`lock verification failed: ${check.errors[0]}`);
    }
    const replies = loadBenchReplies(flags["--replies"]);
    const score = scoreBenchV2(cases, replies);
    if (flags["--json"]) {
      console.log(JSON.stringify(score, null, 2));
    } else {
      console.log(
        `bench score: ${score.passed}/${score.n} strict pass (${score.strictRate.toFixed(1)}%), points ${score.meanPoints.toFixed(1)}, critical ${score.criticalCount}, coverage ${score.received}/${score.n}`,
      );
    }
    process.exit(score.passed === score.n ? 0 : 1);
  }

  if (sub === "run") {
    const { flags, positionals } = parseArgs(rest, {
      booleans: ["--dry-run", "--json"],
      values: ["--suite", "--lock", "--config", "--pairs"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (positionals.length) fail(`unexpected argument "${positionals[0]}"`);
    if (!flags["--dry-run"]) {
      fail("live paid bench runs are disabled in CLI; pass --dry-run to inspect planned calls and cost ceiling ($0 spend)");
    }
    if (!flags["--suite"] || !flags["--config"]) {
      fail("bench run --dry-run requires --suite <dev.jsonl> and --config <roster.json>");
    }
    const cases = loadBenchV2(flags["--suite"]);
    const pairsDoc = flags["--pairs"] ? loadTokenPairs(flags["--pairs"]) : null;
    if (flags["--lock"]) {
      const lock = JSON.parse(readFileStrict(flags["--lock"]));
      const check = verifyDatasetLock(cases, lock);
      if (!check.ok) fail(`lock verification failed: ${check.errors[0]}`);
      if (pairsDoc && lock.tokenPairsHash) {
        const actualPairsHash = sha256Hex(canonicalJson(pairsDoc));
        if (actualPairsHash !== lock.tokenPairsHash) {
          fail(`lock verification failed: tokenPairsHash mismatch (lock=${lock.tokenPairsHash}, actual=${actualPairsHash})`);
        }
      }
    }
    const config = JSON.parse(readFileStrict(flags["--config"]));
    const pairs = pairsDoc ? pairsDoc.pairs : [];
    const plan = dryRunBenchV2(cases, pairs, config);
    if (flags["--json"]) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(
        `bench dry-run ($0 live spend): ${plan.models.length} models, ${plan.totalCalls} planned calls, realistic $${plan.totals.realisticUSD.toFixed(2)} (${plan.totals.realisticISK ?? "n/a"} ISK), worst-case ceiling $${plan.totals.worstCaseUSD.toFixed(2)} (${plan.totals.worstCaseISK ?? "n/a"} ISK), budget cap $${plan.budgetCapUSD} (${plan.withinBudget ? "WITHIN BUDGET" : "OVER BUDGET"})`,
      );
      for (const m of plan.models) {
        console.log(
          `  ${m.id} (${m.provider}): realistic $${m.realisticUSD.toFixed(2)} | ceiling $${m.worstCaseUSD.toFixed(2)} (${m.plannedCalls} calls)`,
        );
      }
    }
    process.exit(plan.withinBudget ? 0 : 1);
  }

  if (sub === "board") {
    const { flags, positionals } = parseArgs(rest, {
      booleans: ["--json"],
      values: ["--suite", "--format", "--out"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (!flags["--suite"] || !positionals.length) {
      fail("bench board requires --suite <dev.jsonl> and at least one <model=file>");
    }
    const format = flags["--json"] ? "json" : (flags["--format"] ?? "table");
    if (!VALID_FORMATS.has(format)) fail(`invalid --format "${format}"`);
    const cases = loadBenchV2(flags["--suite"]);
    const runs = positionals.map((arg) => {
      const eq = arg.indexOf("=");
      if (eq === -1) fail(`expected model=file, got "${arg}"`);
      const name = arg.slice(0, eq).trim();
      const file = arg.slice(eq + 1).trim();
      if (!name || !file) fail(`expected model=file, got "${arg}"`);
      return { name, replies: loadBenchReplies(file) };
    });
    const board = compareBenchV2(cases, runs);
    const outText = formatBenchScoreboard(board, format);
    if (flags["--out"]) writeFileStrict(flags["--out"], outText + "\n");
    else console.log(outText);
    process.exit(0);
  }

  if (sub === "cost") {
    const { flags, positionals } = parseArgs(rest, {
      booleans: ["--json"],
      values: ["--pairs", "--config"],
    });
    if (flags["--help"] || flags["-h"]) {
      console.log(HELP.bench);
      process.exit(0);
    }
    if (positionals.length) fail(`unexpected argument "${positionals[0]}"`);
    if (!flags["--pairs"]) fail("bench cost requires --pairs <token-pairs.json>");
    const pairsDoc = loadTokenPairs(flags["--pairs"]);
    const cfg = flags["--config"] ? JSON.parse(readFileStrict(flags["--config"])) : null;
    const fx = cfg?.fxIskPerUsd ?? 127.43;
    const tariff = cfg?.models?.[0]
      ? { inputPerMillionUsd: cfg.models[0].inputPerMillionUsd, outputPerMillionUsd: cfg.models[0].outputPerMillionUsd }
      : { inputPerMillionUsd: 2.0, outputPerMillionUsd: 10.0 };
    const provider = cfg?.models?.[0]?.provider ?? "default";
    const metrics = computeTokenMetrics(pairsDoc.pairs, { exact: false, fxIskPerUsd: fx, tariff, provider });
    if (flags["--json"]) {
      console.log(JSON.stringify(metrics, null, 2));
    } else {
      console.log(
        `bench cost (${metrics.method}, ${metrics.pairCount} pairs): IS fertility ${metrics.metrics.tokenFertility.is.toFixed(2)} vs EN ${metrics.metrics.tokenFertility.en.toFixed(2)} (${metrics.metrics.tokensForEqualMeaning.toFixed(2)}x tokens for equal meaning, +${metrics.metrics.costPremiumPct.toFixed(1)}% cost premium)`,
      );
    }
    process.exit(0);
  }

  fail(`unknown bench subcommand "${sub}". Run "islenska bench --help" for usage.`);
}

async function cmdSiteCheck(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--json"],
    multiValues: ["--name", "--preset"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP["site-check"]);
    process.exit(0);
  }
  if (positionals.length !== 1) {
    fail("site-check requires one <url|file.html|-> argument");
  }
  const target = positionals[0];
  const presets = flags["--preset"] || [];
  for (const p of presets) {
    if (!PRESETS.includes(p)) fail(`unknown preset "${p}": expected ${PRESETS.join(", ")}`);
  }
  const brandNames = (flags["--name"] || []).map(parseNameSpec);

  let html;
  let urlLabel = target;
  const looksLikeLocalPath =
    target.startsWith(".") ||
    target.startsWith("/") ||
    target.includes("\\") ||
    /\.(?:html?|xhtml|txt|md|xml|json)$/i.test(target.split("/")[0]);
  const looksLikeRemoteUrl =
    /^https?:\/\//i.test(target) ||
    (!fs.existsSync(target) &&
      !looksLikeLocalPath &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/|$)/i.test(target));

  if (target === "-") {
    html = readStdin();
    urlLabel = "stdin";
  } else if (looksLikeRemoteUrl) {
    const res = await fetchSiteHtml(target);
    html = res.html;
    urlLabel = res.hostname;
  } else {
    html = readFileStrict(target);
  }

  const report = auditSiteHtml(html, {
    url: urlLabel,
    resources: defaultResources(),
    brandNames,
    presets,
    profile: "web-copy",
  });

  if (flags["--json"]) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `${report.url || "site"}: ${report.score}/100 (${report.verdict.is}) | errors ${report.stats.errors}, warnings ${report.stats.warnings}, words ${report.stats.words}`,
    );
    for (const ui of report.uiLeftovers) {
      console.log(`  [ui] "${ui.match}" -> "${ui.replacement}" (${ui.where})`);
    }
    for (const sec of report.sections) {
      for (const d of sec.diagnostics) {
        const rep = d.replacement ? ` -> "${d.replacement}"` : "";
        console.log(`  [${sec.id}] ${d.severity} ${d.ruleId}: "${d.match}"${rep}`);
      }
    }
  }
  process.exit(report.stats.errors > 0 ? 1 : 0);
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) {
    console.error(HELP.global);
    process.exit(2);
  }
  const [cmd, ...rest] = argv;
  if (cmd === "--help" || cmd === "-h") {
    if (rest.length === 0) {
      console.log(HELP.global);
      process.exit(0);
    }
    if (rest.length === 1 && Object.hasOwn(HELP, rest[0]) && rest[0] !== "global") {
      console.log(HELP[rest[0]]);
      process.exit(0);
    }
    fail(`unknown help topic "${rest.join(" ")}"`);
  }
  if (cmd === "--version" || cmd === "-v") {
    if (rest.length > 0) fail(`unexpected argument after "${cmd}": "${rest[0]}"`);
    console.log(`islenska ${PKG.version}`);
    process.exit(0);
  }
  if (cmd === "style") return cmdStyle(rest);
  if (cmd === "declension") return cmdDeclension(rest);
  if (cmd === "check") return await cmdCheck(rest);
  if (cmd === "eval") return cmdEval(rest);
  if (cmd === "scoreboard") return cmdScoreboard(rest);
  if (cmd === "bench") return cmdBench(rest);
  if (cmd === "site-check") return await cmdSiteCheck(rest);
  fail(`unknown command "${cmd}". Run "islenska --help" for usage.`);
}

try {
  await main();
} catch (err) {
  const msg = err instanceof CliError ? err.message : (err?.message || String(err));
  console.error(`islenska: ${String(msg).replace(/\s*\n\s*/g, " ")}`);
  process.exit(2);
}
