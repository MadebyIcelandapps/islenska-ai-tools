import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PRESETS, checkStyle, rewriteStyle, loadPreset, loadRules, compileRule, validateRules } from "../src/style.mjs";

// Every default and opt-in preset rule proves itself: its bad examples hit it, its good examples hit nothing.
for (const source of ["is", ...PRESETS]) {
  const rules = loadRules(source);
  for (const rule of rules) {
    test(`${source}/${rule.id}: has a reason and examples both ways`, () => {
      assert.ok(rule.why.length > 20);
      assert.ok(rule.examples?.bad?.length, "needs a bad example");
      assert.ok(rule.examples?.good?.length, "needs a good example");
    });
    for (const bad of rule.examples?.bad ?? []) {
      test(`${source}/${rule.id} catches: ${bad}`, () => {
        const hits = checkStyle(bad, { rules: [rule], scope: "product" }).filter((h) => h.rule === rule.id);
        assert.ok(hits.length > 0, `no hit for ${bad}`);
        for (const h of hits) {
          assert.equal(/^\s|\s$/.test(h.match), false, `${source}/${rule.id} match has leading or trailing whitespace: ${JSON.stringify(h.match)}`);
          if (rule.id !== "exclaim-double") {
            assert.ok(!/^[\s.!?]/.test(h.match), `${source}/${rule.id} match starts with whitespace or sentence punctuation: ${JSON.stringify(h.match)}`);
          }
        }
      });
    }
    for (const good of rule.examples?.good ?? []) {
      test(`${source}/${rule.id} allows: ${good}`, () => {
        assert.deepEqual(checkStyle(good, { rules: [rule], scope: "product" }), []);
      });
    }
  }
}

test("src/style-core.mjs has zero node:* imports and exports core engine", async () => {
  const corePath = new URL("../src/style-core.mjs", import.meta.url);
  const src = fs.readFileSync(corePath, "utf8");
  assert.equal(/from\s+["']node:|import\s*\(\s*["']node:/.test(src), false, "style-core.mjs must not import node:*");
  const core = await import("../src/style-core.mjs");
  assert.equal(typeof core.validateRules, "function");
  assert.equal(typeof core.compileRule, "function");
  assert.equal(typeof core.checkStyle, "function");
  assert.equal(typeof core.rewriteStyle, "function");
  assert.equal(typeof validateRules, "function");
  const custom = core.validateRules({ rules: [{ id: "t", why: "Testing custom rule length.", pattern: "{LB}foo{RB}", replace: { foo: "bar" } }] });
  assert.equal(core.checkStyle("foo", { rules: custom }).length, 1);
  assert.equal(core.rewriteStyle("Foo", { rules: custom }), "Bar");
});

test("product rules and opt-in presets only run when enabled", () => {
  // Product-scope raw English jargon only fires in product scope.
  const jargonText = "Sjáðu nýtt pricing í dag.";
  assert.deepEqual(checkStyle(jargonText), []);
  assert.equal(checkStyle(jargonText, { scope: "product" })[0].rule, "en-pricing");

  // Opt-in presets are strictly OFF by default.
  assert.deepEqual(checkStyle("Vilt þú bóka herbergi?", { scope: "product" }), []);
  assert.equal(checkStyle("Vilt þú bóka herbergi?", { presets: ["casual"] })[0].rule, "uncontracted-vilt");
  assert.equal(checkStyle("Vilt þú bóka herbergi?", { presets: ["casual"] })[0].severity, "warning");

  assert.deepEqual(checkStyle("Virðingarfyllst, sendu rafpóst.", { scope: "product" }), []);
  const plainHits = checkStyle("Virðingarfyllst, sendu rafpóst.", { presets: ["plain"] });
  assert.ok(plainHits.some((h) => h.rule === "virdingarfyllst" && h.severity === "warning"));
  assert.ok(plainHits.some((h) => h.rule === "rafpostur" && h.severity === "warning"));

  assert.deepEqual(checkStyle("Uppgötvaðu nýja lausn í dag!!", { scope: "product" }), []);
  const noHypeHits = checkStyle("Uppgötvaðu nýja lausn í dag!!", { presets: ["no-hype"], scope: "product" });
  assert.ok(noHypeHits.some((h) => h.rule === "uppgotvadu" && h.severity === "warning"));
  assert.ok(noHypeHits.some((h) => h.rule === "exclaim-double" && h.severity === "warning"));

  assert.throws(() => loadPreset("bogus"), /unknown preset/);
});

test("the allow marker keeps the marked line and nothing else", () => {
  const customRules = [
    {
      id: "custom-marker-demo",
      why: "Demo rule with an explicit allow marker.",
      pattern: "{LB}sérstakt{RB}",
      scope: "product",
      severity: "error",
      allowMarker: "[keep-line]",
    },
  ];
  const text = "Þetta er sérstakt. [keep-line]\nSérstakt dæmi án merkis.";
  const hits = checkStyle(text, { rules: customRules, scope: "product" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
});

test("addresses are never flagged", () => {
  assert.deepEqual(checkStyle("Sjá https://example.com/niðurhala og rafpóstur@example.com", { presets: ["plain"], scope: "product" }), []);
});

test("HTML is read as a visitor sees it", () => {
  const html = '<style>.þessvegna{}</style><p class="innifela">Sendu tölvupóst</p><!-- þessvegna -->';
  assert.deepEqual(checkStyle(html, { fileName: "x.html", scope: "product" }), []);
  assert.equal(checkStyle("<p>Þessvegna er lokað.</p>", { fileName: "x.html" })[0].rule, "thessvegna-joined");
});

test("hits carry line, column and a reason", () => {
  const [hit] = checkStyle("Halló.\nGistihúsið er í Íslandi.");
  assert.equal(hit.rule, "i-islandi");
  assert.equal(hit.line, 2);
  assert.equal(hit.column, 15);
  assert.match(hit.why, /á Íslandi/i);
});

test("loadRules('en') returns empty array and custom house rules load cleanly alongside bundled Icelandic rules", () => {
  assert.deepEqual(loadRules("en"), []);
  const custom = loadRules({
    lang: "en",
    rules: [
      { id: "custom-en-ban", why: "Custom house rule for English copy.", pattern: "{LB}synergy{RB}", severity: "error" },
    ],
  });
  const combined = loadRules(["is", { lang: "en", rules: custom }]);
  assert.equal(checkStyle("Gistihúsið er í Íslandi.", { rules: combined, lang: "auto" })[0].rule, "i-islandi");
  assert.equal(checkStyle("We deliver synergy for teams.", { rules: combined, lang: "auto" })[0].rule, "custom-en-ban");
  assert.deepEqual(checkStyle("We deliver synergy for teams.", { rules: loadRules("is"), lang: "auto" }), []);
});

test("checkStyle deduplicates identical hits across duplicate rule IDs keeping highest severity", () => {
  const dupRules = [
    { id: "dup", why: "Warning rule for testing.", pattern: "foo", severity: "warning" },
    { id: "dup", why: "Error rule for testing.", pattern: "foo", severity: "error" },
  ];
  const merged = checkStyle("foo", { rules: dupRules });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].severity, "error");

  const warnVsInfo = [
    { id: "dup", why: "Info rule for testing.", pattern: "foo", severity: "info" },
    { id: "dup", why: "Warn rule for testing.", pattern: "foo", severity: "warn" },
  ];
  assert.equal(checkStyle("foo", { rules: warnVsInfo })[0].severity, "warn");

  const warnVsError = [
    { id: "dup", why: "Warn rule for testing.", pattern: "foo", severity: "warn" },
    { id: "dup", why: "Error rule for testing.", pattern: "foo", severity: "error" },
  ];
  assert.equal(checkStyle("foo", { rules: warnVsError })[0].severity, "error");
});

test("lang auto catches language-neutral punctuation in no-hype preset on short and unknown lines once", () => {
  const withNoHype = loadRules(["is", "no-hype"]);
  assert.equal(checkStyle("Velkomin!!", { rules: withNoHype, lang: "auto" }).filter((h) => h.rule === "exclaim-double").length, 1);
  assert.equal(checkStyle("OK!!", { rules: withNoHype, lang: "auto" }).filter((h) => h.rule === "exclaim-double").length, 1);
  // Default rules leave "Takk!!" and "OK!!" clean.
  assert.deepEqual(checkStyle("Takk!!", { lang: "auto" }), []);
});

test("rewriteStyle swaps objective fixes, keeps capitals and leaves valid Icelandic untouched", () => {
  assert.equal(rewriteStyle("Hafðu góðan dag! Þessvegna er lokað."), "Eigðu góðan dag! Þess vegna er lokað.");
  assert.equal(rewriteStyle("ÞESSVEGNA"), "ÞESS VEGNA");
  assert.equal(rewriteStyle("Ekkert að laga hér.\n  Bil  haldast."), "Ekkert að laga hér.\n  Bil  haldast.");
  assert.equal(rewriteStyle("Sjá example.com/þessvegna"), "Sjá example.com/þessvegna");
  // Tone and phrasing choices stay unchanged by default AND under warning-only opt-in presets.
  assert.equal(rewriteStyle("Vilt þú bóka herbergi?"), "Vilt þú bóka herbergi?");
  assert.equal(rewriteStyle("Talaðu við okkur á íslensku."), "Talaðu við okkur á íslensku.");
  assert.equal(rewriteStyle("Við sökum hann um þjófnað."), "Við sökum hann um þjófnað.");
  assert.equal(rewriteStyle("Vilt þú bóka herbergi?", { presets: ["casual"] }), "Vilt þú bóka herbergi?");
  assert.equal(rewriteStyle("Sendu okkur rafpóst.", { presets: ["plain"] }), "Sendu okkur rafpóst.");
  assert.equal(rewriteStyle("Talaðu við okkur á íslensku.", { presets: ["plain"] }), "Talaðu við okkur á íslensku.");
  assert.equal(rewriteStyle("Við sökum hann um þjófnað.", { presets: ["plain"] }), "Við sökum hann um þjófnað.");
  // Literal uses never auto-rewrite.
  assert.equal(rewriteStyle("Við notum band til að draga saman pokann."), "Við notum band til að draga saman pokann.");
  assert.equal(rewriteStyle("Límdu inn myndina í albúmið.", { presets: ["plain"] }), "Límdu inn myndina í albúmið.");
});

test("rewriteStyle agrees with checkStyle on pattern, allowMarker, HTML fileName, masked spans and lang auto", () => {
  assert.equal(
    rewriteStyle('<style>.þessvegna{}</style><p class="innifela">Hafðu góðan dag.</p><!-- þessvegna -->', { fileName: "page.html" }),
    '<style>.þessvegna{}</style><p class="innifela">Eigðu góðan dag.</p><!-- þessvegna -->',
  );
  assert.equal(rewriteStyle("<p>Hafðu</p> góðan dag.", { fileName: "page.html" }), "<p>Hafðu</p> góðan dag.");
  // Masked spans (scripts, comments, URLs, inline code, paragraph breaks) are NEVER matched or deleted.
  const maskedCases = [
    ["Hafðu <script>let n=5;</script> góðan dag.", "page.html"],
    ["Hafðu <!-- note --> góðan dag.", "page.html"],
    ["Hafðu https://example.com góðan dag.", undefined],
    ["Hafðu `code` góðan dag.", "doc.md"],
    ["Hafðu\n\ngóðan dag.", undefined],
  ];
  for (const [sample, fileName] of maskedCases) {
    assert.deepEqual(checkStyle(sample, { fileName }), [], `style must not match across masked span: ${sample}`);
    assert.equal(rewriteStyle(sample, { fileName }), sample, `rewriteStyle must preserve masked span: ${sample}`);
  }
  const allowRules = [
    { id: "demo", why: "Demo rule with allow marker.", pattern: "{LB}gamalt{RB}", allowMarker: "[keep]", replace: { gamalt: "nýtt" } },
  ];
  assert.equal(rewriteStyle("Gamalt orð. [keep]\nGamalt orð.", { rules: allowRules }), "Gamalt orð. [keep]\nNýtt orð.");
  assert.equal(
    rewriteStyle("Ayer hablé con Anna en la oficina.\nÞessvegna er lokað.", { lang: "auto" }),
    "Ayer hablé con Anna en la oficina.\nÞess vegna er lokað.",
  );
  assert.equal(rewriteStyle("Ég vill fara. Mér langar í kaffi."), "Ég vil fara. Mig langar í kaffi.");
  assert.equal(rewriteStyle("Gistihúsið er í Íslandi. Þessvegna er lokað."), "Gistihúsið er á Íslandi. Þess vegna er lokað.");
  assert.equal(rewriteStyle("Hafðu samband til okkar."), "Hafðu samband við okkur.");
});

test("med-tilliti-til in plain preset warns without auto-rewriting genitive complements", () => {
  assert.deepEqual(checkStyle("Ferðin breytist með tilliti til veðurs."), []);
  assert.ok(checkStyle("Ferðin breytist með tilliti til veðurs.", { presets: ["plain"] }).some((h) => h.rule === "med-tilliti-til" && h.severity === "warning"));
  assert.equal(rewriteStyle("Ferðin breytist með tilliti til veðurs.", { presets: ["plain"] }), "Ferðin breytist með tilliti til veðurs.");
});

test("rewriteStyle does not collapse newlines across multi-word replace keys", () => {
  assert.equal(rewriteStyle("Hafðu\ngóðan dag."), "Hafðu\ngóðan dag.");
  assert.equal(rewriteStyle("Hafðu  \tgóðan dag."), "Eigðu góðan dag.");
});

test("sentence-start lookbehinds catch HTML, indented lines and non-punctuated line breaks", () => {
  const isRules = loadRules("is");
  const all = loadRules(["is", ...PRESETS]);
  assert.ok(checkStyle("<p>Þú ert velkominn!</p>", { rules: isRules, fileName: "page.html" }).some((h) => h.rule === "youre-welcome"));
  assert.ok(checkStyle("Takk\nÞú ert velkominn!", { rules: isRules }).some((h) => h.rule === "youre-welcome"));
  assert.deepEqual(checkStyle("Góð spurning! Ferðin tekur tvo tíma.", { rules: all }), []);
  assert.deepEqual(checkStyle("<p>Frábær spurning! Ferðin tekur tvo tíma.</p>", { rules: isRules, fileName: "page.html" }), []);
  assert.ok(checkStyle("<p>Frábær spurning! Ferðin tekur tvo tíma.</p>", { rules: all, fileName: "page.html" }).some((h) => h.rule === "great-question" && h.severity === "warning"));
  assert.ok(checkStyle("  Frábær spurning! Ferðin tekur tvo tíma.", { rules: all }).some((h) => h.rule === "great-question" && h.severity === "warning"));
  assert.ok(checkStyle("<p>Hvort sem þú ert með hótel eða gistiheimili, þá svarar Kári.</p>", { rules: all, scope: "product", fileName: "page.html" }).some((h) => h.rule === "whether-you-are"));
  assert.ok(checkStyle("<p>Sé svarið ekki í skránni lætur hann þig vita.</p>", { rules: all, fileName: "page.html" }).some((h) => h.rule === "se-conditional"));
});

test("lang auto masks URLs before language detection in checkStyle and rewriteStyle", () => {
  const isRules = loadRules("is");
  const withUrl = "Þessvegna skoðar þú https://example.com/the-room-and-price-for-you-are-free í dag.";
  assert.ok(checkStyle(withUrl, { rules: isRules, lang: "auto" }).some((h) => h.rule === "thessvegna-joined"));
  assert.equal(
    rewriteStyle(withUrl, { rules: isRules, lang: "auto" }),
    "Þess vegna skoðar þú https://example.com/the-room-and-price-for-you-are-free í dag.",
  );
});

test("lang auto does not treat English 'get' with accented loanwords as Icelandic", () => {
  const isRules = loadRules("is");
  assert.deepEqual(checkStyle("Get 3pm café deal.", { rules: isRules, lang: "auto" }), []);
  assert.deepEqual(checkStyle("Get résumé tips online.", { rules: isRules, lang: "auto" }), []);
});

test("regex edge cases: would-love-to, month-capital, language-capital, date-order, am-pm, thousands-comma", () => {
  const isRules = loadRules("is");
  assert.deepEqual(checkStyle("Þetta er N/A og Q/A.", { rules: isRules, scope: "product" }), []);
  assert.deepEqual(checkStyle("Þetta er einungis dæmi.", { rules: isRules, scope: "product" }), []);
  assert.ok(checkStyle("Við myndum elska að hjálpa þér.", { rules: isRules }).some((h) => h.rule === "would-love-to"));
  assert.ok(checkStyle("Þú myndir elska að koma.", { rules: isRules }).some((h) => h.rule === "would-love-to"));

  assert.deepEqual(checkStyle("Hafðu samband við Ágúst.", { rules: isRules }), []);
  assert.deepEqual(checkStyle("Sendu póst til Ágústu og kveðju frá Ágústi og Ágústssyni.", { rules: isRules }), []);
  assert.ok(checkStyle("Opið í Ágúst.", { rules: isRules }).some((h) => h.rule === "month-capital"));
  assert.ok(checkStyle("Laust 1. Ágúst.", { rules: isRules }).some((h) => h.rule === "month-capital"));
  assert.ok(checkStyle("Laust 3. Desember.", { rules: isRules }).some((h) => h.rule === "month-capital"));

  const langHits = checkStyle("Á Ensku og Þýsku.", { rules: isRules }).filter((h) => h.rule === "language-capital");
  assert.equal(langHits.length, 2);

  assert.deepEqual(checkStyle("Afsláttur í nóvember 50%.", { rules: isRules }), []);
  assert.deepEqual(checkStyle("Afsláttur í nóvember 20%.", { rules: isRules }), []);
  assert.deepEqual(checkStyle("Skýrslan vísar í 100pm og 99pm.", { rules: isRules }), []);
  assert.ok(checkStyle("Verð: 24,900 króna.", { rules: isRules }).some((h) => h.rule === "thousands-comma"));
  assert.ok(checkStyle("Kostar 24,900 krónum meira.", { rules: isRules }).some((h) => h.rule === "thousands-comma"));
});

test("zero-padded hours and days match am-pm and date-order", () => {
  const isRules = loadRules("is");
  assert.ok(checkStyle("Opið 09:00 am.", { rules: isRules }).some((h) => h.rule === "am-pm"));
  assert.ok(checkStyle("Brottför 03pm.", { rules: isRules }).some((h) => h.rule === "am-pm"));
  assert.ok(checkStyle("Laust 03 desember.", { rules: isRules }).some((h) => h.rule === "date-order"));
  assert.ok(checkStyle("Laust desember 03.", { rules: isRules }).some((h) => h.rule === "date-order"));
  assert.deepEqual(checkStyle("Laust 03. desember.", { rules: isRules }), []);
});

test("aeskja in plain preset trims match and language-capital catches u-umlaut forms", () => {
  const isRules = loadRules("is");
  const plain = loadPreset("plain");
  const [aeskjaHit] = checkStyle("Æskir þú frekari upplýsinga?", { rules: plain }).filter((h) => h.rule === "aeskja");
  assert.equal(aeskjaHit.match, "Æskir");
  const [aeskjaEftir] = checkStyle("Þeir æskja eftir upplýsingum.", { rules: plain }).filter((h) => h.rule === "aeskja");
  assert.equal(aeskjaEftir.match, "æskja eftir");
  assert.ok(checkStyle("Leiðsögn á Frönsku.", { rules: isRules }).some((h) => h.rule === "language-capital"));
  assert.equal(checkStyle("Leiðsögn á Dönsku og Frönsku.", { rules: isRules }).filter((h) => h.rule === "language-capital").length, 2);
  assert.ok(checkStyle("Þýtt úr Danskri bók.", { rules: isRules }).some((h) => h.rule === "language-capital"));
});

test("a bad rule file is refused with a reason", () => {
  assert.throws(() => loadRules({ rules: [{ id: "x", pattern: "y" }] }), /needs id, why and pattern/);
  assert.throws(() => loadRules({ rules: [{ id: "x", why: "y", pattern: "z", scope: "web" }] }), /scope/);
});

test("{LB} and {RB} edges work on Icelandic letters where \\b fails", () => {
  const re = compileRule({ id: "t", why: "t", pattern: "{LB}það{RB}" });
  assert.equal("Það er gott.".match(re)?.length, 1);
  assert.equal("Þaðan".match(re), null);
  assert.equal(/\bþað\b/iu.test("Það er gott."), false, "the \\b trap this helper exists for");
});
