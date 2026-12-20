import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { analyze, analyzeWithBridges, PROFILE_NAMES } from "../src/pipeline.mjs";
import { createBinApiAdapter, BIN_ATTRIBUTION, BIN_API_BASE } from "../src/bridges/bin-api.mjs";
import { createGlossaryAdapter } from "../src/bridges/glossary.mjs";

test("src/pipeline-core.mjs has zero node:* imports", () => {
  const src = fs.readFileSync(new URL("../src/pipeline-core.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
});

test("analyze() catches Track 2 structural Icelandic failures without duplicate hits and applySafeFixes() is idempotent", () => {
  const sample =
    "Mig finnst verðið gott og ég langar í kaffi. " +
    "Það kostar tvo krónur fyrir framan húsinu. " +
    "Við notum bókunar kerfi og opnum í þrjú vikur. " +
    "Bókunin er gild. Það gildir í viku.";

  const res = analyze(sample);
  assert.equal(res.profile, "objective");
  const cats = new Set(res.diagnostics.map((d) => d.category));
  assert.ok(cats.has("oblique-subject"), `missing oblique-subject in ${JSON.stringify([...cats])}`);
  assert.ok(cats.has("numeral-agreement"), `missing numeral-agreement in ${JSON.stringify([...cats])}`);
  assert.ok(cats.has("preposition-case"), `missing preposition-case in ${JSON.stringify([...cats])}`);
  assert.ok(cats.has("split-compound"), `missing split-compound in ${JSON.stringify([...cats])}`);
  assert.ok(cats.has("pronoun-cohesion"), `missing pronoun-cohesion in ${JSON.stringify([...cats])}`);

  // No duplicate oblique-subject hit from v1 style regex on "Mér langar"
  const langarRes = analyze("Mér langar í kaffi.");
  assert.equal(langarRes.diagnostics.length, 1, `expected deduplicated single hit, got ${JSON.stringify(langarRes.diagnostics)}`);
  assert.equal(langarRes.diagnostics[0].category, "oblique-subject");

  // applySafeFixes() fixes unambiguous errors cleanly and is idempotent
  const fixed = res.applySafeFixes();
  assert.match(fixed, /^Mér finnst verðið gott og mig langar í kaffi\./);
  assert.match(fixed, /tvær krónur/);
  assert.match(fixed, /fyrir framan húsið/);
  assert.match(fixed, /bókunarkerfi/);
  assert.match(fixed, /í þrjár vikur/);
  // Warning-only pronoun cohesion is NOT auto-mutated
  assert.match(fixed, /Það gildir í viku\./);

  const secondPass = analyze(fixed);
  assert.equal(secondPass.summary.fixable, 0, `expected 0 fixable errors after applySafeFixes, got ${JSON.stringify(secondPass.diagnostics)}`);
  assert.equal(secondPass.applySafeFixes(), fixed);
});

test("3-layer policy in analyze(): opt-in tone presets stay OFF across profiles except explicit skyrt-mal/presets", () => {
  const toneSample = "Vilt þú fá rafpóst? Virðingarfyllst, Anna. Takk!!";
  for (const profile of PROFILE_NAMES) {
    const r = analyze(toneSample, { profile });
    if (profile === "skyrt-mal") {
      // skyrt-mal opts into plain warnings only (0 errors)
      assert.equal(r.summary.errors, 0);
      assert.ok(r.diagnostics.some((d) => d.ruleId === "virdingarfyllst" && d.severity === "warning"));
      assert.equal(r.diagnostics.some((d) => d.ruleId === "uncontracted-vilt"), false);
    } else {
      assert.deepEqual(r.diagnostics, [], `profile ${profile} should emit 0 tone hits by default, got ${JSON.stringify(r.diagnostics)}`);
    }
  }

  // Explicit opt-in presets work cleanly and stay warning-only
  const optedIn = analyze(toneSample, { presets: ["plain", "casual", "no-hype"] });
  assert.equal(optedIn.summary.errors, 0);
  assert.ok(optedIn.diagnostics.some((d) => d.ruleId === "uncontracted-vilt"));
  assert.ok(optedIn.diagnostics.some((d) => d.ruleId === "rafpostur"));
  assert.ok(optedIn.diagnostics.some((d) => d.ruleId === "virdingarfyllst"));
  assert.ok(optedIn.diagnostics.some((d) => d.ruleId === "exclaim-double"));
});

test("analyzeWithBridges enforces allowExternalData gate and isolates failing/offline bridges", async () => {
  let fetched = 0;
  const mockFetch = async () => {
    fetched++;
    return {
      ok: true,
      status: 200,
      json: async () => [{ ord: "bókun", ofl: "no", kyn: "kvk", bmyndir: [{ g: "NFET", b: "bókun" }] }],
    };
  };
  const glossary = createGlossaryAdapter({
    preferredTerms: [{ wrong: "spjallmenni", right: "aðstoðarmaður" }],
  });
  const binOff = createBinApiAdapter({ allowExternalData: true, fetchImpl: mockFetch });

  // Without allowExternalData: true in bridgeOptions, external bridge is skipped while offline glossary runs!
  const rBlocked = await analyzeWithBridges("Okkar spjallmenni svarar strax.", {}, [glossary, binOff]);
  assert.equal(fetched, 0);
  assert.equal(rBlocked.bridgeStatus.find((b) => b.name === "glossary").ok, true);
  assert.equal(rBlocked.bridgeStatus.find((b) => b.name === "bin-api").ok, false);
  assert.ok(rBlocked.diagnostics.some((d) => d.source === "glossary"));

  // With allowExternalData: true, opt-in BÍN runs and attaches CC BY-SA 4.0 attribution.
  const rAllowed = await analyzeWithBridges(
    "Bókun barst strax.",
    {},
    [binOff],
    { allowExternalData: true },
  );
  assert.ok(fetched >= 1);
  assert.equal(rAllowed.bridgeStatus[0].ok, true);
  assert.ok(rAllowed.enrichments.some((e) => e.attribution === BIN_ATTRIBUTION));
});

test("applySafeFixes never drops scripts, URLs, comments, code, paragraph breaks, intervening tokens or inline HTML tags", () => {
  const preserveExactly = [
    ["Hafðu <script>let n=5;</script> góðan dag.", { format: "html" }],
    ["Hafðu <!-- note --> góðan dag.", { format: "html" }],
    ["Hafðu https://example.com góðan dag.", { format: "plain" }],
    ["Hafðu `code` góðan dag.", { format: "markdown" }],
    ["Hafðu\n\ngóðan dag.", { format: "plain" }],
    ["tveir 123 dagur", { format: "plain" }],
    ["Mér <b>hlakkar</b> til.", { format: "html" }],
    ["bókunar <em>kerfi</em>", { format: "html" }],
  ];
  for (const [input, opts] of preserveExactly) {
    const res = analyze(input, opts);
    assert.equal(res.applySafeFixes(), input, `applySafeFixes must preserve original markup/tokens for: ${input}`);
  }
  // Inline HTML traps still report the underlying error without corrupting closing tags.
  assert.ok(analyze("Mér <b>hlakkar</b> til.", { format: "html" }).diagnostics.some((d) => d.ruleId === "syntax/oblique-subject/hlakka" && d.safeToAutoFix === false));
  assert.ok(analyze("bókunar <em>kerfi</em>", { format: "html" }).diagnostics.some((d) => d.ruleId === "cohesion/split-compound" && d.safeToAutoFix === false));
});

test("email profile masks quoted lines in both diagnostics and applySafeFixes", () => {
  const mail = "> Þessvegna fór ég.\nÞessvegna fór ég.";
  const res = analyze(mail, { profile: "email" });
  const styleHits = res.diagnostics.filter((d) => d.ruleId === "thessvegna-joined");
  assert.equal(styleHits.length, 1);
  assert.equal(styleHits[0].line, 2);
  assert.equal(res.applySafeFixes(), "> Þessvegna fór ég.\nÞess vegna fór ég.");
});

test("foreignSentences in analyze() carries distinct offsets for duplicates and valid spans inside HTML", () => {
  const dup = "Þetta er gott. Hello from Iceland. Hello from Iceland.";
  const rDup = analyze(dup, { expectLang: "is" });
  const fDup = rDup.diagnostics.filter((d) => d.ruleId === "language/foreign-sentence");
  assert.equal(fDup.length, 2);
  assert.notEqual(fDup[0].start, fDup[1].start);
  assert.equal(dup.slice(fDup[0].start, fDup[0].end), "Hello from Iceland.");
  assert.equal(dup.slice(fDup[1].start, fDup[1].end), "Hello from Iceland.");

  const html = "<p>Góðan daginn.</p><p>This is <b>very</b> wrong here.</p>";
  const rHtml = analyze(html, { format: "html", expectLang: "is" });
  const fHtml = rHtml.diagnostics.filter((d) => d.ruleId === "language/foreign-sentence");
  assert.equal(fHtml.length, 1);
  assert.ok(fHtml[0].start > 0 && fHtml[0].end > fHtml[0].start);
  assert.match(html.slice(fHtml[0].start, fHtml[0].end), /This is.*wrong here\./);
});

test("analyzeWithBridges surfaces HTTP 503 failures and enforces a hard deadline on non-cooperative bridges", async () => {
  // 1. All HTTP 503 MUST yield ok: false with an error message (never ok: true).
  const failFetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const failingBin = createBinApiAdapter({
    allowExternalData: true,
    fetchImpl: failFetch,
    maxLookupsPerDoc: 4,
  });
  const r503 = await analyzeWithBridges("Skíðabrekka jökulhlaup.", {}, [failingBin], { allowExternalData: true });
  assert.equal(r503.bridgeStatus[0].ok, false);
  assert.match(r503.bridgeStatus[0].error, /503/);
  assert.equal(r503.bridgeStatus[0].stats.failed, 2);

  // 2. Non-cooperative bridge ignoring AbortSignal MUST still time out within timeoutMs.
  const hangingBridge = {
    name: "non-cooperative",
    sendsDataExternally: false,
    run() {
      return new Promise(() => {}); // ignores signal forever
    },
  };
  const t0 = Date.now();
  const rTimeout = await analyzeWithBridges("Góðan daginn.", {}, [hangingBridge], { timeoutMs: 60 });
  const elapsed = Date.now() - t0;
  assert.equal(rTimeout.bridgeStatus[0].ok, false);
  assert.match(rTimeout.bridgeStatus[0].error, /timed out/i);
  assert.ok(elapsed < 1000, `hard deadline took too long: ${elapsed}ms`);
});

test("analyzeWithBridges applies offline known-word filter by default for BÍN and keeps containment datives unchanged", async () => {
  const sent = [];
  const mockFetch = async (url) => {
    sent.push(decodeURIComponent(String(url).slice(BIN_API_BASE.length)));
    return { ok: true, status: 200, json: async () => [] };
  };
  const bin = createBinApiAdapter({ allowExternalData: true, fetchImpl: mockFetch });
  const rKnown = await analyzeWithBridges(
    "Ég bíð eftir tveimur gestum.",
    {},
    [bin],
    { allowExternalData: true },
  );
  assert.deepEqual(sent, [], `expected 0 fetches for offline-known words, sent: ${JSON.stringify(sent)}`);
  assert.equal(rKnown.bridgeStatus[0].ok, true);
  assert.equal(rKnown.bridgeStatus[0].stats.attempted, 0);

  // Containment dative after "í" + time noun stays untouched in applySafeFixes().
  for (const s of [
    "Það eru sjö dagar í einni viku.",
    "Það eru fjórtán dagar í tveimur vikum.",
  ]) {
    const r = analyze(s);
    assert.deepEqual(r.diagnostics, [], `expected 0 hits on "${s}", got ${JSON.stringify(r.diagnostics)}`);
    assert.equal(r.applySafeFixes(), s);
  }
});

test("analyzeWithBridges deadline timer stays referenced in standalone Node top-level await", () => {
  const script = [
    'import { analyzeWithBridges } from "./src/pipeline.mjs";',
    'const res = await analyzeWithBridges("Halló", {}, [{ name: "hang", sendsDataExternally: false, run: () => new Promise(() => {}) }], { timeoutMs: 60 });',
    'console.log(JSON.stringify(res.bridgeStatus));',
  ].join("\n");
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, `expected exit 0, got ${child.status}\nstdout: ${child.stdout}\nstderr: ${child.stderr}`);
  const status = JSON.parse(child.stdout.trim());
  assert.equal(status.length, 1);
  assert.equal(status[0].name, "hang");
  assert.equal(status[0].ok, false);
  assert.match(status[0].error, /timed out/i);
});

test("analyzeWithBridges cancels queued BÍN lookups on no-arg controller.abort() and AbortSignal.timeout() without uncaught TypeError", async () => {
  const uncaught = [];
  const unhandled = [];
  const onUncaught = (err) => uncaught.push(err);
  const onUnhandled = (err) => unhandled.push(err);
  process.on("uncaughtException", onUncaught);
  process.on("unhandledRejection", onUnhandled);

  try {
    // 1. Plain no-argument controller.abort() produces a DOMException with read-only .name.
    const started = [];
    const controller = new AbortController();
    const mockFetchAbort = async (url, init = {}) => {
      const word = decodeURIComponent(String(url).slice(BIN_API_BASE.length));
      const rec = { word, signal: init.signal ?? null };
      started.push(rec);
      if (started.length === 2) {
        controller.abort();
      }
      await new Promise((r) => setTimeout(r, 80));
      return { ok: true, status: 200, json: async () => [] };
    };
    const bin1 = createBinApiAdapter({
      allowExternalData: true,
      fetchImpl: mockFetchAbort,
      maxConcurrency: 2,
      maxLookupsPerDoc: 8,
    });
    const res1 = await analyzeWithBridges(
      "skíðabrekka jökulhlaup hraunbreiða fossgljúfur",
      {},
      [bin1],
      { allowExternalData: true, timeoutMs: 5000, signal: controller.signal },
    );
    await new Promise((r) => setTimeout(r, 140));
    assert.deepEqual(uncaught, [], `unexpected uncaught exceptions on no-arg abort(): ${uncaught.map((e) => e.stack || e).join("\n")}`);
    assert.deepEqual(unhandled, [], `unexpected unhandled rejections on no-arg abort(): ${unhandled.map((e) => e?.stack || e).join("\n")}`);
    assert.deepEqual(
      started.map((r) => r.word),
      ["skíðabrekka", "jökulhlaup"],
      `queued words must not start after no-arg abort(): ${JSON.stringify(started.map((r) => r.word))}`,
    );
    assert.ok(started.every((r) => r.signal?.aborted === true), "all started lookup signals must be aborted");
    assert.equal(res1.bridgeStatus[0].ok, false);
    assert.equal(res1.bridgeStatus[0].aborted, true);

    // 2. AbortSignal.timeout(...) also produces a DOMException (TimeoutError) with read-only .name.
    const started2 = [];
    const mockFetchTimeout = async (url, init = {}) => {
      const word = decodeURIComponent(String(url).slice(BIN_API_BASE.length));
      started2.push({ word, signal: init.signal ?? null });
      await new Promise((r) => setTimeout(r, 120));
      return { ok: true, status: 200, json: async () => [] };
    };
    const bin2 = createBinApiAdapter({
      allowExternalData: true,
      fetchImpl: mockFetchTimeout,
      maxConcurrency: 2,
      maxLookupsPerDoc: 8,
    });
    const res2 = await analyzeWithBridges(
      "skíðabrekka jökulhlaup hraunbreiða fossgljúfur",
      {},
      [bin2],
      { allowExternalData: true, timeoutMs: 5000, signal: AbortSignal.timeout(40) },
    );
    await new Promise((r) => setTimeout(r, 180));
    assert.deepEqual(uncaught, [], `unexpected uncaught exceptions on AbortSignal.timeout(): ${uncaught.map((e) => e.stack || e).join("\n")}`);
    assert.deepEqual(unhandled, [], `unexpected unhandled rejections on AbortSignal.timeout(): ${unhandled.map((e) => e?.stack || e).join("\n")}`);
    assert.deepEqual(
      started2.map((r) => r.word),
      ["skíðabrekka", "jökulhlaup"],
      `queued words must not start after AbortSignal.timeout(): ${JSON.stringify(started2.map((r) => r.word))}`,
    );
    assert.ok(started2.every((r) => r.signal?.aborted === true), "all started lookup signals must be aborted on timeout signal");
    assert.equal(res2.bridgeStatus[0].ok, false);
    assert.equal(res2.bridgeStatus[0].aborted, true);

    // 3. A custom bridge that rejects asynchronously after abort must not emit unhandledRejection.
    const ac3 = new AbortController();
    const rejectingBridge = {
      name: "late-reject",
      sendsDataExternally: false,
      run(_doc, _core, sig) {
        return new Promise((_resolve, reject) => {
          sig.addEventListener("abort", () => {
            setTimeout(() => reject(new Error("late abort failure")), 10);
          });
        });
      },
    };
    setTimeout(() => ac3.abort(), 15);
    const res3 = await analyzeWithBridges("Halló.", {}, [rejectingBridge], { timeoutMs: 5000, signal: ac3.signal });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(res3.bridgeStatus[0].ok, false);
    assert.equal(res3.bridgeStatus[0].aborted, true);
    assert.deepEqual(uncaught, [], `unexpected uncaught exceptions on late-rejecting bridge`);
    assert.deepEqual(unhandled, [], `unexpected unhandled rejections on late-rejecting bridge`);
  } finally {
    process.off("uncaughtException", onUncaught);
    process.off("unhandledRejection", onUnhandled);
  }
});
