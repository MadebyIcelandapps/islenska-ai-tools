import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  computeTokenMetrics,
  countCodePoints,
  countWordsUnicode,
  estimateRunCost,
  estimateTokens,
  loadTokenPairs,
} from "../src/bench-cost.mjs";
import {
  BENCH_ADAPTERS,
  dryRunBenchV2,
  runBenchV2,
} from "../src/bench-runner.mjs";
import { loadBenchV2 } from "../src/bench-v2.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("countWordsUnicode and countCodePoints follow Track 4 Section 8 exact rules", () => {
  // Numerals alone do not count as words; hyphenated/apostrophe words count as one; t.d. splits at dot into 2 tokens
  assert.equal(countWordsUnicode("Verðið er 14.900 kr. á nótt, t.d. fyrir 2 gesti."), 9);
  assert.equal(countWordsUnicode("It's twenty-four dollars for 2026."), 4);
  // NFC normalization before code-point count
  const nfc = "Þórður".normalize("NFC");
  const nfd = "Þórður".normalize("NFD");
  assert.equal(countCodePoints(nfc), 6);
  assert.equal(countCodePoints(nfd), 6);
});

test("computeTokenMetrics computes all 8 Track 4 formulas and distinguishes exact vs offline-estimated", () => {
  const pairs = [
    {
      id: "tp-1",
      domain: "email",
      stratum: "prose",
      is: "Góðan daginn, bókunin gildir fyrir tvær nætur og morgunmatur er innifalinn.",
      en: "Good morning, the booking covers two nights and breakfast is included.",
    },
    {
      id: "tp-2",
      domain: "ui",
      stratum: "placeholder-heavy",
      is: "Samtals {amount} fyrir {count} vörur.",
      en: "Total {amount} for {count} items.",
    },
  ];

  // Exact measured counts
  const exactRes = computeTokenMetrics(pairs, {
    exact: true,
    tokenizerRevision: "test-tok-v1",
    countsById: {
      "tp-1": { isTokens: 28, enTokens: 14, isUsd: 0.00014, enUsd: 0.00007 },
      "tp-2": { isTokens: 12, enTokens: 8, isUsd: 0.00006, enUsd: 0.00004 },
    },
    fxIskPerUsd: 127.43,
    tariff: { inputPerMillionUsd: 2.0, outputPerMillionUsd: 10.0 },
  });

  assert.equal(exactRes.exact, true);
  assert.equal(exactRes.pairCount, 2);
  assert.equal(exactRes.totals.is.tokens, 40);
  assert.equal(exactRes.totals.en.tokens, 22);
  assert.ok(Math.abs(exactRes.metrics.tokensForEqualMeaning - (40 / 22)) < 1e-9);
  assert.ok(Math.abs(exactRes.metrics.icelandicFertilityRatio - ((40 / exactRes.totals.is.words) / (22 / exactRes.totals.en.words))) < 1e-9);
  assert.ok(Math.abs(exactRes.metrics.costPremiumPct - (((0.0002 / 0.00011) - 1) * 100)) < 1e-6);
  assert.ok(exactRes.metrics.actualIskPer1000Words.is > exactRes.metrics.actualIskPer1000Words.en);
  assert.equal(exactRes.byStratum.prose.pairCount, 1);
  assert.equal(exactRes.byStratum["placeholder-heavy"].pairCount, 1);

  // Offline estimate fallback clearly marks exact: false
  const estRes = computeTokenMetrics(pairs, {
    tariff: { inputPerMillionUsd: 2.0, outputPerMillionUsd: 10.0 },
    fxIskPerUsd: 127.43,
  });
  assert.equal(estRes.exact, false);
  assert.equal(estRes.method, "offline-estimate");
  assert.ok(estRes.metrics.tokensForEqualMeaning > 1.0, "Icelandic BPE estimate should exceed English tokens");
  assert.ok(estimateTokens("Góðan daginn, þetta er íslenskur texti.", "is") > estimateTokens("Good morning, this is English text.", "en"));
});

test("bench-runner enforces strict offline safety gate and never makes live paid calls without authorization", async () => {
  assert.deepEqual(Object.keys(BENCH_ADAPTERS).sort(), [
    "anthropic",
    "gemini",
    "ollama",
    "openai",
    "openrouter",
    "vllm",
  ]);

  const miniCases = [
    {
      v: 2,
      id: "email-demo-01",
      family: "demo",
      split: "dev",
      domain: "email",
      stratum: "first-contact",
      lang: "is",
      facts: { offer: "Verð er 12.900 kr." },
      messages: [{ role: "user", content: "Skrifaðu stuttan póst um verðið." }],
      checks: [{ op: "require", args: ["12.900"] }],
      good: "Verðið er 12.900 kr.",
      bad: { reply: "Verðið er 9.900 kr.", fails: ["missing_content"] },
    },
  ];

  const config = {
    budgetCapUSD: 20,
    fxIskPerUsd: 127.43,
    maxOutputTokens: 512,
    models: [
      {
        id: "gpt-5.4",
        provider: "openai",
        envVar: "OPENAI_API_KEY",
        inputPerMillionUsd: 2.5,
        outputPerMillionUsd: 15.0,
      },
    ],
  };

  // Dry run works offline with $0 spend
  const dry = dryRunBenchV2(miniCases, [], config);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.liveCallsMade, 0);
  assert.equal(dry.withinBudget, true);
  assert.ok(dry.totals.worstCaseUSD > 0 && dry.totals.worstCaseUSD < 20);

  // Non-dry-run without explicit allowPaidCalls MUST reject
  await assert.rejects(
    () => runBenchV2(miniCases, [], { ...config, dryRun: false }),
    /allowPaidCalls|paid/i,
  );

  // Over-budget cap MUST reject even if allowPaidCalls is true
  await assert.rejects(
    () =>
      runBenchV2(miniCases, [], {
        ...config,
        dryRun: false,
        allowPaidCalls: true,
        budgetCapUSD: 0.0001,
      }),
    /budget/i,
  );
});

test("evals/v2/token-pairs.json (40 pairs) and roster-2026-12.json estimate under $20 ceiling", () => {
  const pairsPath = path.join(ROOT, "evals/v2/token-pairs.json");
  const rosterPath = path.join(ROOT, "evals/v2/roster-2026-12.json");
  const devPath = path.join(ROOT, "evals/v2/dev.jsonl");

  assert.equal(fs.existsSync(pairsPath), true, "evals/v2/token-pairs.json must exist");
  assert.equal(fs.existsSync(rosterPath), true, "evals/v2/roster-2026-12.json must exist");

  const pairsDoc = loadTokenPairs(pairsPath);
  assert.equal(pairsDoc.pairs.length, 40, `expected 40 token pairs, got ${pairsDoc.pairs.length}`);

  const byDomain = {};
  for (const p of pairsDoc.pairs) {
    byDomain[p.domain] = (byDomain[p.domain] || 0) + 1;
    assert.ok(p.is.trim().length > 0 && p.en.trim().length > 0);
  }
  assert.equal(Object.keys(byDomain).length, 8);
  for (const count of Object.values(byDomain)) {
    assert.equal(count, 5);
  }

  const roster = JSON.parse(fs.readFileSync(rosterPath, "utf8"));
  assert.ok(roster.models.length >= 6 && roster.models.length <= 8);
  const cases = loadBenchV2(devPath);
  const plan = estimateRunCost(cases, pairsDoc.pairs, roster);
  assert.equal(plan.withinBudget, true, `worst-case $${plan.totals.worstCaseUSD} exceeded cap $${roster.budgetCapUSD}`);
  assert.ok(plan.totals.worstCaseUSD < 20, `expected worst-case ceiling < $20, got $${plan.totals.worstCaseUSD}`);
  assert.ok(plan.totals.realisticUSD > 0 && plan.totals.realisticUSD < plan.totals.worstCaseUSD);
});

test("islenska bench CLI supports validate, lock, score, board, cost, dry-run and blocks live paid runs", () => {
  const bin = path.join(ROOT, "bin/islenska.mjs");
  const devPath = path.join(ROOT, "evals/v2/dev.jsonl");
  const lockPath = path.join(ROOT, "evals/v2/dataset.lock.json");
  const pairsPath = path.join(ROOT, "evals/v2/token-pairs.json");
  const rosterPath = path.join(ROOT, "evals/v2/roster-2026-12.json");

  const helpOut = execFileSync(process.execPath, [bin, "bench", "--help"], { encoding: "utf8" });
  assert.ok(helpOut.includes("islenska bench validate"));
  assert.ok(helpOut.includes("--dry-run"));

  const valOut = execFileSync(
    process.execPath,
    [bin, "bench", "validate", "--suite", devPath, "--lock", lockPath, "--pairs", pairsPath, "--json"],
    { encoding: "utf8" },
  );
  const val = JSON.parse(valOut);
  assert.equal(val.ok, true);
  assert.equal(val.cases, 250);
  assert.equal(val.lock.ok, true);

  const dryOut = execFileSync(
    process.execPath,
    [bin, "bench", "run", "--suite", devPath, "--lock", lockPath, "--config", rosterPath, "--pairs", pairsPath, "--dry-run", "--json"],
    { encoding: "utf8" },
  );
  const dry = JSON.parse(dryOut);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.liveCallsMade, 0);
  assert.equal(dry.withinBudget, true);
  assert.ok(dry.totals.worstCaseUSD < 20);

  // Without --dry-run, CLI MUST refuse with exit code 2
  let rejected = false;
  try {
    execFileSync(process.execPath, [bin, "bench", "run", "--suite", devPath, "--config", rosterPath], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    rejected = err.status === 2 && /dry-run|disabled/i.test(String(err.stderr));
  }
  assert.equal(rejected, true, "CLI bench run without --dry-run must exit 2");

  const costOut = execFileSync(
    process.execPath,
    [bin, "bench", "cost", "--pairs", pairsPath, "--config", rosterPath, "--json"],
    { encoding: "utf8" },
  );
  const cost = JSON.parse(costOut);
  assert.equal(cost.exact, false);
  assert.equal(cost.pairCount, 40);

  // End-to-end score + board on a temp reply file built from reference good replies
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-bench-cli-"));
  try {
    const cases = loadBenchV2(devPath);
    const goodReplies = Object.fromEntries(cases.map((c) => [c.id, c.good]));
    const repliesPath = path.join(tmpDir, "good.json");
    fs.writeFileSync(repliesPath, JSON.stringify(goodReplies), "utf8");

    const scoreOut = execFileSync(
      process.execPath,
      [bin, "bench", "score", "--suite", devPath, "--lock", lockPath, "--replies", repliesPath, "--offline", "--json"],
      { encoding: "utf8" },
    );
    const score = JSON.parse(scoreOut);
    assert.equal(score.passed, 250);
    assert.equal(score.criticalCount, 0);

    const boardOut = execFileSync(
      process.execPath,
      [bin, "bench", "board", "--suite", devPath, `ref=${repliesPath}`, "--format", "markdown"],
      { encoding: "utf8" },
    );
    assert.ok(boardOut.includes("| Rank |"));
    assert.ok(boardOut.includes("ref"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Review-Stage2 regressions: mock-transport runBenchV2, per-pair FX, empty exact totals, adapter seed/temp, estimateRunCost validation, CLI lock/pairs checks", async () => {
  // #1: runBenchV2 succeeds with caller-supplied mock transport (zero network) and runs cases + tokenPairs
  const miniCase = {
    v: 2,
    id: "email-mock-01",
    family: "demo",
    split: "dev",
    domain: "email",
    stratum: "first-contact",
    lang: "is",
    facts: { offer: "Verð er 12.900 kr." },
    messages: [{ role: "user", content: "Skrifaðu stuttan póst um verðið." }],
    checks: [{ op: "require", args: ["12.900"] }],
    good: "Verðið er 12.900 kr.",
    bad: { reply: "Verðið er 9.900 kr.", fails: ["missing_content"] },
  };
  const miniPairs = [
    { id: "tp-m1", domain: "email", stratum: "prose", is: "Góðan daginn.", en: "Good morning." },
  ];
  const calls = [];
  const runRes = await runBenchV2([miniCase], miniPairs, {
    dryRun: false,
    allowPaidCalls: true,
    budgetCapUSD: 20,
    fxIskPerUsd: 127.43,
    models: [
      {
        id: "gpt-5.4",
        provider: "openai",
        envVar: "OPENAI_API_KEY",
        inputPerMillionUsd: 2.5,
        outputPerMillionUsd: 15,
        seed: 42,
      },
      {
        id: "openai/gpt-5.4",
        provider: "openrouter",
        route: "openai",
        inputPerMillionUsd: 2.5,
        outputPerMillionUsd: 15,
      },
    ],
    transport: async (model, request, target) => {
      calls.push({ model: model.id, request, target });
      const rawIn =
        target?.kind === "token-pair-baseline"
          ? 12
          : target?.kind === "token-pair"
            ? target.lang === "is"
              ? 22
              : 17
            : 40;
      const rawUsage =
        model.provider === "openrouter"
          ? { prompt_tokens: rawIn, completion_tokens: 4 }
          : { input_tokens: rawIn, output_tokens: 10 };
      return {
        returnedModel: model.id,
        status: "ok",
        reply: "Verðið er 12.900 kr.",
        rawUsage,
      };
    },
  });
  assert.equal(runRes.dryRun, false);
  assert.equal(runRes.recordsByModel["gpt-5.4"].length, 1);
  assert.equal(runRes.tokenPairRecordsByModel["gpt-5.4"].length, 2);
  assert.equal(runRes.tokenPairBaselinesByModel["gpt-5.4"].usage.inputTotal, 12);
  assert.equal(runRes.tokenPairRecordsByModel["gpt-5.4"][0].baselineInputTokens, 12);
  assert.equal(runRes.tokenPairRecordsByModel["gpt-5.4"][0].netInputTokens, 10);
  assert.equal(runRes.tokenPairRecordsByModel["gpt-5.4"][1].netInputTokens, 5);
  // 2 models * (1 case + 1 empty baseline + 2 token-pair probes) = 8 calls
  assert.equal(calls.length, 8);
  assert.equal(calls[0].request.seed, 42);
  // Token-pair probes must NOT prepend Icelandic SYSTEM_TEMPLATE_V2
  const probeCalls = calls.filter((c) => c.target?.kind === "token-pair" || c.target?.kind === "token-pair-baseline");
  assert.equal(probeCalls.length, 6);
  for (const pc of probeCalls) {
    const serialized = JSON.stringify(pc.request);
    assert.equal(serialized.includes("Svaraðu á íslensku"), false, "token probe must not prepend Icelandic system prompt");
    assert.equal(serialized.includes("Upplýsingar"), false, "token probe must not prepend Upplýsingar facts block");
  }
  // OpenRouter route forwarding on both bench cases and token probes
  const orCalls = calls.filter((c) => c.model === "openai/gpt-5.4");
  assert.equal(orCalls.length, 4);
  for (const oc of orCalls) {
    assert.deepEqual(oc.request.provider, { allow_fallbacks: false, only: ["openai"] });
  }

  // Negative/zero FX rates must not yield negative ISK in computeTokenMetrics
  const negTopFx = computeTokenMetrics(miniPairs, {
    exact: true,
    fxIskPerUsd: -130,
    countsById: { "tp-m1": { isTokens: 10, enTokens: 5, isUsd: 0.001, enUsd: 0.0005 } },
  });
  assert.equal(negTopFx.metrics.actualIskPer1000Words.is, null);
  assert.equal(negTopFx.metrics.actualIskPer1000Words.en, null);
  const negPairFx = computeTokenMetrics(miniPairs, {
    exact: true,
    fxIskPerUsd: 130,
    countsById: { "tp-m1": { isTokens: 10, enTokens: 5, isUsd: 0.001, enUsd: 0.0005, fxIskPerUsd: -130 } },
  });
  assert.equal(negPairFx.metrics.actualIskPer1000Words.is, null);
  assert.equal(negPairFx.metrics.actualIskPer1000Words.en, null);

  // Adapter seed emission & default-omitted temperature on openrouter/ollama/vllm
  assert.equal(BENCH_ADAPTERS.gemini.render(miniCase, { model: "g", seed: 7 }).generationConfig.seed, 7);
  assert.equal("temperature" in BENCH_ADAPTERS.openrouter.render(miniCase, { model: "o", temperatureMode: "default-omitted" }), false);
  assert.equal("temperature" in BENCH_ADAPTERS.ollama.render(miniCase, { model: "o", temperatureMode: "default-omitted" }).options, false);
  assert.equal("temperature" in BENCH_ADAPTERS.vllm.render(miniCase, { model: "v", temperatureMode: "default-omitted" }), false);

  // #6: per-pair fxIskPerUsd works when top-level fxIskPerUsd is omitted, and empty exact returns null USD
  const perPairFx = computeTokenMetrics(miniPairs, {
    exact: true,
    countsById: {
      "tp-m1": { isTokens: 10, enTokens: 5, isUsd: 0.001, enUsd: 0.0005, fxIskPerUsd: 130 },
    },
  });
  assert.ok(perPairFx.metrics.actualIskPer1000Words.is > 0);
  assert.ok(perPairFx.metrics.actualIskPer1000Words.en > 0);

  const emptyExact = computeTokenMetrics(miniPairs, { exact: true, countsById: {} });
  assert.equal(emptyExact.pairCount, 0);
  assert.equal(emptyExact.totals.is.usd, null);
  assert.equal(emptyExact.totals.en.usd, null);

  // estimateRunCost rejects negative rates, non-positive maxOutputTokens, retryBuffer < 1
  const validModel = { id: "m", provider: "openai", inputPerMillionUsd: 1, outputPerMillionUsd: 2 };
  assert.throws(() => estimateRunCost([miniCase], [], { models: [{ ...validModel, inputPerMillionUsd: -1 }] }), /negative|pricing/i);
  assert.throws(() => estimateRunCost([miniCase], [], { maxOutputTokens: 0, models: [validModel] }), /maxOutputTokens/i);
  assert.throws(() => estimateRunCost([miniCase], [], { retryBuffer: 0.5, models: [validModel] }), /retryBuffer/i);

  // CLI polish: bench run --lock --pairs verifies tokenPairsHash & bench lock preserves existing canary
  const bin = path.join(ROOT, "bin/islenska.mjs");
  const devPath = path.join(ROOT, "evals/v2/dev.jsonl");
  const lockPath = path.join(ROOT, "evals/v2/dataset.lock.json");
  const pairsPath = path.join(ROOT, "evals/v2/token-pairs.json");
  const rosterPath = path.join(ROOT, "evals/v2/roster-2026-12.json");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-bench-cli-reg-"));
  try {
    const tamperedLockPath = path.join(tmpDir, "bad-pairs-lock.json");
    const origLock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    fs.writeFileSync(tamperedLockPath, JSON.stringify({ ...origLock, tokenPairsHash: "0".repeat(64) }), "utf8");
    let rejectedPairsLock = false;
    try {
      execFileSync(
        process.execPath,
        [bin, "bench", "run", "--suite", devPath, "--lock", tamperedLockPath, "--config", rosterPath, "--pairs", pairsPath, "--dry-run"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (err) {
      rejectedPairsLock = err.status === 2 && /tokenPairsHash/i.test(String(err.stderr));
    }
    assert.equal(rejectedPairsLock, true, "bench run --lock --pairs must reject mismatched tokenPairsHash");

    const preservedLockPath = path.join(tmpDir, "preserve.lock.json");
    fs.writeFileSync(preservedLockPath, JSON.stringify(origLock, null, 2) + "\n", "utf8");
    execFileSync(
      process.execPath,
      [bin, "bench", "lock", "--suite", devPath, "--pairs", pairsPath, "--out", preservedLockPath],
      { encoding: "utf8" },
    );
    const rewritten = JSON.parse(fs.readFileSync(preservedLockPath, "utf8"));
    assert.equal(rewritten.canary, origLock.canary, "bench lock must preserve existing canary GUID");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
