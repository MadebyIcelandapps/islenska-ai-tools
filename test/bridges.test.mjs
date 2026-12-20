import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../src/tokenize.mjs";
import { BIN_API_BASE, BIN_ATTRIBUTION, lookupBinWord, createBinApiAdapter } from "../src/bridges/bin-api.mjs";
import { createGlossaryAdapter } from "../src/bridges/glossary.mjs";

test("src/bridges/bin-api.mjs and src/bridges/glossary.mjs have zero node:* imports", () => {
  for (const rel of ["../src/bridges/bin-api.mjs", "../src/bridges/glossary.mjs"]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
  }
});

test("BÍN live API helper is strictly OFF by default and never touches fetch without allowExternalData: true", async () => {
  let called = 0;
  const mockFetch = async () => {
    called++;
    throw new Error("should never be called when disabled");
  };

  const r1 = await lookupBinWord("hestur", { fetchImpl: mockFetch });
  assert.equal(r1.ok, false);
  assert.equal(r1.disabled, true);
  assert.equal(called, 0);

  const adapter = createBinApiAdapter({ fetchImpl: mockFetch });
  assert.equal(adapter.name, "bin-api");
  assert.equal(adapter.sendsDataExternally, true);
  assert.equal(adapter.attribution, BIN_ATTRIBUTION);
  assert.match(BIN_ATTRIBUTION, /Árnastofnun/);
  assert.match(BIN_ATTRIBUTION, /CC BY-SA 4\.0/);

  const res = await adapter.run(tokenize("Hesturinn hleypur."), { diagnostics: [] });
  assert.deepEqual(res.diagnostics, []);
  assert.deepEqual(res.enrichments, []);
  assert.equal(called, 0);
});

test("opt-in BÍN helper parses JSON, applies LRU cache, concurrency cap, attribution and error handling", async () => {
  let calls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const urls = [];

  const mockFetch = async (url) => {
    calls++;
    inFlight++;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    urls.push(String(url));
    await new Promise((r) => setTimeout(r, 10));
    inFlight--;

    if (String(url).includes("villa")) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    if (String(url).includes("ekkitil")) {
      return { ok: true, status: 200, json: async () => [] };
    }
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          ord: "bókun",
          ofl: "no",
          kyn: "kvk",
          bmyndir: [
            { g: "NFET", b: "bókun" },
            { g: "ÞFET", b: "bókun" },
            { g: "ÞGFET", b: "bókun" },
            { g: "EFET", b: "bókunar" },
            { g: "NFETgr", b: "bókunin" },
            { g: "NFFT", b: "bókanir" },
          ],
        },
      ],
    };
  };

  const adapter = createBinApiAdapter({
    allowExternalData: true,
    fetchImpl: mockFetch,
    maxEntries: 2,
    maxConcurrency: 2,
    ttlMs: 60_000,
  });

  const first = await adapter.lookupWord("bókun");
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(first.attribution, BIN_ATTRIBUTION);
  assert.equal(first.entries.length, 1);
  assert.equal(first.entries[0].lemma, "bókun");
  assert.equal(first.entries[0].gender, "kvk");
  assert.equal(first.entries[0].forms.sgIndef.ef, "bókunar");
  assert.equal(first.entries[0].forms.sgDef.nf, "bókunin");
  assert.equal(urls[0], `${BIN_API_BASE}${encodeURIComponent("bókun")}`);

  // Cache hit avoids second fetch
  const second = await adapter.lookupWord("bókun");
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  // Concurrency cap <= 2 and LRU eviction at maxEntries=2
  const [a, b, c] = await Promise.all([
    adapter.lookupWord("orð1"),
    adapter.lookupWord("orð2"),
    adapter.lookupWord("ekkitil"),
  ]);
  assert.ok(maxInFlight <= 2, `concurrency exceeded 2: ${maxInFlight}`);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(c.ok, true);
  assert.equal(c.entries.length, 0);

  // HTTP 503 fails gracefully without throwing
  const errRes = await adapter.lookupWord("villa");
  assert.equal(errRes.ok, false);
  assert.match(errRes.error, /503/);
});

test("CompanyGlossaryAdapter works offline with preferredTerms, names and allowedCompounds", async () => {
  const glossary = createGlossaryAdapter({
    names: [{ name: "North Bay", invariant: true }],
    allowedCompounds: ["bókunarbreytingavirkni"],
    preferredTerms: [
      { wrong: "spjallmenni", right: "aðstoðarmaður", why: "Company style prefers aðstoðarmaður." },
    ],
  });
  assert.equal(glossary.sendsDataExternally, false);
  assert.equal(glossary.allowedCompounds.has("bókunarbreytingavirkni"), true);

  const doc = tokenize("Okkar spjallmenni svarar gestum frá North Bay.");
  const res = await glossary.run(doc, { diagnostics: [] });
  assert.equal(res.diagnostics.length, 1);
  assert.equal(res.diagnostics[0].source, "glossary");
  assert.equal(res.diagnostics[0].match, "spjallmenni");
  assert.equal(res.diagnostics[0].suggest, "aðstoðarmaður");
});

test("BÍN adapter filters known words locally, respects maxLookupsPerDoc cap and surfaces HTTP 503 failures", async () => {
  const seenWords = [];
  const mockFetch = async (url) => {
    const word = decodeURIComponent(String(url).slice(BIN_API_BASE.length));
    seenWords.push(word);
    return { ok: true, status: 200, json: async () => [] };
  };
  const known = new Set(["þekkt", "herbergi", "gestum", "bókun"]);
  const adapter = createBinApiAdapter({
    allowExternalData: true,
    fetchImpl: mockFetch,
    maxLookupsPerDoc: 3,
    maxCacheEntries: 10,
    cacheTtlMs: 60_000,
    knownLookup: (w) => known.has(w.toLowerCase()),
  });
  assert.equal(typeof adapter.lookup, "function");
  assert.equal(adapter.lookup, adapter.lookupWord);

  const doc = tokenize("Þekkt herbergi gestum bókun skíðabrekka gufubaðsferð jökulhlaup hraunbreiða fossgljúfur.");
  const runRes = await adapter.run(doc, { diagnostics: [] });
  assert.equal(runRes.ok, true);
  assert.deepEqual(seenWords, ["skíðabrekka", "gufubaðsferð", "jökulhlaup"]);
  assert.equal(runRes.stats.attempted, 3);
  assert.equal(runRes.stats.failed, 0);

  // HTTP 503 failure MUST yield ok: false with error details (not ok: true).
  const failAdapter = createBinApiAdapter({
    allowExternalData: true,
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    maxLookupsPerDoc: 4,
  });
  const failRun = await failAdapter.run(tokenize("Gufubaðsferð skíðabrekka."), { diagnostics: [] });
  assert.equal(failRun.ok, false);
  assert.match(failRun.error, /503/);
  assert.equal(failRun.stats.failed, 2);
});

test("BÍN adapter enforces maxLookupsPerDoc: 0 before pushing and cancels queued fetches on abort at concurrency 2", async () => {
  // 1. maxLookupsPerDoc: 0 must send zero requests.
  const zeroSeen = [];
  const zeroAdapter = createBinApiAdapter({
    allowExternalData: true,
    maxLookupsPerDoc: 0,
    fetchImpl: async (url) => {
      zeroSeen.push(decodeURIComponent(String(url).slice(BIN_API_BASE.length)));
      return { ok: true, status: 200, json: async () => [] };
    },
  });
  const zeroRun = await zeroAdapter.run(tokenize("skíðabrekka jökulhlaup."), { diagnostics: [] });
  assert.equal(zeroRun.ok, true);
  assert.equal(zeroRun.stats.attempted, 0);
  assert.deepEqual(zeroSeen, []);

  // 2. Abort mid-run at concurrency 2 cancels queued words so they never invoke fetch.
  const started = [];
  const signals = [];
  const controller = new AbortController();
  const slowFetch = async (url, init) => {
    const word = decodeURIComponent(String(url).slice(BIN_API_BASE.length));
    started.push(word);
    signals.push(init?.signal ?? null);
    await new Promise((r) => setTimeout(r, 80));
    return { ok: true, status: 200, json: async () => [] };
  };
  const cancelAdapter = createBinApiAdapter({
    allowExternalData: true,
    fetchImpl: slowFetch,
    maxConcurrency: 2,
    maxLookupsPerDoc: 8,
  });
  const runPromise = cancelAdapter.run(
    tokenize("skíðabrekka jökulhlaup hraunbreiða fossgljúfur."),
    { diagnostics: [] },
    controller.signal,
  );
  await new Promise((r) => setTimeout(r, 30));
  controller.abort(new Error("switched off"));
  await runPromise;
  await new Promise((r) => setTimeout(r, 120));

  assert.deepEqual(started, ["skíðabrekka", "jökulhlaup"]);
  assert.equal(signals.length, 2);
  assert.ok(signals.every((s) => s?.aborted === true), "in-flight fetch signals must be aborted on cancel");
});

test("BÍN adapter masks key=value tokens and ambiguous inline HTML attribute snippets independently of prose heuristics", async () => {
  const seen = [];
  const adapter = createBinApiAdapter({
    allowExternalData: true,
    maxLookupsPerDoc: 10,
    fetchImpl: async (url) => {
      seen.push(decodeURIComponent(String(url).slice(BIN_API_BASE.length)));
      return { ok: true, status: 200, json: async () => [] };
    },
  });

  // Ambiguous non-standard inline attribute snippet (including Unicode custom elements) must not leak to BÍN.
  await adapter.run(tokenize("Texti<p custom secret=bláfjallavatn>Þessvegna kjölurfjall", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti", "Þessvegna", "kjölurfjall"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Texti<is-þing custom secret=bláfjallavatn>Þessvegna kjölurfjall", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti", "Þessvegna", "kjölurfjall"]);

  // Incomplete ambiguous non-standard inline attribute snippet at EOF must not leak to BÍN.
  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Texti<p custom secret=bláfjallavatn", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti"]);

  // Ambiguous non-standard inline attribute snippet with space-padded punctuated values (complete and EOF).
  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Texti<p custom secret= bláfjöll!>Þessvegna dalalæða", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti", "Þessvegna", "dalalæða"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Texti<p custom secret= fjallakofi!", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti"]);

  // Standalone quoted, multi-word, underscore, space-padded and punctuated assignments never leak to BÍN.
  const tokAttr = "tok" + "en";
  seen.length = 0;
  adapter.clearCache();
  await adapter.run(
    tokenize(`Texti ${tokAttr}="laxafoss" ${tokAttr}=bleikja_jökulsárlón ${tokAttr}=skjaldbreið`, { format: "html" }),
    { diagnostics: [] },
  );
  assert.deepEqual(seen, ["Texti"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(
    tokenize(`Texti ${tokAttr}="laxafoss hraunfossar" opt='bláfjallavatn' flag= bláfjöll! kaldbaksnes`, { format: "html" }),
    { diagnostics: [] },
  );
  assert.deepEqual(seen, ["Texti", "kaldbaksnes"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize(`Texti ${tokAttr}="laxafoss hraunfossar`, { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Texti"]);

  // Trailing-dot custom element with Unicode flag and quoted/unquoted title (before and after title).
  for (const [src, exp] of [
    ['Texti<x-1. sérmerkt title="Þessvegna" />Þessvegna dalalæða', ["Texti", "Þessvegna", "dalalæða"]],
    ['Texti<x-1. sérmerkt title="Þessvegna">Þessvegna dalalæða', ["Texti", "Þessvegna", "dalalæða"]],
    ['Texti<x-1. sérmerkt title="Þessvegna"', ["Texti"]],
    ["Texti<x-1. title=Þessvegna sérmerkt>Þessvegna dalalæða", ["Texti", "Þessvegna", "dalalæða"]],
    ["Texti<x-1. title=Þessvegna sérmerkt", ["Texti"]],
    ['a<x-1. title="Þessvegna" sérmerkt>Þessvegna dalalæða', ["Þessvegna", "dalalæða"]],
    ["Texti<p title=Þessvegna sérmerkt>Þessvegna dalalæða", ["Texti", "Þessvegna", "dalalæða"]],
  ]) {
    seen.length = 0;
    adapter.clearCache();
    await adapter.run(tokenize(src, { format: "html" }), { diagnostics: [] });
    assert.deepEqual(seen, exp, `must hide custom tag attrs in: ${src}`);
  }

  // Escaped quotes, escaped backslash before quote, Icelandic quotes, newline/whitespace around '=', and comma/semicolon-chained assignments.
  for (const [src, exp] of [
    [`Texti ${tokAttr}="laxafoss\\" fjallaskjól" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti ${tokAttr}="laxafoss\\\\" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti ${tokAttr}='laxafoss\\' fjallakofi' ströndin`, ["Texti", "ströndin"]],
    [`Texti ${tokAttr}=„laxafoss fjallakofi“ ströndin`, ["Texti", "ströndin"]],
    [`Texti ${tokAttr}=„laxafoss\\“ fjallakofi“ ströndin`, ["Texti", "ströndin"]],
    [`Texti ${tokAttr}=\n"jökulheimar" hraunfossar`, ["Texti", "hraunfossar"]],
    [`Texti ${tokAttr} =\r\n  „jökulheimar fjallaskjól“ hraunfossar`, ["Texti", "hraunfossar"]],
    [`Texti „lykill“=„laxafoss fjallakofi“ ströndin`, ["Texti", "ströndin"]],
    [`Texti a=1,${tokAttr}="laxafoss fjallaskjól" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti a=1,${tokAttr} = "laxafoss fjallaskjól" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti a=1,${tokAttr}=foo-fjallaskjól kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti a=1;${tokAttr}="laxafoss fjallaskjól" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti a=1&${tokAttr}="laxafoss fjallaskjól" kaldbaksnes`, ["Texti", "kaldbaksnes"]],
    [`Texti a=1,„lykill“=„laxafoss fjallakofi“ ströndin`, ["Texti", "ströndin"]],
    [`Texti a=1,b=2,${tokAttr}="jökulheimar" hraunfossar`, ["Texti", "hraunfossar"]],
  ]) {
    seen.length = 0;
    adapter.clearCache();
    await adapter.run(tokenize(src, { format: "html" }), { diagnostics: [] });
    assert.deepEqual(seen, exp, `must hide assignment value in: ${src}`);
  }

  // Standalone key=value words must not be sent to BÍN while ordinary Icelandic prose after arithmetic still runs.
  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Ef a<b-1. Afhverju er ID=1? Skoðaðu kjölurfjall token=reykjanesskagi.", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Afhverju", "Skoðaðu", "kjölurfjall"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Ef a<b og Afhverju er ID=abc? Skoðaðu kjölurfjall.", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Afhverju", "Skoðaðu", "kjölurfjall"]);

  seen.length = 0;
  adapter.clearCache();
  await adapter.run(tokenize("Ef a<b-vara. Afhverju er id=abc og c>d. kjölurfjall", { format: "html" }), { diagnostics: [] });
  assert.deepEqual(seen, ["Afhverju", "kjölurfjall"]);

  // Linear-time scaling on repeated incomplete '<a', '=' and escaped/Icelandic quote/comma-chained snippets in BÍN privacy filter.
  const hugeDoc = tokenize(
    "<a '".repeat(4000) +
      "<a x=1 ".repeat(4000) +
      'a="x '.repeat(2000) +
      'a="x\\" '.repeat(1000) +
      "a=„x ".repeat(1000) +
      "a=\n".repeat(2000) +
      "a=1,b=".repeat(2000),
    { format: "html" },
  );
  const t0 = performance.now();
  await adapter.run(hugeDoc, { diagnostics: [] });
  assert.ok(performance.now() - t0 < 250, "BÍN privacy filter must stay linear on repeated incomplete '<a' snippets");
});
