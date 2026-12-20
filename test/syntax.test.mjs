import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../src/tokenize.mjs";
import { buildHeadIndex } from "../src/declension-v2.mjs";
import { checkSyntax } from "../src/syntax.mjs";

const headsData = JSON.parse(fs.readFileSync(new URL("../rules/compound-heads.json", import.meta.url), "utf8"));
const frames = JSON.parse(fs.readFileSync(new URL("../rules/syntax-frames.json", import.meta.url), "utf8"));
const headIndex = buildHeadIndex(headsData);

test("src/syntax.mjs has zero node:* imports", () => {
  const src = fs.readFileSync(new URL("../src/syntax.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
});

test("oblique subjects catch acc/dat/nom mistakes across auxiliaries, adverbs and V2 inversion", () => {
  const badCases = [
    ["Mig finnst verðið hátt.", "Mér", "error"],
    ["Ég finnst það mjög gott.", "Mér", "error"],
    ["Ég langar í kaffi.", "Mig", "error"],
    ["Mér langar í kaffi.", "Mig", "error"],
    ["Mér vantar herbergi.", "Mig", "error"],
    ["Ég vantar aðstoð.", "Mig", "error"],
    ["Mér dreymdi fallega ferð.", "Mig", "error"],
    ["Mig líður vel í dag.", "Mér", "error"],
    ["Ég líður vel í dag.", "Mér", "error"],
    ["Mig þykir þetta gott.", "Mér", "error"],
    ["Mig sýnist allt tilbúið.", "Mér", "error"],
    ["Mér minnir að það sé laust.", "Mig", "error"],
    ["Mér grunar að það sé villa.", "Mig", "error"],
    ["Mig býður við þessu.", "Mér", "error"],
    ["Mér hefur alltaf langað að fara.", "Mig", "error"],
    ["Mig hefur oft fundist verðið sanngjarnt.", "Mér", "error"],
    ["Í dag langar mér í kaffi.", "mig", "error"],
    ["Núna finnst mig þetta gott.", "mér", "error"],
    ["Hefur þér alltaf langað til að prófa?", "þig", "error"],
    ["Mér hlakkar til sumarsins.", "Ég hlakka", "error"],
  ];

  for (const [text, expectedRepl, sev] of badCases) {
    const hits = checkSyntax(tokenize(text), { headIndex, frames });
    const ob = hits.filter((h) => h.category === "oblique-subject");
    assert.equal(ob.length, 1, `expected 1 oblique-subject hit on "${text}", got ${JSON.stringify(hits)}`);
    assert.equal(ob[0].severity, sev);
    assert.equal(ob[0].replacement, expectedRepl, `wrong replacement for "${text}": got ${ob[0].replacement}`);
    assert.equal(ob[0].safeToAutoFix, true);
  }
});

test("oblique subject guards protect transitive, raising, passive-finnast, temporal and quoted uses", () => {
  const safeCases = [
    "Þú minnir mig á fundinn.",
    "Ég gruna hann um svik.",
    "Ég finnst ekki á listanum.",
    "Kakan þykir góð.",
    "Hún þykir góð í starfi.",
    "Hann sýnist vera ánægður.",
    "Tíminn líður hratt.",
    "Hann býður þér kaffi.",
    "Okkur langar í kaffi.",
    "Ykkur vantar herbergi.",
    "Hún sagði mér að ferðin væri laus.",
    "„Mér langar í kaffi,“ sagði gesturinn.",
    "Mig langar í kaffi og mér finnst verðið gott.",
  ];
  for (const text of safeCases) {
    const hits = checkSyntax(tokenize(text), { headIndex, frames }).filter((h) => h.category === "oblique-subject");
    assert.deepEqual(hits, [], `false positive oblique-subject on: ${text}`);
  }
});

test("fixed prepositions, dual-case goal vs stative verbs, duration bíða and V2 order", () => {
  const cases = [
    ["Bíddu fyrir framan húsinu.", "húsið", "error"],
    ["Svaraðu í gegnum símanum.", "símann", "error"],
    ["Við bíðum eftir svarið.", "svarinu", "error"],
    ["Þú getur gerst áskrifandi til fréttabréfsins.", "að", "error"],
    ["Settu lykilinn í skálinni.", "skálina", "error"],
    ["Lykillinn er í skálina.", "skálinni", "error"],
    ["Bókunin er í bókunarkerfið.", "bókunarkerfinu", "error"],
    ["Upplýsingarnar eru á síðuna.", "síðunni", "error"],
    ["Smelltu á tenglinum til að halda áfram.", "tengilinn", "error"],
    ["Svaraðu í símanum strax.", "símann", "error"],
    ["Bíddu fyrir 5 mínútur í móttökunni.", "í", "error"],
  ];
  for (const [text, expectedPart, sev] of cases) {
    const hits = checkSyntax(tokenize(text), { headIndex, frames });
    assert.ok(hits.length >= 1, `expected syntax hit on "${text}", got []`);
    assert.equal(hits[0].severity, sev, `wrong severity on "${text}": ${JSON.stringify(hits[0])}`);
    assert.ok(
      hits[0].replacement === expectedPart || hits[0].suggest?.includes(expectedPart),
      `expected "${expectedPart}" for "${text}", got ${JSON.stringify(hits[0])}`,
    );
  }

  // Fronted time-phrase V2 main-clause warning
  const v2 = checkSyntax(tokenize("Í dag ég fór snemma heim."), { headIndex, frames });
  assert.ok(v2.some((h) => h.ruleId === "syntax/v2-order" && h.severity === "warning" && h.safeToAutoFix === false));
});

test("dual-case preposition and V2 guards protect copula participles, activity motion, bare phone, deadlines and subordinate clauses", () => {
  const safeCases = [
    "Gesturinn er kominn í húsið.",
    "Pöntunin er farin í kerfið.",
    "Ég hleyp í garðinum.",
    "Ég hleyp í garðinn.",
    "Við göngum í borginni.",
    "Við förum í gegnum göngin.",
    "Ég tala í símanum.",
    "Í símanum eru upplýsingar.",
    "Í símann hringdi gestur.",
    "Bíddu fyrir kl. 15.00.",
    "Þetta gerðist fyrir 5 mínútum.",
    "Svar berst eftir 5 mínútur.",
    "Bíddu í 5 mínútur.",
    "Hótelið er í Reykjavík á Íslandi.",
    "Upplýsingarnar eru á netinu í boði.",
    "Ég veit að ég fór of seint í dag.",
    "Í dag fór ég snemma heim.",
    "Ég setti bókina á borðið í herberginu.",
    "Hann er í húsinu á kvöldin.",
    "Við leitum að svarinu.",
  ];
  for (const text of safeCases) {
    const hits = checkSyntax(tokenize(text), { headIndex, frames });
    assert.deepEqual(hits, [], `false positive syntax hit on: "${text}" -> ${JSON.stringify(hits)}`);
  }
});

test("fixed preposition að frames, post-quote oblique subjects and inline HTML hlakka guard", () => {
  const leitaHits = checkSyntax(tokenize("Við leitum að svarið."), { headIndex, frames });
  assert.ok(leitaHits.some((h) => h.ruleId === "syntax/fixed-prep" && h.replacement === "svarinu"));

  const postQuote = checkSyntax(tokenize("„Hæ!“ Mig finnst þetta gott."), { headIndex, frames });
  assert.ok(postQuote.some((h) => h.category === "oblique-subject" && h.replacement === "Mér"));

  const htmlHlakka = checkSyntax(tokenize("Mér <b>hlakkar</b> til.", { format: "html" }), { headIndex, frames });
  assert.equal(htmlHlakka.length, 1);
  assert.equal(htmlHlakka[0].ruleId, "syntax/oblique-subject/hlakka");
  assert.equal(htmlHlakka[0].replacement, null);
  assert.equal(htmlHlakka[0].safeToAutoFix, false);
});
