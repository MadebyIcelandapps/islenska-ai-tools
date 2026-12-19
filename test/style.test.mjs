import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkStyle, rewriteStyle, loadRules, compileRule, validateRules } from "../src/style.mjs";

// Every rule proves itself: its bad examples hit it, its good examples hit nothing.
for (const lang of ["is", "en"]) {
  const rules = loadRules(lang);
  for (const rule of rules) {
    test(`${lang}/${rule.id}: has a reason and examples both ways`, () => {
      assert.ok(rule.why.length > 20);
      assert.ok(rule.examples?.bad?.length, "needs a bad example");
      assert.ok(rule.examples?.good?.length, "needs a good example");
    });
    for (const bad of rule.examples?.bad ?? []) {
      test(`${lang}/${rule.id} catches: ${bad}`, () => {
        const hits = checkStyle(bad, { rules, scope: "product" }).filter((h) => h.rule === rule.id);
        assert.ok(hits.length > 0, `no hit for ${bad}`);
        if (rule.id !== "exclaim-double") {
          for (const h of hits) {
            assert.ok(!/^[\s.!?]/.test(h.match), `${lang}/${rule.id} match starts with whitespace or sentence punctuation: ${JSON.stringify(h.match)}`);
          }
        }
      });
    }
    for (const good of rule.examples?.good ?? []) {
      test(`${lang}/${rule.id} allows: ${good}`, () => {
        assert.deepEqual(checkStyle(good, { rules, scope: "product" }), []);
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

test("product rules only run in product scope", () => {
  const text = "Móttaka fyrir lítil fyrirtæki.";
  assert.deepEqual(checkStyle(text), []);
  assert.equal(checkStyle(text, { scope: "product" })[0].rule, "litil");
});

test("the allow marker keeps the AI notice line and nothing else", () => {
  const text = "Þetta er gervigreind. [ai-disclosure]\nGervigreindarmóttaka fyrir þig.";
  const hits = checkStyle(text, { scope: "product" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
});

test("addresses are never flagged", () => {
  assert.deepEqual(checkStyle("Sjá https://example.com/smíði og smíði@example.com", { scope: "product" }), []);
});

test("HTML is read as a visitor sees it", () => {
  const html = '<style>.smíði{}</style><p class="skrunaðu">Gert á Íslandi</p><!-- smíðað -->';
  assert.deepEqual(checkStyle(html, { fileName: "x.html", scope: "product" }), []);
  assert.equal(checkStyle("<p>Smíðað á Íslandi</p>", { fileName: "x.html" })[0].rule, "smid");
});

test("hits carry line, column and a reason", () => {
  const [hit] = checkStyle("Halló.\nVerð: 24.900 kr án vsk.");
  assert.equal(hit.rule, "vsk");
  assert.equal(hit.line, 2);
  assert.equal(hit.column, 20);
  assert.match(hit.why, /price/);
});

test("checkStyle deduplicates identical hits across shared IS and EN rule IDs", () => {
  const both = loadRules(["is", "en"]);
  const dashHits = checkStyle("Verð — 24.900 kr.", { rules: both }).filter((h) => h.rule === "long-dash");
  assert.equal(dashHits.length, 1);
  const pilotHits = checkStyle("Join the pilot.", { rules: both, scope: "product" }).filter((h) => h.rule === "pilot");
  assert.equal(pilotHits.length, 1);

  const dupRules = [
    { id: "dup", why: "Warning rule for testing.", pattern: "foo", severity: "warning" },
    { id: "dup", why: "Error rule for testing.", pattern: "foo", severity: "error" },
  ];
  const merged = checkStyle("foo", { rules: dupRules });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].severity, "error");
});

test("lang auto catches language-neutral punctuation on short and unknown lines once", () => {
  const both = loadRules(["is", "en"]);
  const isRules = loadRules("is");
  assert.equal(checkStyle("Kaffi — 600 kr.", { rules: both, lang: "auto" }).filter((h) => h.rule === "long-dash").length, 1);
  assert.equal(checkStyle("Hello — world", { rules: both, lang: "auto" }).filter((h) => h.rule === "long-dash").length, 1);
  assert.equal(checkStyle("Velkomin!!", { rules: isRules, lang: "auto" }).filter((h) => h.rule === "exclaim-double").length, 1);
});

test("rewriteStyle swaps words, keeps capitals and leaves the rest byte for byte", () => {
  assert.equal(rewriteStyle("Skrunaðu niður. Þetta er smíðað hér."), "Sjáðu neðar. Þetta er gert hér.");
  assert.equal(rewriteStyle("SMÍÐAÐ"), "GERT");
  assert.equal(rewriteStyle("Ekkert að laga hér.\n  Bil  haldast."), "Ekkert að laga hér.\n  Bil  haldast.");
  assert.equal(rewriteStyle("Sjá example.com/smíði"), "Sjá example.com/smíði");
});

test("rewriteStyle agrees with checkStyle on pattern, allowMarker, HTML fileName and lang auto", () => {
  assert.equal(rewriteStyle("Það vilt þú ekki."), "Það vilt þú ekki.");
  assert.equal(rewriteStyle("Vilt þú bóka herbergi?"), "Viltu bóka herbergi?");
  assert.equal(
    rewriteStyle('<style>.smíði{}</style><p class="skrunaðu">Skrunaðu niður.</p><!-- smíðað -->', { fileName: "page.html" }),
    '<style>.smíði{}</style><p class="skrunaðu">Sjáðu neðar.</p><!-- smíðað -->'
  );
  assert.equal(rewriteStyle("<p>Skrunaðu</p> niður", { fileName: "page.html" }), "<p>Farðu</p> niður");
  const allowRules = [
    { id: "demo", why: "Demo rule with allow marker.", pattern: "{LB}gamalt{RB}", allowMarker: "[keep]", replace: { gamalt: "nýtt" } },
  ];
  assert.equal(rewriteStyle("Gamalt orð. [keep]\nGamalt orð.", { rules: allowRules }), "Gamalt orð. [keep]\nNýtt orð.");
  assert.equal(
    rewriteStyle("Ayer hablé con Anna en la oficina.\nSendu okkur rafpóst.", { lang: "auto" }),
    "Ayer hablé con Anna en la oficina.\nSendu okkur tölvupóst."
  );
  assert.equal(rewriteStyle("Ég vill fara. Mér langar í kaffi."), "Ég vil fara. Mig langar í kaffi.");
  assert.equal(rewriteStyle("Ferðinni er aflýst sökum veðurs. Við erum ætíð hér."), "Ferðinni er aflýst vegna veðurs. Við erum alltaf hér.");
  assert.equal(rewriteStyle("Gistihúsið er í Íslandi. Þessvegna er lokað."), "Gistihúsið er á Íslandi. Þess vegna er lokað.");
  assert.equal(rewriteStyle("Hafðu samband til okkar."), "Hafðu samband við okkur.");
});

test("regex edge cases: slash-gender, bara-ja, would-love-to, month-capital, language-capital, date-order, am-pm, thousands-comma", () => {
  const isRules = loadRules("is");
  assert.deepEqual(checkStyle("Þetta er N/A og Q/A.", { rules: isRules, scope: "product" }), []);
  assert.deepEqual(checkStyle("Þetta er einungis dæmi.", { rules: isRules, scope: "product" }), []);
  assert.ok(checkStyle("Svaraðu „já“ ef þú vilt dæmi.", { rules: isRules }).some((h) => h.rule === "bara-ja"));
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
