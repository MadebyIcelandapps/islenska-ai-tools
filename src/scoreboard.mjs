// Side-by-side model scoreboard for answer eval suites.
// Zero dependencies, deterministic ranking, plain-text, Markdown and JSON output.

import { normalizeReplies, runSuite } from "./evals.mjs";

const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const setOwn = (obj, key, value) =>
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
const cleanCell = (s) => String(s).replace(/\r?\n|\r/g, " ");
const pct = (n) => `${n.toFixed(1)}%`;

function normalizeModels(models) {
  let list;
  if (Array.isArray(models)) {
    list = models.map((m, i) => {
      if (!isPlainObject(m)) throw new Error(`model entry [${i}] must be an object with "name" and "replies"`);
      if (typeof m.name !== "string" || !m.name.trim()) throw new Error(`model entry [${i}] needs a non-empty string "name"`);
      if (m.replies === undefined || m.replies === null) throw new Error(`model "${m.name}" is missing "replies"`);
      return { name: m.name, replies: normalizeReplies(m.replies) };
    });
  } else if (isPlainObject(models)) {
    list = Object.entries(models).map(([name, replies]) => {
      if (!name.trim()) throw new Error("model name must be non-empty");
      if (replies === undefined || replies === null) throw new Error(`model "${name}" is missing replies`);
      return { name, replies: normalizeReplies(replies) };
    });
  } else {
    throw new Error("compareModels expects an array of { name, replies } or an object { [name]: replies }");
  }

  if (!list.length) throw new Error("compareModels needs at least one model");

  const seen = new Set();
  for (const m of list) {
    if (seen.has(m.name)) throw new Error(`duplicate model name: ${m.name}`);
    seen.add(m.name);
  }
  return list;
}

/**
 * Runs a suite across multiple models and returns a ranked comparison scoreboard.
 */
export function compareModels(suite, models) {
  if (!isPlainObject(suite) || !Array.isArray(suite.cases)) {
    throw new Error("compareModels expects a valid suite with a cases array");
  }
  const normalized = normalizeModels(models);

  const domains = [];
  const groups = [];
  const seenDomains = new Set();
  const seenGroups = new Set();
  for (const c of suite.cases) {
    const d = c.domain ?? "default";
    const g = c.group ?? "default";
    if (!seenDomains.has(d)) {
      seenDomains.add(d);
      domains.push(d);
    }
    if (!seenGroups.has(g)) {
      seenGroups.add(g);
      groups.push(g);
    }
  }

  const runsByName = new Map();
  const checks = [];
  const seenChecks = new Set();
  const modelRows = [];

  for (const { name, replies } of normalized) {
    const r = runSuite(suite, replies);
    runsByName.set(name, r);
    for (const ch of Object.keys(r.byCheck)) {
      if (!seenChecks.has(ch)) {
        seenChecks.add(ch);
        checks.push(ch);
      }
    }
    modelRows.push({
      rank: 0,
      name,
      total: r.total,
      scored: r.scored,
      passed: r.passed,
      failed: r.failed.length,
      missing: r.missing.length,
      passRate: r.passRate,
      byDomain: r.byDomain,
      byGroup: r.byGroup,
      byCheck: r.byCheck,
      failedIds: r.failed.map((f) => f.id),
    });
  }

  modelRows.sort(
    (a, b) =>
      b.passRate - a.passRate ||
      b.passed - a.passed ||
      a.failed - b.failed ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  modelRows.forEach((m, i) => {
    m.rank = i + 1;
  });

  const rankedNames = modelRows.map((m) => m.name);
  const casesByModel = new Map(
    rankedNames.map((name) => [name, new Map(runsByName.get(name).cases.map((c) => [c.id, c]))]),
  );

  const cases = suite.cases.map((c) => {
    const results = {};
    const failures = {};
    for (const name of rankedNames) {
      const entry = casesByModel.get(name).get(c.id);
      setOwn(results, name, entry.missing ? "missing" : entry.pass ? "pass" : "fail");
      setOwn(failures, name, entry.failures.map((f) => f.check));
    }
    return {
      id: c.id,
      domain: c.domain ?? "default",
      group: c.group ?? "default",
      language: c.language,
      results,
      failures,
    };
  });

  const disagreements = cases.filter((entry) => new Set(Object.values(entry.results)).size > 1);

  return {
    suite: { total: suite.cases.length, domains: [...domains], groups: [...groups] },
    models: modelRows,
    domains,
    groups,
    checks,
    cases,
    disagreements,
  };
}

function renderAsciiTable(headers, rows, rightAlign = new Set()) {
  const cleanHeaders = headers.map(cleanCell);
  const cleanRows = rows.map((row) => row.map(cleanCell));
  const widths = cleanHeaders.map((h, i) =>
    Math.max(h.length, ...cleanRows.map((row) => row[i].length)),
  );
  const pad = (val, i) => (rightAlign.has(i) ? val.padStart(widths[i]) : val.padEnd(widths[i]));
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");
  const lines = [
    cleanHeaders.map(pad).join(" | "),
    sep,
    ...cleanRows.map((row) => row.map(pad).join(" | ")),
  ];
  return lines.join("\n");
}

function formatCell(stat, isCheck = false) {
  if (!stat) return "n/a";
  const denom = isCheck ? stat.total : stat.scored;
  if (!denom) return `0/0 (0.0%)`;
  return `${stat.passed}/${denom} (${pct(stat.passRate)})`;
}

function formatOutcome(entry, modelName) {
  const status = Object.hasOwn(entry.results, modelName) ? entry.results[modelName] : "missing";
  if (status !== "fail") return status;
  const checks = Object.hasOwn(entry.failures, modelName) ? entry.failures[modelName] : [];
  return checks.length ? `fail (${checks.join(", ")})` : "fail";
}

/** Crisp aligned plain-text report with overall ranking, domain/check grids and disagreements. */
export function formatScoreboardTable(board, { maxDisagreements = 20 } = {}) {
  const modelNames = board.models.map((m) => m.name);
  const sections = [];

  const overallRows = board.models.map((m) => [
    String(m.rank),
    m.name,
    `${m.passed}/${m.scored}`,
    String(m.missing),
    pct(m.passRate),
  ]);
  sections.push(
    "Overall Ranking\n" +
      renderAsciiTable(["Rank", "Model", "Passed/Scored", "Missing", "Pass %"], overallRows, new Set([0, 2, 3, 4])),
  );

  if (board.domains.length) {
    const domainRows = board.domains.map((d) => [
      d,
      ...board.models.map((m) => formatCell(Object.hasOwn(m.byDomain, d) ? m.byDomain[d] : null, false)),
    ]);
    sections.push(
      "Pass Rate by Domain\n" +
        renderAsciiTable(["Domain", ...modelNames], domainRows, new Set(modelNames.map((_, i) => i + 1))),
    );
  }

  if (board.checks.length) {
    const checkRows = board.checks.map((ch) => [
      ch,
      ...board.models.map((m) => formatCell(Object.hasOwn(m.byCheck, ch) ? m.byCheck[ch] : null, true)),
    ]);
    sections.push(
      "Pass Rate by Check\n" +
        renderAsciiTable(["Check", ...modelNames], checkRows, new Set(modelNames.map((_, i) => i + 1))),
    );
  }

  if (board.disagreements.length) {
    const shown = board.disagreements.slice(0, maxDisagreements);
    const disRows = shown.map((entry) => [
      entry.id,
      entry.domain,
      ...modelNames.map((name) => formatOutcome(entry, name)),
    ]);
    let block =
      `Disagreements (${board.disagreements.length})\n` +
      renderAsciiTable(["Case", "Domain", ...modelNames], disRows);
    if (board.disagreements.length > shown.length) {
      block += `\n... and ${board.disagreements.length - shown.length} more`;
    }
    sections.push(block);
  } else {
    sections.push("Disagreements: none");
  }

  return sections.join("\n\n");
}

const escMd = (s) => cleanCell(s).replaceAll("|", "\\|");

function renderMdTable(headers, rows, rightAlign = new Set()) {
  const align = headers.map((_, i) => (rightAlign.has(i) ? "---:" : "---"));
  const rowStr = (cells) => `| ${cells.map(escMd).join(" | ")} |`;
  return [rowStr(headers), `| ${align.join(" | ")} |`, ...rows.map(rowStr)].join("\n");
}

/** GitHub-flavored Markdown tables for Overall, By Domain, By Check and Disagreements. */
export function formatScoreboardMarkdown(board, { maxDisagreements = 20 } = {}) {
  const modelNames = board.models.map((m) => m.name);
  const sections = [];

  const overallRows = board.models.map((m) => [
    String(m.rank),
    m.name,
    `${m.passed}/${m.scored}`,
    String(m.missing),
    pct(m.passRate),
  ]);
  sections.push(
    "## Overall\n\n" +
      renderMdTable(["Rank", "Model", "Passed/Scored", "Missing", "Pass %"], overallRows, new Set([0, 2, 3, 4])),
  );

  if (board.domains.length) {
    const domainRows = board.domains.map((d) => [
      d,
      ...board.models.map((m) => formatCell(Object.hasOwn(m.byDomain, d) ? m.byDomain[d] : null, false)),
    ]);
    sections.push(
      "## By Domain\n\n" +
        renderMdTable(["Domain", ...modelNames], domainRows, new Set(modelNames.map((_, i) => i + 1))),
    );
  }

  if (board.checks.length) {
    const checkRows = board.checks.map((ch) => [
      ch,
      ...board.models.map((m) => formatCell(Object.hasOwn(m.byCheck, ch) ? m.byCheck[ch] : null, true)),
    ]);
    sections.push(
      "## By Check\n\n" +
        renderMdTable(["Check", ...modelNames], checkRows, new Set(modelNames.map((_, i) => i + 1))),
    );
  }

  if (board.disagreements.length) {
    const shown = board.disagreements.slice(0, maxDisagreements);
    const disRows = shown.map((entry) => [
      entry.id,
      entry.domain,
      ...modelNames.map((name) => formatOutcome(entry, name)),
    ]);
    let block =
      `## Disagreements (${board.disagreements.length})\n\n` +
      renderMdTable(["Case", "Domain", ...modelNames], disRows);
    if (board.disagreements.length > shown.length) {
      block += `\n\n... and ${board.disagreements.length - shown.length} more.`;
    }
    sections.push(block);
  } else {
    sections.push("## Disagreements\n\nNo disagreements.");
  }

  return sections.join("\n\n");
}

/** Pretty-printed JSON scoreboard. */
export function formatScoreboardJson(board) {
  return JSON.stringify(board, null, 2);
}
