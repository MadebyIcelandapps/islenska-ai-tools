#!/usr/bin/env node
// islenska: run the checkers from the command line.
// Exit 0 when clean (or on --help/--version/scoreboard), 1 on findings, 2 on bad usage or I/O errors.

import fs from "node:fs";
import path from "node:path";
import { PATTERNS, checkDeclension, fixDeclension, formsOf } from "../src/declension.mjs";
import { checkStyle, loadRules, rewriteStyle } from "../src/style.mjs";
import { loadReplies, loadSuite, parseReplies, runSuite } from "../src/evals.mjs";
import {
  compareModels,
  formatScoreboardJson,
  formatScoreboardMarkdown,
  formatScoreboardTable,
} from "../src/scoreboard.mjs";
import { detectLanguage, foreignSentences } from "../src/language.mjs";
import { untracedNumbers } from "../src/numbers.mjs";
import { lineCol, maskAddresses, visibleText } from "../src/text.mjs";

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
    "  style       Check or rewrite Icelandic and English house-style rules",
    "  declension  Check or fix Icelandic name declension",
    "  eval        Score saved replies against an eval suite",
    "  scoreboard  Compare two or more model reply sets side by side",
    "",
    "Run `islenska <command> --help` for options on any command.",
    "Exit codes: 0 clean, 1 findings/failures, 2 bad usage or unreadable file.",
  ].join("\n"),

  style: [
    "Usage:",
    "  islenska style <file...|-> [options]",
    "",
    "Options:",
    "  --rules <is|en|file.json>   Rule set to load (repeatable; default: is and en)",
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
    "  --rules <is|en|file.json>   Style rule set to load (repeatable; default: is and en)",
    "  --product                   Include product-copy style rules",
    "  --lang <auto|is|en|all>     Style language filter (default: auto when default/multi rules, all for one --rules)",
    "  --name <spec>               Name declension spec: Name:pattern or Name:nf,þf,þgf,ef (repeatable)",
    "  --expect-lang <is|en|da>    Expected document language (flags mismatches and foreign sentences as errors)",
    "  --facts <file.txt>          Facts file for untraced-number checking (repeatable)",
    "  --json                      Machine-readable JSON output",
    "  --fix                       Print style + declension fixed text to stdout",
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

function resolveStyleConfig(rulesArgs, langArg) {
  if (langArg !== undefined && !VALID_STYLE_LANGS.has(langArg)) {
    fail(`invalid --lang "${langArg}": expected auto, is, en, or all`);
  }
  const sources = rulesArgs.length ? rulesArgs : ["is", "en"];
  let rules;
  try {
    rules = loadRules(sources);
  } catch (err) {
    fail(`cannot load rules: ${err.message}`);
  }
  const effectiveLang = langArg ?? (rulesArgs.length === 1 ? "all" : "auto");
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
    multiValues: ["--rules"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.style);
    process.exit(0);
  }

  const { rules, styleLang } = resolveStyleConfig(flags["--rules"], flags["--lang"]);
  const scope = flags["--product"] ? "product" : "all";
  const inputs = readInputs(positionals, { allowWrite: true, writeFlag: flags["--write"] });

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

function cmdCheck(argv) {
  const { flags, positionals } = parseArgs(argv, {
    booleans: ["--product", "--json", "--fix", "--write", "--strict"],
    values: ["--lang", "--expect-lang"],
    multiValues: ["--rules", "--name", "--facts"],
  });
  if (flags["--help"] || flags["-h"]) {
    console.log(HELP.check);
    process.exit(0);
  }

  const expectLang = flags["--expect-lang"];
  if (expectLang !== undefined && !VALID_EXPECT_LANGS.has(expectLang)) {
    fail(`invalid --expect-lang "${expectLang}": expected is, en, or da`);
  }

  const { rules, styleLang } = resolveStyleConfig(flags["--rules"], flags["--lang"]);
  const scope = flags["--product"] ? "product" : "all";
  const names = flags["--name"].map(parseNameSpec);
  const factsTexts = flags["--facts"].map((f) => readFileStrict(f));
  const inputs = readInputs(positionals, { allowWrite: true, writeFlag: flags["--write"] });

  const applyFixes = (text, fileName) => {
    let out = rewriteStyle(text, { rules, scope, fileName, lang: styleLang });
    if (names.length) out = fixDeclension(out, { names, fileName });
    return out;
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

    const styleHits = checkStyle(current, { rules, scope, fileName, lang: styleLang });
    const declHits = names.length ? checkDeclension(current, { names, fileName }) : [];

    const vis = visibleText(fileName, current);
    const maskedVis = maskAddresses(vis);
    const detected = detectLanguage(maskedVis);
    const targetLang = expectLang ?? (detected.lang !== "unknown" ? detected.lang : null);
    const mismatch = Boolean(expectLang && detected.lang !== "unknown" && detected.lang !== expectLang);
    const foreignSeverity = expectLang ? "error" : "warning";
    let foreignSearchPos = 0;
    const foreignHits = targetLang
      ? foreignSentences(maskedVis, targetLang).map((f) => {
          const idx = maskedVis.indexOf(f.sentence, foreignSearchPos);
          if (idx !== -1) foreignSearchPos = idx + f.sentence.length;
          const pos = idx !== -1 ? lineCol(current, idx) : { line: 1, column: 1 };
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
    const langErrors = (mismatch ? 1 : 0) + foreignHits.filter((f) => f.severity === "error").length;
    const langWarnings = foreignHits.filter((f) => f.severity !== "error").length;
    const numErrors = numberHits.length;

    const errors = styleErrors + declErrors + langErrors + numErrors;
    const warnings = styleWarnings + declWarnings + langWarnings;
    const total = errors + warnings;
    totalErrors += errors;
    totalWarnings += warnings;

    const report = {
      file,
      language: {
        detected: detected.lang,
        score: detected.score,
        expected: targetLang,
        mismatch,
        foreignSentences: foreignHits,
      },
      style: styleHits,
      declension: declHits,
      numbers: numberHits,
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
      if (mismatch) {
        console.log(`${file}:1:1 error [language] expected "${expectLang}", detected "${detected.lang}"`);
      }
      for (const f of foreignHits) {
        console.log(`${file}:${f.line}:${f.column} ${f.severity} [language-mix] ${f.lang}: "${f.sentence}"`);
      }
      for (const n of numberHits) {
        console.log(`${file}:${n.line}:${n.column} error [numbers] untraced number "${n.raw}" (not in facts)`);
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

function main() {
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
  if (cmd === "check") return cmdCheck(rest);
  if (cmd === "eval") return cmdEval(rest);
  if (cmd === "scoreboard") return cmdScoreboard(rest);
  fail(`unknown command "${cmd}". Run "islenska --help" for usage.`);
}

try {
  main();
} catch (err) {
  const msg = err instanceof CliError ? err.message : (err?.message || String(err));
  console.error(`islenska: ${String(msg).replace(/\s*\n\s*/g, " ")}`);
  process.exit(2);
}
