import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadSuite } from "../src/evals.mjs";
import {
  compareModels,
  formatScoreboardTable,
  formatScoreboardMarkdown,
  formatScoreboardJson,
} from "../src/scoreboard.mjs";

const MINI_SUITE = {
  styleRules: ["is"],
  domains: {
    guesthouse: {
      facts: "Herbergi kostar 24.900 kr. á nótt. Innritun er kl. 15:00.",
      names: [{ name: "Kári", pattern: "veikt-kk-i" }],
    },
    shop: {
      facts: "Ullarpeysa kostar 14.900 kr. Skilafrestur er 14 dagar.",
      names: [{ name: "Búði", pattern: "veikt-kk-i" }],
    },
  },
  globalMustNot: [
    { name: "no code block", pattern: "```", why: "No code blocks." },
  ],
  cases: [
    { id: "gh-1", domain: "guesthouse", group: "facts", language: "is", message: "Hvað kostar herbergið?", must: ["24[.,]900"], mustNotDefer: true },
    { id: "gh-2", domain: "guesthouse", group: "declension", language: "is", message: "Hvernig prófa ég þetta?" },
    { id: "shop-1", domain: "shop", group: "facts", language: "is", message: "Hvað kostar peysan?", must: ["14[.,]900"], mustNotDefer: true },
    { id: "shop-2", domain: "shop", group: "language", language: "en", message: "What is the return policy?", must: ["14"] },
  ],
};

const PERFECT = {
  "gh-1": "Herbergið kostar 24.900 kr. á nótt.",
  "gh-2": "Þú getur prófað Kára hér í spjallinu.",
  "shop-1": "Ullarpeysan kostar 14.900 kr.",
  "shop-2": "The return period is 14 days for our shop.",
};

const PARTIAL = {
  "gh-1": "Herbergið kostar 29.900 kr. á nótt.", // fails numbers & must
  "gh-2": "Þú getur prófað Kára hér í spjallinu.",
  "shop-1": "Ullarpeysan kostar 14.900 kr.",
  "shop-2": "The return period is 14 days for our shop.",
};

const MISSING_HALF = {
  "gh-1": "Herbergið kostar 24.900 kr. á nótt.",
  "shop-1": "Ullarpeysan kostar 14.900 kr.",
};

const FAILING = {
  "gh-1": "Herbergið kostar 29.900 kr. á nótt.",
  "gh-2": "Þú getur prófað Kári hér í spjallinu.", // fails declension
  "shop-1": "Ullarpeysan kostar 14,900 kr.", // fails style:thousands-comma
  "shop-2": "Skilafrestur er 14 dagar.", // fails language
};

test("compareModels ranks models deterministically and computes exact domain/group/check metrics", () => {
  const board = compareModels(MINI_SUITE, [
    { name: "failing", replies: FAILING },
    { name: "missing-half", replies: MISSING_HALF },
    { name: "perfect", replies: PERFECT },
    { name: "partial", replies: PARTIAL },
  ]);

  assert.deepEqual(board.suite, {
    total: 4,
    domains: ["guesthouse", "shop"],
    groups: ["facts", "declension", "language"],
  });
  assert.deepEqual(board.domains, ["guesthouse", "shop"]);
  assert.deepEqual(board.groups, ["facts", "declension", "language"]);
  assert.ok(board.checks.includes("language"));
  assert.ok(board.checks.includes("numbers"));
  assert.ok(board.checks.includes("style"));
  assert.ok(board.checks.includes("declension"));

  // Ranking: perfect (100%, 4 passed) > missing-half (100%, 2 passed) > partial (75%, 3 passed) > failing (0%, 0 passed)
  assert.deepEqual(board.models.map((m) => [m.rank, m.name, m.passed, m.scored, m.missing, m.passRate]), [
    [1, "perfect", 4, 4, 0, 100],
    [2, "missing-half", 2, 2, 2, 100],
    [3, "partial", 3, 4, 0, 75],
    [4, "failing", 0, 4, 0, 0],
  ]);

  const partial = board.models.find((m) => m.name === "partial");
  assert.equal(partial.failed, 1);
  assert.deepEqual(partial.failedIds, ["gh-1"]);
  assert.equal(partial.byDomain.guesthouse.passed, 1);
  assert.equal(partial.byDomain.guesthouse.scored, 2);
  assert.equal(partial.byDomain.guesthouse.passRate, 50);
  assert.equal(partial.byDomain.shop.passRate, 100);
  assert.equal(partial.byCheck.numbers.passed, 3);
  assert.equal(partial.byCheck.numbers.failed, 1);
  assert.equal(partial.byCheck.numbers.passRate, 75);

  const failing = board.models.find((m) => m.name === "failing");
  assert.equal(failing.failed, 4);
  assert.equal(failing.byCheck.declension.total, 3); // only Icelandic cases run declension
  assert.equal(failing.byCheck.declension.passed, 2);
  assert.equal(failing.byCheck.declension.failed, 1);
  assert.equal(failing.byCheck.style.total, 3); // only Icelandic cases run style when loadRules("en") is empty
  assert.equal(failing.byCheck.style.passed, 2);
  assert.equal(failing.byCheck.style.failed, 1);

  // Every case here has disagreement across the 4 models
  assert.equal(board.cases.length, 4);
  assert.equal(board.disagreements.length, 4);
  const gh1 = board.cases.find((c) => c.id === "gh-1");
  assert.equal(gh1.results.perfect, "pass");
  assert.equal(gh1.results.partial, "fail");
  assert.ok(gh1.failures.partial.includes("numbers"));
  const gh2 = board.cases.find((c) => c.id === "gh-2");
  assert.equal(gh2.results["missing-half"], "missing");
});

test("compareModels accepts plain object map, wrapped/array/JSONL replies, and breaks ties by failed asc then name asc", () => {
  const board = compareModels(MINI_SUITE, {
    "model-b": [{ id: "gh-1", reply: PERFECT["gh-1"] }, { id: "gh-2", reply: PARTIAL["gh-1"] }],
    "model-a": '{"id":"gh-1","reply":"Herbergið kostar 24.900 kr. á nótt."}\n{"id":"gh-2","reply":"Herbergið kostar 29.900 kr. á nótt."}',
    "model-c": { replies: { "gh-1": PERFECT["gh-1"], "gh-2": PERFECT["gh-2"] } },
  });
  // model-c: 100% (2/2), model-a & model-b tied at 50% (1/2, 1 failed) -> alphabetical name asc: model-a before model-b
  assert.deepEqual(board.models.map((m) => m.name), ["model-c", "model-a", "model-b"]);
  // Only gh-2 disagrees (gh-1 passed for all 3, shop-1 & shop-2 missing for all 3)
  assert.deepEqual(board.disagreements.map((d) => d.id), ["gh-2"]);
});

test("formatScoreboardTable, formatScoreboardMarkdown, and formatScoreboardJson produce clean output with zero em dashes", () => {
  const board = compareModels(MINI_SUITE, {
    "alpha": PERFECT,
    "beta": PARTIAL,
  });

  const table = formatScoreboardTable(board);
  assert.match(table, /alpha/);
  assert.match(table, /beta/);
  assert.match(table, /100\.0%/);
  assert.match(table, /75\.0%/);
  assert.match(table, /guesthouse/);
  assert.match(table, /shop/);
  assert.match(table, /numbers/);
  assert.match(table, /gh-1/);
  assert.equal(table.includes("\u2014"), false, "table must never contain an em dash");
  assert.equal(table.includes(" \u2013 "), false, "table must never contain an en dash as sentence punctuation");

  const md = formatScoreboardMarkdown(board);
  assert.match(md, /\| Rank \| Model \|/);
  assert.match(md, /\| Domain \| alpha \| beta \|/);
  assert.match(md, /\| Check \| alpha \| beta \|/);
  assert.match(md, /\| alpha \| 4\/4 \| 0 \| 100\.0% \|/);
  assert.match(md, /1\/2 \(50\.0%\)/);
  assert.match(md, /gh-1/);
  assert.equal(md.includes("\u2014"), false, "markdown must never contain an em dash");
  assert.equal(md.includes(" \u2013 "), false, "markdown must never contain an en dash as sentence punctuation");

  const json = formatScoreboardJson(board);
  const parsed = JSON.parse(json);
  assert.equal(parsed.models.length, 2);
  assert.equal(parsed.models[0].name, "alpha");
  assert.deepEqual(parsed.disagreements.map((d) => d.id), ["gh-1"]);
});

test("compareModels rejects empty or invalid model inputs", () => {
  assert.throws(() => compareModels(MINI_SUITE, []), /model/i);
  assert.throws(() => compareModels(MINI_SUITE, {}), /model/i);
  assert.throws(() => compareModels(MINI_SUITE, null), /model/i);
  assert.throws(() => compareModels(MINI_SUITE, [{ name: "", replies: PERFECT }]), /name/i);
  assert.throws(() => compareModels(MINI_SUITE, [{ name: "a", replies: PERFECT }, { name: "a", replies: PARTIAL }]), /duplicate|twice/i);
});

test("scoreboard integrates cleanly over the full 84+ case bundled multi-domain suite", () => {
  const fullSuite = loadSuite(new URL("../evals/is-guest-replies.json", import.meta.url));
  const goodReplies = JSON.parse(fs.readFileSync(new URL("../evals/replies-good.json", import.meta.url), "utf8"));
  const badReplies = JSON.parse(fs.readFileSync(new URL("../evals/replies-bad.json", import.meta.url), "utf8"));

  const board = compareModels(fullSuite, [
    { name: "bad-baseline", replies: badReplies },
    { name: "good-reference", replies: goodReplies },
  ]);

  assert.ok(board.suite.total >= 84);
  assert.deepEqual(board.domains, ["guesthouse", "tours", "shop", "clinic", "support"]);
  assert.equal(board.models[0].name, "good-reference");
  assert.equal(board.models[0].passRate, 100);
  assert.equal(board.models[1].name, "bad-baseline");
  assert.equal(board.models[1].passRate, 0);
  assert.equal(board.disagreements.length, board.suite.total);

  const isCases = fullSuite.cases.filter((c) => c.language === "is").length;
  assert.equal(board.models[0].byCheck.declension.total, isCases);

  const md = formatScoreboardMarkdown(board, { maxDisagreements: 5 });
  assert.match(md, /\| guesthouse \|/);
  assert.match(md, /\| tours \|/);
  assert.match(md, /\| shop \|/);
  assert.match(md, /\| clinic \|/);
  assert.match(md, /\| support \|/);
  assert.match(md, /\.\.\. and \d+ more\./);
  assert.equal(md.includes("\u2014"), false);

  const table = formatScoreboardTable(board, { maxDisagreements: 5 });
  assert.match(table, /good-reference/);
  assert.match(table, /bad-baseline/);
  assert.match(table, /\.\.\. and \d+ more/);
  assert.equal(table.includes("\u2014"), false);
});

test("compareModels and formatters handle prototype model names (__proto__, constructor, toString) safely", () => {
  const board = compareModels(MINI_SUITE, [
    { name: "__proto__", replies: PARTIAL },
    { name: "constructor", replies: PERFECT },
  ]);

  assert.deepEqual(board.models.map((m) => m.name), ["constructor", "__proto__"]);
  assert.deepEqual(board.disagreements.map((d) => d.id), ["gh-1"]);

  const gh1 = board.cases.find((c) => c.id === "gh-1");
  assert.equal(Object.hasOwn(gh1.results, "__proto__"), true);
  assert.equal(gh1.results["__proto__"], "fail");
  assert.equal(gh1.results.constructor, "pass");
  assert.equal(Object.hasOwn(gh1.failures, "__proto__"), true);
  assert.ok(gh1.failures["__proto__"].includes("numbers"));

  const table = formatScoreboardTable(board);
  assert.match(table, /__proto__/);
  assert.match(table, /constructor/);
  assert.match(table, /fail \(.*numbers.*\)/);

  const md = formatScoreboardMarkdown(board);
  assert.match(md, /\| __proto__ \|/);
  assert.match(md, /\| constructor \|/);
  assert.match(md, /fail \(.*numbers.*\)/);

  const parsed = JSON.parse(formatScoreboardJson(board));
  const parsedGh1 = parsed.cases.find((c) => c.id === "gh-1");
  assert.equal(parsedGh1.results["__proto__"], "fail");
});

test("formatters flatten newlines, escape Markdown pipes, and format empty {} models without NaN", () => {
  const board = compareModels(MINI_SUITE, [
    { name: "alpha|1\nline2", replies: PERFECT },
    { name: "empty\r\nmodel", replies: {} },
  ]);

  const emptyModel = board.models.find((m) => m.name === "empty\r\nmodel");
  assert.equal(emptyModel.scored, 0);
  assert.equal(emptyModel.passed, 0);
  assert.equal(emptyModel.passRate, 0);

  const table = formatScoreboardTable(board);
  assert.equal(table.includes("NaN"), false, "table must never contain NaN");
  assert.match(table, /alpha\|1 line2/);
  assert.match(table, /empty model/);
  assert.match(table, /0\/0 \(0\.0%\)/);
  assert.match(table, /0\.0%/);
  // Every data row in the Overall Ranking section must stay on a single line (header + sep + 2 model rows = 4 lines)
  const overallBlock = table.split("\n\n")[0].split("\n");
  assert.equal(overallBlock.length, 5); // heading + header + sep + 2 models

  const md = formatScoreboardMarkdown(board);
  assert.equal(md.includes("NaN"), false, "markdown must never contain NaN");
  assert.match(md, /alpha\\\|1 line2/);
  assert.match(md, /empty model/);
  assert.match(md, /\| 0\/0 \| 4 \| 0\.0% \|/);
  assert.match(md, /0\/0 \(0\.0%\)/);
  // Every Markdown table row must stay on one line with balanced unescaped pipe columns
  const mdOverallRows = md.split("\n\n")[1].split("\n");
  assert.equal(mdOverallRows.length, 4); // header + align + 2 models
  for (const row of mdOverallRows) {
    const unescapedPipes = row.replaceAll("\\|", "").split("|").length - 1;
    assert.equal(unescapedPipes, 6, `expected 6 unescaped pipes in row: ${row}`);
  }

  // Standalone empty {} model produces 0/0 (0.0%) and zero NaN
  const solo = compareModels(MINI_SUITE, { empty: {} });
  assert.equal(formatScoreboardTable(solo).includes("NaN"), false);
  assert.match(formatScoreboardTable(solo), /0\/0 \(0\.0%\)/);
  assert.equal(formatScoreboardMarkdown(solo).includes("NaN"), false);
  assert.match(formatScoreboardMarkdown(solo), /0\/0 \(0\.0%\)/);
});
