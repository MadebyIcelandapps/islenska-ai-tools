import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import * as barrel from "../src/index.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("runtime shapes of every Engine v2 exported API match published TypeScript declarations", async () => {
  // 1. tokenize & maskDocument & offsetToLineCol & scanHtmlTokens
  const htmlSpans = barrel.scanHtmlTokens("<p>Halló</p>");
  assert.ok(Array.isArray(htmlSpans) && htmlSpans.length === 2);
  assert.equal(htmlSpans[0].kind, "html-tag");
  const masked = barrel.maskDocument("<p>Halló</p>", { fileName: "a.html" });
  assert.equal(typeof masked.maskedText, "string");
  assert.ok(Array.isArray(masked.maskedSpans));
  assert.equal(masked.format, "html");

  const doc = barrel.tokenize("Mig finnst þetta gott.");
  assert.equal(typeof doc.maskedText, "string");
  assert.ok(Array.isArray(doc.maskedSpans));
  assert.ok(Array.isArray(doc.paragraphs));
  assert.equal(typeof doc.offsetToLineCol(0).col, "number");
  assert.equal(typeof barrel.offsetToLineCol(doc.lineStarts, 0).col, "number");

  // 2. declension-v2
  const infl = barrel.inflectNoun({ name: "bíll", pattern: "sterkt-kk-ll", extra: { datNoI: true } });
  assert.equal(infl.lemma, "bíll");
  assert.equal(infl.gender, "kk");
  assert.equal(infl.sgDef.þgf, "bílnum");
  assert.equal(barrel.attachDefinite("húsi", "hk", "sg", "þgf"), "húsinu");

  const res = barrel.defaultResources();
  const headIndex = res.headIndex;
  assert.ok(headIndex.exactMap instanceof Map);
  assert.ok(headIndex.suffixMap instanceof Map);
  assert.ok(headIndex.byLemma instanceof Map);
  assert.ok(headIndex.stopList instanceof Set);
  assert.equal(typeof headIndex.maxSuffixLen, "number");

  const resolved = barrel.resolveCompoundHead("bókunarkerfinu", headIndex);
  assert.equal(resolved.surface, "bókunarkerfinu");
  assert.equal(resolved.number, "sg");
  assert.ok(Array.isArray(resolved.cases));
  assert.equal(typeof resolved.confidence, "number");

  const nounAn = barrel.analyzeNoun("bókunarkerfinu", { headIndex });
  assert.ok(Array.isArray(nounAn) && nounAn.length > 0);
  assert.equal(nounAn[0].number, "sg");

  // 3. numerals
  const numForms = barrel.inflectNumeral(2, "kvk", "nf");
  assert.ok(Array.isArray(numForms));
  assert.deepEqual(numForms, ["tvær"]);
  const countableIndex = res.countableIndex;
  assert.ok(countableIndex.bySurface instanceof Map);
  assert.ok(countableIndex.byLemma instanceof Map);
  assert.ok(countableIndex.timeNouns instanceof Set);
  assert.ok(countableIndex.pluraliaTantum instanceof Set);

  const numHits = barrel.checkNumerals("Það kostar tvo krónur.", { countableIndex, headIndex });
  assert.ok(Array.isArray(numHits) && numHits.length === 1);
  assert.equal(typeof numHits[0].ruleId, "string");
  assert.equal(typeof numHits[0].col, "number");
  assert.equal(typeof numHits[0].safeToAutoFix, "boolean");

  // 4. syntax & cohesion
  const synHits = barrel.checkSyntax(doc, { headIndex, frames: res.syntaxFrames });
  assert.ok(Array.isArray(synHits) && synHits.length === 1);
  assert.equal(synHits[0].module, "syntax");

  const cohHits = barrel.checkCohesion("Við notum bókunar kerfi.", { headIndex, splitData: res.splitData });
  assert.ok(Array.isArray(cohHits) && cohHits.length === 1);
  assert.equal(cohHits[0].module, "cohesion");

  // 5. numbers (validateLocaleNumbers uses { lang }, validateKennitala returns ONE object)
  const locHits = barrel.validateLocaleNumbers("Verð ISK 24900 og 3,5%.", { lang: "is" });
  assert.ok(Array.isArray(locHits) && locHits.length === 1);
  assert.equal(locHits[0].ruleId, "numbers/isk-format");

  const kt = barrel.validateKennitala(["000000", "0000"].join("-"));
  assert.equal(Array.isArray(kt), false);
  assert.equal(typeof kt.valid, "boolean");
  assert.equal(typeof kt.masked, "string");

  // 6. language (detectAsciiIcelandic returns ONE object; foreignSentences carries start/end)
  const ascii = barrel.detectAsciiIcelandic("Get eg bokad ferd a morgun?");
  assert.equal(Array.isArray(ascii), false);
  assert.equal(typeof ascii.isAsciiIcelandic, "boolean");
  assert.equal(typeof ascii.score, "number");
  assert.ok(Array.isArray(ascii.cueWords));

  const foreign = barrel.foreignSentences("Góðan daginn. Parking is free outside.", "is");
  assert.equal(foreign.length, 1);
  assert.equal(typeof foreign[0].start, "number");
  assert.equal(typeof foreign[0].end, "number");

  // 7. readability (explanations are structured objects)
  const report = barrel.scoreReadability("Góðan daginn. Verðið er gott.");
  assert.equal(typeof report.overallScore, "number");
  assert.ok(Array.isArray(report.explanations));

  // 8. bin-api & pipeline
  const known = barrel.createKnownWordChecker(res);
  assert.equal(typeof known, "function");
  assert.equal(known("herbergi"), true);

  const bin = barrel.createBinApiAdapter({
    allowExternalData: false,
    maxCacheEntries: 10,
    cacheTtlMs: 1000,
    maxLookupsPerDoc: 4,
    knownLookup: known,
  });
  assert.equal(typeof bin.lookupWord, "function");
  assert.equal(typeof bin.lookup, "function");
  assert.equal(bin.enabled, false);
  const binRes = await bin.lookupWord("hestur");
  assert.equal(binRes.ok, false);
  assert.equal(binRes.disabled, true);

  // 9. bench-v2, bench-cost, bench-runner
  assert.equal(typeof barrel.canonicalJson({ a: 1 }), "string");
  assert.equal(Array.isArray(barrel.extractTypedSpans("2,900 ISK", { lang: "en" })), true);
  assert.equal(typeof barrel.countWordsUnicode("Góðan daginn."), "number");
  assert.equal(typeof barrel.BENCH_ADAPTERS.openai.render, "function");

  // 10. site-check runtime shape & cross-file .d.ts import symbol check
  const siteSec = barrel.extractSiteSections('<html lang="is"><head><title>Próf</title></head><body><p>Hreinn texti hér.</p></body></html>');
  assert.equal(siteSec.isHtml, true);
  assert.equal(siteSec.htmlLang, "is");
  const siteAudit = barrel.auditSiteHtml('<html lang="is"><body><p>Vilt þú bóka herbergi?</p></body></html>', { resources: res });
  assert.equal(typeof siteAudit.score, "number");
  assert.ok(Array.isArray(siteAudit.sections));

  // Verify every `import type { A, B } from "./x.js"` in types/*.d.ts resolves to an exported symbol in types/x.d.ts
  const typesDir = path.join(ROOT, "types");
  const exportedByFile = new Map();
  for (const f of fs.readdirSync(typesDir).filter((n) => n.endsWith(".d.ts"))) {
    const body = fs.readFileSync(path.join(typesDir, f), "utf8");
    const syms = new Set();
    for (const m of body.matchAll(/^export\s+(?:declare\s+)?(?:type|interface|const|let|var|function|class|enum)\s+([A-Za-z0-9_$]+)/gm)) {
      syms.add(m[1]);
    }
    exportedByFile.set(f, syms);
  }
  for (const f of fs.readdirSync(typesDir).filter((n) => n.endsWith(".d.ts"))) {
    const body = fs.readFileSync(path.join(typesDir, f), "utf8");
    for (const m of body.matchAll(/^import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']\.\/([^"']+)\.js["'];?/gm)) {
      const targetFile = `${m[2]}.d.ts`;
      const targetSyms = exportedByFile.get(targetFile);
      assert.ok(targetSyms, `types/${f} imports from missing ${targetFile}`);
      for (const rawSym of m[1].split(",")) {
        const sym = rawSym.trim().replace(/\s+as\s+.+$/, "").trim();
        if (sym) {
          assert.ok(targetSyms.has(sym), `types/${f} imports missing symbol "${sym}" from types/${targetFile}`);
        }
      }
    }
  }
});

test("strict TypeScript consumer compiles cleanly against published types/*.d.ts when tsc is available", () => {
  const tscCandidates = [
    process.env.TSC_BIN,
    path.join(ROOT, "node_modules", ".bin", "tsc"),
  ].filter(Boolean);
  let tscBin = tscCandidates.find((p) => fs.existsSync(p));
  if (!tscBin) {
    const probe = spawnSync("tsc", ["--version"], { encoding: "utf8" });
    if (probe.status === 0) tscBin = "tsc";
  }
  if (!tscBin) return; // keep zero-dependency npm install green when tsc is absent

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-tsc-check-"));
  try {
    const consumerTs = path.join(tmp, "consumer.ts");
    const relTypes = path.relative(tmp, path.join(ROOT, "types")).replaceAll("\\", "/");
    fs.writeFileSync(
      consumerTs,
      [
        `import type { AnalysisResult, BinApiAdapter, EngineDiagnostic, HtmlTokenSpan, KennitalaValidation } from "${relTypes}/index.js";`,
        `import {`,
        `  analyze, analyzeWithBridges, createKnownWordChecker, defaultResources,`,
        `  tokenize, maskDocument, offsetToLineCol, scanHtmlTokens,`,
        `  inflectNoun, attachDefinite, buildHeadIndex, resolveCompoundHead, analyzeNoun,`,
        `  inflectNumeral, buildCountableIndex, checkNumerals,`,
        `  checkSyntax, checkCohesion, scoreReadability,`,
        `  validateLocaleNumbers, validateKennitala, detectAsciiIcelandic, foreignSentences,`,
        `  createBinApiAdapter, lookupBinWord, createGlossaryAdapter,`,
        `  canonicalJson, extractTypedSpans, extractPlaceholders, gradeCaseV2, verifyDatasetLock,`,
        `  countWordsUnicode, computeTokenMetrics, estimateRunCost,`,
        `  BENCH_ADAPTERS, TOKEN_PROBE_INSTRUCTION, dryRunBenchV2, runBenchV2,`,
        `  auditSiteHtml, decodeHtmlEntities, extractSiteSections, fetchSiteHtml, validatePublicSiteUrl,`,
        `} from "${relTypes}/index.js";`,
        ``,
        `const doc = tokenize("Mig finnst þetta gott.", { format: "plain", maskEmailQuotes: true });`,
        `const lc = offsetToLineCol(doc.lineStarts, 0);`,
        `const colNum: number = lc.col;`,
        `const htmlSpans: HtmlTokenSpan[] = scanHtmlTokens("<p>x</p>");`,
        `const md = maskDocument("<p>x</p>", { fileName: "a.html" });`,
        `const maskedLen: number = md.maskedText.length + md.maskedSpans.length + htmlSpans.length;`,
        `const infl = inflectNoun({ name: "bíll", pattern: "sterkt-kk-ll", extra: { datNoI: true } });`,
        `const defStr: string = attachDefinite("bíl", "kk", "sg", "þgf");`,
        `const hi = buildHeadIndex({ heads: [["kerfi", "hk", "sterkt-hk-i"]], stopList: [] });`,
        `const resolved = resolveCompoundHead("bókunarkerfinu", hi);`,
        `const analyzed = analyzeNoun("bókunarkerfinu", { headIndex: hi });`,
        `const numForms: string[] = inflectNumeral(2, "kvk", "nf");`,
        `const ci = buildCountableIndex({ nouns: [["króna", "kvk", "veikt-kvk-a"]] }, hi);`,
        `const numDiags: EngineDiagnostic[] = checkNumerals(doc, { countableIndex: ci, headIndex: hi });`,
        `const synDiags: EngineDiagnostic[] = checkSyntax(doc, { headIndex: hi });`,
        `const cohDiags: EngineDiagnostic[] = checkCohesion(doc, { headIndex: hi });`,
        `const read = scoreReadability(doc, synDiags, { profile: "objective" });`,
        `const expMetric: string = read.explanations[0]?.metric ?? "";`,
        `const locHits = validateLocaleNumbers("ISK 24900", { lang: "is" });`,
        `const kt: KennitalaValidation = validateKennitala(["000000", "0000"].join("-"));`,
        `const ascii = detectAsciiIcelandic("Get eg bokad?");`,
        `const asciiFlag: boolean = ascii.isAsciiIcelandic;`,
        `const fHits = foreignSentences("Hello there world.", "is");`,
        `const fStart: number = fHits[0]?.start ?? 0;`,
        `const known = createKnownWordChecker(defaultResources());`,
        `const bin: BinApiAdapter = createBinApiAdapter({ allowExternalData: false, maxLookupsPerDoc: 8, maxCacheEntries: 50, cacheTtlMs: 1000, knownLookup: known });`,
        `const gloss = createGlossaryAdapter({ preferredTerms: [{ wrong: "a", right: "b" }] });`,
        `const res: AnalysisResult = analyze("Góðan daginn.", { profile: "objective", presets: ["plain"] });`,
        `const benchSpans = extractTypedSpans("2,900 ISK", { lang: "en" });`,
        `const benchPh = extractPlaceholders("Hello {name}");`,
        `const benchWc = countWordsUnicode("Góðan daginn");`,
        `const benchPlan = dryRunBenchV2([], [], { budgetCapUSD: 20, fxSource: "cb.is", retryBuffer: 1.15, models: [{ id: "m", provider: "openrouter", route: "openai", inputPerMillionUsd: 1, outputPerMillionUsd: 2 }] });`,
        `const benchProbeReq = BENCH_ADAPTERS.openai.renderTokenProbe("x", { model: "m" });`,
        `const benchRunPromise = runBenchV2([], [], { dryRun: true, fxSource: "cb.is", retryBuffer: 1.15, pricingDate: "2026-12-20", models: [{ id: "m", provider: "openai", inputPerMillionUsd: 1, outputPerMillionUsd: 2 }] });`,
        `void [canonicalJson, gradeCaseV2, verifyDatasetLock, computeTokenMetrics, estimateRunCost, BENCH_ADAPTERS, TOKEN_PROBE_INSTRUCTION, benchSpans, benchPh, benchWc, benchPlan, benchProbeReq, benchRunPromise];`,
        `const siteSec = extractSiteSections("<html lang=\\"is\\"><body><p>Halló.</p></body></html>");`,
        `const siteDec: string = decodeHtmlEntities("A&amp;B");`,
        `const siteUrl = validatePublicSiteUrl("https://example.com/");`,
        `const siteRep = auditSiteHtml("<html lang=\\"is\\"><body><p>Halló.</p></body></html>", { resources: defaultResources() });`,
        `void [siteSec, siteDec, siteUrl, siteRep, fetchSiteHtml];`,
        `async function runCheck() {`,
        `  const ac = new AbortController();`,
        `  const r1 = await bin.lookupWord("hestur", ac.signal);`,
        `  const r2 = await bin.lookup("hestur", ac.signal);`,
        `  const r3 = await lookupBinWord("hestur", { allowExternalData: false, signal: ac.signal });`,
        `  const r4 = await analyzeWithBridges("Góðan daginn.", {}, [bin, gloss], { allowExternalData: false, timeoutMs: 500, signal: ac.signal });`,
        `  return [colNum, maskedLen, infl.lemma, defStr, resolved?.lemma, analyzed.length, numForms.length, numDiags.length, cohDiags.length, expMetric, locHits.length, kt.valid, asciiFlag, fStart, r1.ok, r1.aborted, r2.ok, r3.ok, r4.bridgeStatus[0]?.aborted];`,
        `}`,
        `void runCheck;`,
      ].join("\n"),
      "utf8",
    );
    const res = spawnSync(
      tscBin,
      ["--noEmit", "--strict", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2022", "--skipLibCheck", consumerTs],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.ifError(res.error);
    assert.equal(res.status, 0, `tsc --noEmit failed:\n${res.stdout}\n${res.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
