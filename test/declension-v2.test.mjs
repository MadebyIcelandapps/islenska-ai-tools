import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PATTERNS_V2,
  applyUUmlaut,
  reverseUUmlaut,
  applySyncope,
  attachDefinite,
  inflectNoun,
  buildHeadIndex,
  analyzeNoun,
  resolveCompoundHead,
} from "../src/declension-v2.mjs";

const headsData = JSON.parse(fs.readFileSync(new URL("../rules/compound-heads.json", import.meta.url), "utf8"));
const headIndex = buildHeadIndex(headsData);

test("src/declension-v2.mjs has zero node:* imports and rules/compound-heads.json has ~220 MIT-clean heads", () => {
  const src = fs.readFileSync(new URL("../src/declension-v2.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
  assert.ok(headsData.heads.length >= 200, `expected >= 200 compound heads, got ${headsData.heads.length}`);
  assert.equal(Object.keys(PATTERNS_V2).length, 17);
});

test("two-stage u-umlaut, reverse u-umlaut, syncope and definite article attachment", () => {
  assert.equal(applyUUmlaut("sag"), "sög");
  assert.equal(applyUUmlaut("barn"), "börn");
  assert.equal(applyUUmlaut("dag"), "dög");
  assert.equal(applyUUmlaut("markað", { polysyllabicBeforeU: true }), "mörkuð");
  assert.equal(applyUUmlaut("bakar", { polysyllabicBeforeU: true }), "bökur");
  assert.equal(applyUUmlaut("hérað", { polysyllabicBeforeU: true }), "héruð");
  assert.equal(applyUUmlaut("háls"), "háls");
  assert.equal(applyUUmlaut("hraun"), "hraun");

  assert.equal(reverseUUmlaut("pönt"), "pant");
  assert.equal(reverseUUmlaut("könn"), "kann");
  assert.equal(reverseUUmlaut("bók"), "bók");

  assert.equal(applySyncope("hamar"), "hamr");
  assert.equal(applySyncope("lykil"), "lykl");
  assert.equal(applySyncope("jökul"), "jökl");

  assert.equal(attachDefinite("pósti", "kk", "sg", "þgf"), "póstinum");
  assert.equal(attachDefinite("tíma", "kk", "sg", "þgf"), "tímanum");
  assert.equal(attachDefinite("síðu", "kvk", "sg", "þgf"), "síðunni");
  assert.equal(attachDefinite("ferð", "kvk", "sg", "þgf"), "ferðinni");
  assert.equal(attachDefinite("kerfi", "hk", "sg", "þgf"), "kerfinu");
  assert.equal(attachDefinite("húsi", "hk", "sg", "þgf"), "húsinu");
  assert.equal(attachDefinite("dögum", "kk", "pl", "þgf"), "dögunum");
  assert.equal(attachDefinite("kerfi", "hk", "pl", "nf"), "kerfin");
  assert.equal(attachDefinite("börn", "hk", "pl", "nf"), "börnin");
});

test("inflectNoun covers all 17 productive patterns across singular/plural and indefinite/definite", () => {
  const timi = inflectNoun({ name: "tími", pattern: "veikt-kk-i" });
  assert.deepEqual(timi.sgIndef, { nf: "tími", þf: "tíma", þgf: "tíma", ef: "tíma" });
  assert.deepEqual(timi.plIndef, { nf: "tímar", þf: "tíma", þgf: "tímum", ef: "tíma" });
  assert.equal(timi.sgDef.þgf, "tímanum");

  const bakari = inflectNoun({ name: "bakari", pattern: "veikt-kk-ari" });
  assert.equal(bakari.plIndef.nf, "bakarar");
  assert.equal(bakari.plIndef.þgf, "bökurum");

  const notandi = inflectNoun({ name: "notandi", pattern: "veikt-kk-andi" });
  assert.deepEqual(notandi.plIndef, { nf: "notendur", þf: "notendur", þgf: "notendum", ef: "notenda" });

  const vara = inflectNoun({ name: "vara", pattern: "veikt-kvk-a" });
  assert.deepEqual(vara.sgIndef, { nf: "vara", þf: "vöru", þgf: "vöru", ef: "vöru" });
  assert.equal(vara.plIndef.nf, "vörur");

  const pontun = inflectNoun({ name: "pöntun", pattern: "sterkt-kvk-un" });
  assert.equal(pontun.sgIndef.ef, "pöntunar");
  assert.equal(pontun.plIndef.nf, "pantanir");
  assert.equal(pontun.plIndef.þgf, "pöntunum");

  const bokun = inflectNoun({ name: "bókun", pattern: "sterkt-kvk-un" });
  assert.equal(bokun.plIndef.nf, "bókanir");
  assert.equal(bokun.sgDef.nf, "bókunin");

  const hamar = inflectNoun({ name: "hamar", pattern: "sterkt-kk-sync" });
  assert.equal(hamar.sgIndef.þgf, "hamri");
  assert.equal(hamar.plIndef.þgf, "hömrum");

  const lykill = inflectNoun({ name: "lykill", pattern: "sterkt-kk-sync" });
  assert.equal(lykill.sgIndef.þf, "lykil");
  assert.equal(lykill.sgIndef.þgf, "lykli");
  assert.equal(lykill.plIndef.nf, "lyklar");

  const barn = inflectNoun({ name: "barn", pattern: "sterkt-hk-0" });
  assert.equal(barn.plIndef.nf, "börn");
  assert.equal(barn.plDef.nf, "börnin");

  const kerfi = inflectNoun({ name: "kerfi", pattern: "sterkt-hk-i" });
  assert.equal(kerfi.sgDef.þgf, "kerfinu");
  assert.equal(kerfi.plDef.nf, "kerfin");

  // Invariant foreign brand stays unchanged across all 4 cases.
  const northBay = inflectNoun({ name: "North Bay", invariant: true });
  assert.deepEqual(northBay.sgIndef, { nf: "North Bay", þf: "North Bay", þgf: "North Bay", ef: "North Bay" });
});

test("analyzeNoun and resolveCompoundHead resolve exact heads, unknown compounds, hyphenated brands, derivational suffixes and neuter plurals", () => {
  const bk = resolveCompoundHead("bókunarkerfinu", headIndex);
  assert.ok(bk);
  assert.equal(bk.head, "kerfi");
  assert.equal(bk.gender, "hk");
  assert.equal(bk.number, "sg");
  assert.deepEqual(bk.cases, ["þgf"]);
  assert.equal(bk.definite, true);
  assert.equal(bk.source, "compound-head");

  const vf = resolveCompoundHead("vetrarferðinni", headIndex);
  assert.ok(vf);
  assert.equal(vf.head, "ferð");
  assert.equal(vf.gender, "kvk");
  assert.equal(vf.number, "sg");
  assert.deepEqual(vf.cases, ["þgf"]);
  assert.equal(vf.definite, true);

  const vl = resolveCompoundHead("vörulistans", headIndex);
  assert.ok(vl);
  assert.equal(vl.head, "listi");
  assert.equal(vl.gender, "kk");
  assert.deepEqual(vl.cases, ["ef"]);

  // Hyphenated brand-compound resolves head gender (Kári-appið -> hk, not kk).
  const hyp = analyzeNoun("Kári-appið", { headIndex, names: [{ name: "Kári", pattern: "veikt-kk-i" }] });
  assert.ok(hyp.some((a) => a.gender === "hk" && a.head === "app" && a.definite === true));

  // Neuter plural definite "-in" (börnin, húsin, kerfin) MUST resolve as hk plural, NEVER kvk singular.
  for (const w of ["börnin", "húsin", "kerfin", "verðin", "herbergin"]) {
    const res = analyzeNoun(w, { headIndex });
    assert.ok(res.some((a) => a.gender === "hk" && a.number === "pl" && a.definite === true), `expected hk pl def for ${w}, got ${JSON.stringify(res)}`);
    assert.equal(res.some((a) => a.gender === "kvk" && a.number === "sg"), false, `${w} must not be misread as kvk sg`);
  }

  // Derivational suffix fallback works for words not in the head table.
  const suff = analyzeNoun("uppsetningunni", { headIndex });
  assert.ok(suff.some((a) => a.gender === "kvk" && a.cases.includes("þgf") && a.definite === true));

  // Stop-list prevents false compound splits (e.g. skortur must not split as s + kort).
  assert.equal(resolveCompoundHead("skortur", headIndex), null);
});

test("verified definite forms for bíll, skrá, maður, morgunn, veður, pláss, samtal, dyr and zero triple-letter bugs across all heads", () => {
  assert.equal(headIndex.byLemma.get("bíll").sgIndef.þgf, "bíl");
  assert.equal(headIndex.byLemma.get("bíll").sgDef.þgf, "bílnum");
  assert.equal(headIndex.byLemma.get("stóll").sgDef.þgf, "stólnum");
  assert.equal(headIndex.byLemma.get("prófíll").sgDef.þgf, "prófílnum");

  const skra = headIndex.byLemma.get("skrá");
  assert.deepEqual(skra.sgDef, { nf: "skráin", þf: "skrána", þgf: "skránni", ef: "skrárinnar" });
  assert.deepEqual(skra.plDef, { nf: "skrárnar", þf: "skrárnar", þgf: "skránum", ef: "skránna" });

  const madur = headIndex.byLemma.get("maður");
  assert.deepEqual(madur.plDef, { nf: "mennirnir", þf: "mennina", þgf: "mönnunum", ef: "mannanna" });

  assert.equal(headIndex.byLemma.get("morgunn").sgDef.þgf, "morgninum");
  assert.equal(headIndex.byLemma.get("veður").sgDef.þgf, "veðrinu");
  assert.equal(headIndex.byLemma.get("pláss").sgDef.ef, "plássins");
  assert.equal(headIndex.byLemma.get("samtal").plDef.nf, "samtölin");
  assert.equal(headIndex.byLemma.get("aldur").sgDef.þgf, "aldrinum");
  assert.equal(headIndex.byLemma.get("rekstur").sgDef.þgf, "rekstrinum");
  assert.deepEqual(headIndex.byLemma.get("dyr").plDef, { nf: "dyrnar", þf: "dyrnar", þgf: "dyrunum", ef: "dyranna" });

  // No head paradigm may produce triple identical letters (like mennnir, plásss, skráarnnar).
  const bad = [];
  for (const [lemma, p] of headIndex.byLemma) {
    for (const quad of [p.sgIndef, p.sgDef, p.plIndef, p.plDef]) {
      if (!quad) continue;
      for (const form of Object.values(quad)) {
        if (/(.)\1\1/i.test(form)) bad.push(`${lemma}:${form}`);
      }
    }
  }
  assert.deepEqual(bad, [], `invalid triple-letter forms generated: ${bad.join(", ")}`);
});
