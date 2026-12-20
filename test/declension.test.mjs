import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CASES,
  CASE_NAMES,
  PATTERNS,
  checkDeclension,
  defaultGovernors,
  defaultModifiers,
  fixDeclension,
  formsOf,
  wrongFormsOf,
} from "../src/declension.mjs";
import * as core from "../src/declension-core.mjs";

const BAKI = [{ name: "Baki", pattern: "veikt-kk-i" }];
const HRAUN = [{ name: "Hraun", pattern: "sterkt-hk-0" }];
const OLAFUR = [{ name: "Ólafur", pattern: "sterkt-kk-ur" }];
const SKOGUR = [{ name: "Skógur", pattern: "sterkt-kk-ur" }];
const SOL = [{ name: "Sól", pattern: "sterkt-kvk-0" }];
const LIND = [{ name: "Lind", pattern: "sterkt-kvk-0" }];

test("src/declension-core.mjs has zero node:* imports and exports the pure API", () => {
  const src = fs.readFileSync(new URL("../src/declension-core.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:/);
  assert.doesNotMatch(src, /import\s+["']node:/);
  for (const name of ["CASES", "CASE_NAMES", "PATTERNS", "formsOf", "wrongFormsOf", "checkDeclension", "fixDeclension"]) {
    assert.ok(name in core, `declension-core.mjs must export ${name}`);
  }
  assert.deepEqual(core.CASES, CASES);
  assert.deepEqual(core.CASE_NAMES, CASE_NAMES);
  assert.deepEqual(core.PATTERNS, PATTERNS);
  // Core checkDeclension works in browser-like environments with explicit governors/modifiers.
  const hits = core.checkDeclension("Kveðja frá nýja Baki.", {
    names: BAKI,
    governors: [{ word: "frá", cases: ["þgf"] }],
    modifiers: ["nýja"],
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].modifier, "nýja");
  assert.deepEqual(hits[0].expected, ["Baka"]);
  // Empty governors list does not crash or match falsely.
  assert.deepEqual(core.checkDeclension("Kveðja frá Baki.", { names: BAKI, governors: [] }), []);
});

test("weak masculine in -i: Baki, Baka, Baka, Baka", () => {
  assert.deepEqual(formsOf({ name: "Baki", pattern: "veikt-kk-i" }), { nf: "Baki", þf: "Baka", þgf: "Baka", ef: "Baka" });
  assert.deepEqual(formsOf({ name: "Bragi", pattern: "veikt-kk-i" }), { nf: "Bragi", þf: "Braga", þgf: "Braga", ef: "Braga" });
  assert.deepEqual(formsOf({ name: "BAKI", pattern: "veikt-kk-i" }), { nf: "BAKI", þf: "BAKA", þgf: "BAKA", ef: "BAKA" });
});

test("weak feminine in -a with fixed u-umlaut", () => {
  const expected = [
    ["Saga", "Sögu"],
    ["Anna", "Önnu"],
    ["Jóhanna", "Jóhönnu"],
    ["Katla", "Kötlu"],
    ["Harpa", "Hörpu"],
    ["Tanja", "Tönju"],
    ["Katrína", "Katrínu"],
    ["María", "Maríu"],
    ["Laufa", "Laufu"],
    ["Ísabella", "Ísabellu"],
    ["Halldóra", "Halldóru"],
    ["Valgerða", "Valgerðu"],
    ["Lára", "Láru"],
    ["Sunna", "Sunnu"],
    ["SAGA", "SÖGU"],
  ];
  for (const [name, oblique] of expected) {
    assert.deepEqual(
      formsOf({ name, pattern: "veikt-kvk-a" }),
      { nf: name, þf: oblique, þgf: oblique, ef: oblique },
      name,
    );
  }
});

test("strong Icelandic noun patterns and ALL-CAPS preservation", () => {
  const expectedPatterns = [
    "veikt-kk-i",
    "veikt-kvk-a",
    "sterkt-kk-ur",
    "sterkt-kk-0",
    "sterkt-kk-ll",
    "sterkt-kvk-0",
    "sterkt-kvk-u",
    "sterkt-hk-0",
    "sterkt-hk-i",
  ];
  for (const p of expectedPatterns) {
    assert.ok(PATTERNS[p], `PATTERNS must include ${p}`);
  }

  assert.deepEqual(formsOf({ name: "Ólafur", pattern: "sterkt-kk-ur" }), { nf: "Ólafur", þf: "Ólaf", þgf: "Ólafi", ef: "Ólafs" });
  assert.deepEqual(formsOf({ name: "Skógur", pattern: "sterkt-kk-ur" }), { nf: "Skógur", þf: "Skóg", þgf: "Skógi", ef: "Skógs" });
  assert.deepEqual(formsOf({ name: "Hringur", pattern: "sterkt-kk-ur" }), { nf: "Hringur", þf: "Hring", þgf: "Hringi", ef: "Hrings" });
  assert.deepEqual(formsOf({ name: "ÓLAFUR", pattern: "sterkt-kk-ur" }), { nf: "ÓLAFUR", þf: "ÓLAF", þgf: "ÓLAFI", ef: "ÓLAFS" });

  assert.deepEqual(formsOf({ name: "Jón", pattern: "sterkt-kk-0" }), { nf: "Jón", þf: "Jón", þgf: "Jóni", ef: "Jóns" });
  assert.deepEqual(formsOf({ name: "Einar", pattern: "sterkt-kk-0" }), { nf: "Einar", þf: "Einar", þgf: "Einari", ef: "Einars" });
  assert.deepEqual(formsOf({ name: "Geir", pattern: "sterkt-kk-0" }), { nf: "Geir", þf: "Geir", þgf: "Geiri", ef: "Geirs" });
  assert.deepEqual(formsOf({ name: "JÓN", pattern: "sterkt-kk-0" }), { nf: "JÓN", þf: "JÓN", þgf: "JÓNI", ef: "JÓNS" });

  assert.deepEqual(formsOf({ name: "Páll", pattern: "sterkt-kk-ll" }), { nf: "Páll", þf: "Pál", þgf: "Páli", ef: "Páls" });
  assert.deepEqual(formsOf({ name: "Steinn", pattern: "sterkt-kk-ll" }), { nf: "Steinn", þf: "Stein", þgf: "Steini", ef: "Steins" });
  assert.deepEqual(formsOf({ name: "Sveinn", pattern: "sterkt-kk-ll" }), { nf: "Sveinn", þf: "Svein", þgf: "Sveini", ef: "Sveins" });
  assert.deepEqual(formsOf({ name: "PÁLL", pattern: "sterkt-kk-ll" }), { nf: "PÁLL", þf: "PÁL", þgf: "PÁLI", ef: "PÁLS" });

  assert.deepEqual(formsOf({ name: "Lind", pattern: "sterkt-kvk-0" }), { nf: "Lind", þf: "Lind", þgf: "Lind", ef: "Lindar" });
  assert.deepEqual(formsOf({ name: "Sól", pattern: "sterkt-kvk-0" }), { nf: "Sól", þf: "Sól", þgf: "Sól", ef: "Sólar" });
  assert.deepEqual(formsOf({ name: "Rún", pattern: "sterkt-kvk-0" }), { nf: "Rún", þf: "Rún", þgf: "Rún", ef: "Rúnar" });
  assert.deepEqual(formsOf({ name: "Búð", pattern: "sterkt-kvk-0" }), { nf: "Búð", þf: "Búð", þgf: "Búð", ef: "Búðar" });
  assert.deepEqual(formsOf({ name: "SÓL", pattern: "sterkt-kvk-0" }), { nf: "SÓL", þf: "SÓL", þgf: "SÓL", ef: "SÓLAR" });

  assert.deepEqual(formsOf({ name: "Guðrún", pattern: "sterkt-kvk-u" }), { nf: "Guðrún", þf: "Guðrúnu", þgf: "Guðrúnu", ef: "Guðrúnar" });
  assert.deepEqual(formsOf({ name: "Katrín", pattern: "sterkt-kvk-u" }), { nf: "Katrín", þf: "Katrínu", þgf: "Katrínu", ef: "Katrínar" });
  assert.deepEqual(formsOf({ name: "Sigrún", pattern: "sterkt-kvk-u" }), { nf: "Sigrún", þf: "Sigrúnu", þgf: "Sigrúnu", ef: "Sigrúnar" });
  assert.deepEqual(formsOf({ name: "KATRÍN", pattern: "sterkt-kvk-u" }), { nf: "KATRÍN", þf: "KATRÍNU", þgf: "KATRÍNU", ef: "KATRÍNAR" });
  // sterkt-kvk-u applies u-umlaut to þf/þgf (-u) and keeps stem un-umlauted in ef (-ar).
  assert.deepEqual(formsOf({ name: "Svan", pattern: "sterkt-kvk-u" }), { nf: "Svan", þf: "Svönu", þgf: "Svönu", ef: "Svanar" });

  assert.deepEqual(formsOf({ name: "Hraun", pattern: "sterkt-hk-0" }), { nf: "Hraun", þf: "Hraun", þgf: "Hrauni", ef: "Hrauns" });
  assert.deepEqual(formsOf({ name: "Fjall", pattern: "sterkt-hk-0" }), { nf: "Fjall", þf: "Fjall", þgf: "Fjalli", ef: "Fjalls" });
  assert.deepEqual(formsOf({ name: "Hús", pattern: "sterkt-hk-0" }), { nf: "Hús", þf: "Hús", þgf: "Húsi", ef: "Húss" });
  assert.deepEqual(formsOf({ name: "Tól", pattern: "sterkt-hk-0" }), { nf: "Tól", þf: "Tól", þgf: "Tóli", ef: "Tóls" });
  assert.deepEqual(formsOf({ name: "HRAUN", pattern: "sterkt-hk-0" }), { nf: "HRAUN", þf: "HRAUN", þgf: "HRAUNI", ef: "HRAUNS" });

  assert.deepEqual(formsOf({ name: "Dæmi", pattern: "sterkt-hk-i" }), { nf: "Dæmi", þf: "Dæmi", þgf: "Dæmi", ef: "Dæmis" });
  assert.deepEqual(formsOf({ name: "Kerfi", pattern: "sterkt-hk-i" }), { nf: "Kerfi", þf: "Kerfi", þgf: "Kerfi", ef: "Kerfis" });
  assert.deepEqual(formsOf({ name: "Merki", pattern: "sterkt-hk-i" }), { nf: "Merki", þf: "Merki", þgf: "Merki", ef: "Merkis" });
  assert.deepEqual(formsOf({ name: "DÆMI", pattern: "sterkt-hk-i" }), { nf: "DÆMI", þf: "DÆMI", þgf: "DÆMI", ef: "DÆMIS" });
});

test("pattern and explicit forms validation", () => {
  assert.throws(() => formsOf({ name: "Dæmi", forms: { nf: "Dæmi", þf: "Dæmi" } }), /needs/);
  assert.throws(() => formsOf({ name: "Baki", pattern: "veikt-kvk-a" }), /ending in -a/);
  assert.throws(() => formsOf({ name: "Jón", pattern: "sterkt-kk-ur" }), /ending in -ur/);
  assert.throws(() => formsOf({ name: "Jón", pattern: "sterkt-kk-ll" }), /ending in -ll or -nn/);
  assert.throws(() => formsOf({ name: "Hraun", pattern: "sterkt-hk-i" }), /ending in -i/);
  assert.throws(() => formsOf({ name: "Baki", pattern: "unknown-pattern" }), /pattern/);
});

for (const [line, want] of [
  ["Takk fyrir að prófa Baki.", "Baka"],
  ["Svar frá Baki á vefnum.", "Baka"],
  ["Þú getur prófað Baki í dag.", "Baka"],
  ["Spurningar um Baki?", "Baka"],
  ["Ekkert gerist án Baki.", "Baka"],
  ["Skrifaðu til\nBaki.", "Baka"],
  ["PRÓFAÐU BAKI", "BAKA"],
]) {
  test(`catches: ${JSON.stringify(line)}`, () => {
    const hits = checkDeclension(line, { names: BAKI });
    assert.equal(hits.length, 1, JSON.stringify(hits));
    assert.equal(hits[0].level, "error");
    assert.deepEqual(hits[0].expected, [want]);
  });
}

for (const line of [
  "Baki svarar gestum allan sólarhringinn.",
  "Takk fyrir að prófa Baka.",
  "Svar frá Baka.",
  "Farðu á Baki.example til að sjá meira.",
  "Svar frá Baki.example í dag.",
  "Skoðaðu https://Baki.example/um Baki",
  "Try Baki, with Baki, from Baki.",
  "Um Baki-spjallið: það er opið.",
  "Það er gott að baka lengi.",
  "Svar frá BakiSupport.",
]) {
  test(`leaves alone: ${JSON.stringify(line)}`, () => {
    assert.deepEqual(checkDeclension(line, { names: BAKI }).filter((h) => h.level === "error"), []);
  });
}

test("ambiguous governors warn on nominative: 'við Baki' and 'Á Baki að svara?'", () => {
  const vidHits = checkDeclension("Við Baki svörum saman.", { names: BAKI });
  assert.equal(vidHits.length, 1);
  assert.equal(vidHits[0].level, "warning");
  assert.match(vidHits[0].message, /pronoun/);

  const aHits = checkDeclension("Á Baki að svara þessu?", { names: BAKI });
  assert.equal(aHits.length, 1);
  assert.equal(aHits[0].level, "warning");
  assert.match(aHits[0].message, /eiga/);
  assert.equal(fixDeclension("Á Baki að svara þessu?", { names: BAKI }), "Á Baki að svara þessu?");
});

test("line and column point at the name", () => {
  const [hit] = checkDeclension("Halló.\nTakk fyrir að prófa Baki.", { names: BAKI });
  assert.equal(hit.line, 2);
  assert.equal(hit.column, 21);
  assert.equal(hit.found, "Baki");
});

test("feminine name: frá Saga is wrong, frá Sögu is right", () => {
  const names = [{ name: "Saga", pattern: "veikt-kvk-a" }];
  assert.deepEqual(checkDeclension("Kveðja frá Saga.", { names })[0].expected, ["Sögu"]);
  assert.deepEqual(checkDeclension("Kveðja frá Sögu.", { names }), []);
});

test("Böku, Bakan, ALL-CAPS wrong forms, and custom wrongForms", () => {
  for (const [text, found, want] of [
    ["Kveðja frá Böku.", "Böku", "Baka"],
    ["Prófaðu Böku í dag.", "Böku", "Baka"],
    ["Böku svarar ekki.", "Böku", "Baka"],
    ["Bakan svarar gestum.", "Bakan", "Baka"],
    ["Spurðu Bökuna.", "Bökuna", "Baka"],
    ["Í stjórnborði Bökunnar.", "Bökunnar", "Baka"],
    ["PRÓFAÐU BÖKU", "BÖKU", "BAKA"],
  ]) {
    const hits = checkDeclension(text, { names: BAKI });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "error", text);
    assert.equal(hits[0].found, found, text);
    assert.deepEqual(hits[0].expected, [want], text);
  }
  assert.equal(fixDeclension("Kveðja frá Böku.", { names: BAKI }), "Kveðja frá Baka.");
  assert.equal(fixDeclension("PRÓFAÐU BÖKU", { names: BAKI }), "PRÓFAÐU BAKA");

  // ALL-CAPS name yields properly uppercased wrong forms, never mixed-case "BÖKu".
  const upperWrong = wrongFormsOf({ name: "BAKI", pattern: "veikt-kk-i" });
  assert.ok(upperWrong.includes("BÖKU"));
  assert.ok(upperWrong.includes("BAKAN"));
  assert.ok(upperWrong.includes("BÖKUNNAR"));
  for (const w of upperWrong) {
    assert.equal(w, w.toUpperCase(), `expected uppercase wrongForm, got ${w}`);
  }

  // Lowercase "böku" stays untouched unless anyCase: true.
  assert.deepEqual(checkDeclension("Kveðja frá Baka. Baki svarar. Hún bakaði böku.", { names: BAKI }), []);
  assert.equal(
    checkDeclension("Hún bakaði böku.", { names: [{ name: "Baki", pattern: "veikt-kk-i", anyCase: true }] }).length,
    1,
  );

  // Custom wrongForms work with the same case discipline.
  const custom = [{ name: "Saga", pattern: "veikt-kvk-a", wrongForms: ["Sagu"] }];
  assert.deepEqual(checkDeclension("Kveðja frá Sagu.", { names: custom })[0].expected, ["Sögu"]);
  assert.deepEqual(checkDeclension("KVEÐJA FRÁ SAGU.", { names: custom })[0].expected, ["SÖGU"]);
  assert.deepEqual(checkDeclension("Hún las sagu.", { names: custom }), []);
  assert.equal(
    checkDeclension("Hún las sagu.", { names: [{ name: "Saga", pattern: "veikt-kvk-a", wrongForms: ["Sagu"], anyCase: true }] }).length,
    1,
  );
});

test("two-case governors allow nf when nf equals one of the governed cases", () => {
  assert.deepEqual(checkDeclension("Ég fer í Hraun.", { names: HRAUN }), []);
  assert.deepEqual(checkDeclension("Kveðja frá Hraun.", { names: HRAUN })[0].expected, ["Hrauni"]);
  assert.deepEqual(checkDeclension("Án Hraun.", { names: HRAUN })[0].expected, ["Hrauns"]);

  const names = [{ name: "Dæmi", forms: { nf: "Dæmi", þf: "Dæmi", þgf: "Dæmi", ef: "Dæmis" } }];
  assert.deepEqual(checkDeclension("Kveðja frá Dæmi.", { names }), []);
  assert.deepEqual(checkDeclension("Án Dæmi.", { names })[0].expected, ["Dæmis"]);
});

test("wrong-case detection catches oblique wrong cases, not only nominative", () => {
  const cases = [
    ["til Hrauni", HRAUN, ["Hrauns"], "til Hrauns"],
    ["frá Hrauns", HRAUN, ["Hrauni"], "frá Hrauni"],
    ["prófaðu Ólafi", OLAFUR, ["Ólaf"], "prófaðu Ólaf"],
    ["hjá Ólafs", OLAFUR, ["Ólafi"], "hjá Ólafi"],
    ["um Skógi", SKOGUR, ["Skóg"], "um Skóg"],
    ["frá Sólar", SOL, ["Sól"], "frá Sól"],
    ["til Lind", LIND, ["Lindar"], "til Lindar"],
  ];
  for (const [text, names, want, fixed] of cases) {
    const hits = checkDeclension(text, { names });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "error", text);
    assert.deepEqual(hits[0].expected, want, text);
    assert.equal(fixDeclension(text, { names }), fixed, text);
  }

  // Valid governed case is never flagged.
  assert.deepEqual(checkDeclension("frá Sól", { names: SOL }), []);
  assert.deepEqual(checkDeclension("til Lindar", { names: LIND }), []);
  assert.deepEqual(checkDeclension("hjá Ólafi", { names: OLAFUR }), []);
  assert.deepEqual(checkDeclension("prófaðu Ólaf", { names: OLAFUR }), []);

  // Ambiguous governor: nominative is warning, strictly oblique wrong case is hard error.
  const vidNom = checkDeclension("Við Ólafur förum.", { names: OLAFUR });
  assert.equal(vidNom.length, 1);
  assert.equal(vidNom[0].level, "warning");

  const vidGen = checkDeclension("Við Ólafs.", { names: OLAFUR });
  assert.equal(vidGen.length, 1);
  assert.equal(vidGen[0].level, "error");
  assert.deepEqual(vidGen[0].expected, ["Ólaf", "Ólafi"]);

  const adGen = checkDeclension("Að Ólafs.", { names: OLAFUR });
  assert.equal(adGen.length, 1);
  assert.equal(adGen[0].level, "error");
  assert.deepEqual(adGen[0].expected, ["Ólafi"]);

  const aGen = checkDeclension("Á Hrauns.", { names: HRAUN });
  assert.equal(aGen.length, 1);
  assert.equal(aGen[0].level, "error");
  assert.deepEqual(aGen[0].expected, ["Hraun", "Hrauni"]);
});

test("multi-word names, longest-first matching, newlines, and HTML fileName", () => {
  const pro = [
    { name: "Baki", pattern: "veikt-kk-i" },
    { name: "Baki Pro", forms: { nf: "Baki Pro", þf: "Baka Pro", þgf: "Baka Pro", ef: "Baka Pro" } },
  ];
  const [hit] = checkDeclension("Kveðja frá Baki Pro.", { names: pro });
  assert.equal(hit.found, "Baki Pro");
  assert.deepEqual(hit.expected, ["Baka Pro"]);
  assert.equal(fixDeclension("Kveðja frá Baki Pro.", { names: pro }), "Kveðja frá Baka Pro.");

  const [nlHit] = checkDeclension("Kveðja frá Baki\nPro.", { names: pro });
  assert.equal(nlHit.found, "Baki\nPro");
  assert.deepEqual(nlHit.expected, ["Baka Pro"]);

  // HTML fileName ignores scripts, styles, comments, and tag attributes while keeping exact indices.
  const html = [
    "<!doctype html>",
    "<style>/* frá Baki */</style>",
    "<script>const x = 'prófaðu Baki';</script>",
    "<!-- án Baki -->",
    '<p data-tip="frá Baki">Takk fyrir að prófa <b>Baki</b>.</p>',
  ].join("\n");
  const htmlHits = checkDeclension(html, { names: BAKI, fileName: "page.html" });
  assert.equal(htmlHits.length, 1, JSON.stringify(htmlHits));
  assert.equal(htmlHits[0].line, 5);
  assert.equal(htmlHits[0].found, "Baki");
  assert.equal(
    fixDeclension(html, { names: BAKI, fileName: "page.html" }),
    html.replace("<b>Baki</b>", "<b>Baka</b>"),
  );
});

test("intervening adjectives and modifiers are caught and fixed without false positives", () => {
  const caught = [
    ["Kveðja frá nýja Baki.", BAKI, "frá", "nýja", ["Baka"], "Kveðja frá nýja Baka."],
    ["Þú getur prófað nýja Baki í dag.", BAKI, "prófað", "nýja", ["Baka"], "Þú getur prófað nýja Baka í dag."],
    ["Hjá nýja Baki er allt skýrt.", BAKI, "Hjá", "nýja", ["Baka"], "Hjá nýja Baka er allt skýrt."],
    ["Hjá okkar nýja Baki.", BAKI, "Hjá", "okkar nýja", ["Baka"], "Hjá okkar nýja Baka."],
    ["Til nýja Hrauni.", HRAUN, "Til", "nýja", ["Hrauns"], "Til nýja Hrauns."],
    ["Frá íslenska Ólafur.", OLAFUR, "Frá", "íslenska", ["Ólafi"], "Frá íslenska Ólafi."],
  ];
  for (const [text, names, gov, mod, want, fixed] of caught) {
    const hits = checkDeclension(text, { names });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "error", text);
    assert.equal(hits[0].governor, gov, text);
    assert.equal(hits[0].modifier, mod, text);
    assert.deepEqual(hits[0].expected, want, text);
    assert.equal(fixDeclension(text, { names }), fixed, text);
  }

  // 'að opna' uses verb 'opna' (þf), not ambiguous 'að' (þgf) + modifier 'opna'.
  assert.deepEqual(checkDeclension("Það er auðvelt að opna Skóg.", { names: SKOGUR }), []);
  const opnaHits = checkDeclension("Það er auðvelt að opna Baki.", { names: BAKI });
  assert.equal(opnaHits.length, 1);
  assert.equal(opnaHits[0].level, "error");
  assert.equal(opnaHits[0].governor, "opna");
  assert.deepEqual(opnaHits[0].expected, ["Baka"]);

  const opnaModHits = checkDeclension("Það er auðvelt að opna nýja Baki.", { names: BAKI });
  assert.equal(opnaModHits.length, 1);
  assert.equal(opnaModHits[0].level, "error");
  assert.equal(opnaModHits[0].governor, "opna");
  assert.equal(opnaModHits[0].modifier, "nýja");
  assert.deepEqual(opnaModHits[0].expected, ["Baka"]);

  // After a non-'að' preposition, 'opna' is an adjective modifier under that preposition.
  const fraOpna = checkDeclension("Kveðja frá opna Ólafur.", { names: OLAFUR });
  assert.equal(fraOpna.length, 1);
  assert.equal(fraOpna[0].level, "error");
  assert.equal(fraOpna[0].governor, "frá");
  assert.equal(fraOpna[0].modifier, "opna");
  assert.deepEqual(fraOpna[0].expected, ["Ólafi"]);
  assert.deepEqual(checkDeclension("Kveðja frá opna Ólafi.", { names: OLAFUR }), []);

  // Multi-word governor + intervening modifier.
  const multiMod = checkDeclension("Hafðu samband við nýja Ólafur.", { names: OLAFUR });
  assert.equal(multiMod.length, 1);
  assert.equal(multiMod[0].level, "error");
  assert.equal(multiMod[0].governor, "samband við");
  assert.equal(multiMod[0].modifier, "nýja");
  assert.deepEqual(multiMod[0].expected, ["Ólaf"]);

  // HTML inline tags around modifier, name, and wrongForms keep exact indices.
  const inlineHtml = "<p>Hjá <em>nýja</em> <b>Baki</b> og <i>Böku</i>.</p>";
  assert.equal(
    fixDeclension(inlineHtml, { names: BAKI, fileName: "page.html" }),
    "<p>Hjá <em>nýja</em> <b>Baka</b> og <i>Baka</i>.</p>",
  );

  // Critical false-positive guard: non-modifier words between preposition and subject must give 0 errors.
  const clean = [
    ["Í dag svarar Baki strax.", BAKI],
    ["Á vefnum svarar Baki gestum.", BAKI],
    ["Á morgun kemur Baki.", BAKI],
    ["Frá upphafi hefur Baki svarað.", BAKI],
    ["Með tímanum verður Baki betri.", BAKI],
    ["Hjá okkur vinnur Ólafur.", OLAFUR],
  ];
  for (const [text, names] of clean) {
    assert.deepEqual(
      checkDeclension(text, { names }).filter((h) => h.level === "error"),
      [],
      text,
    );
  }
});

test("expanded multi-word governors and verb inflections", () => {
  const cases = [
    ["Hafðu samband við Baki.", BAKI, "samband við", ["Baka"]],
    ["Ég tala við Ólafur.", OLAFUR, "tala við", ["Ólaf"]],
    ["Hún spjallar við Ólafi.", OLAFUR, "spjallar við", ["Ólaf"]],
    ["Þetta er í boði Hraun.", HRAUN, "í boði", ["Hrauns"]],
    ["Þetta er á vegum Ólafur.", OLAFUR, "á vegum", ["Ólafs"]],
    ["Þetta er fyrir hönd Lind.", LIND, "fyrir hönd", ["Lindar"]],
    ["Hún fékk aðgang að Baki.", BAKI, "aðgang að", ["Baka"]],
    ["Hún leitar að Ólafur.", OLAFUR, "leitar að", ["Ólafi"]],
    ["Við bíðum, eða betra: að bíða eftir Ólafur.", OLAFUR, "bíða eftir", ["Ólafi"]],
    ["Skoðaðu Baki í dag.", BAKI, "Skoðaðu", ["Baka"]],
    ["Veldu Ólafi rétt.", OLAFUR, "Veldu", ["Ólaf"]],
    ["Fylgdu Baki hér.", BAKI, "Fylgdu", ["Baka"]],
    ["Svaraðu Ólafur strax.", OLAFUR, "Svaraðu", ["Ólafi"]],
    ["Kynnast Baki betur.", BAKI, "Kynnast", ["Baka"]],
    ["Það er gott að njóta Hraun.", HRAUN, "njóta", ["Hrauns"]],
    ["Húsið er fyrir utan Hrauni.", HRAUN, "fyrir utan", ["Hraun"]],
    ["Þetta er innan við Hrauni.", HRAUN, "innan við", ["Hraun"]],
  ];
  for (const [text, names, gov, want] of cases) {
    const hits = checkDeclension(text, { names });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "error", text);
    assert.equal(hits[0].governor.toLowerCase(), gov.toLowerCase(), text);
    assert.deepEqual(hits[0].expected, want, text);
  }
  // Multi-word 'fyrir utan' (þf) and 'innan við' (þf) win over single-word 'utan'/'innan' (ef).
  assert.deepEqual(checkDeclension("Húsið er fyrir utan Hraun.", { names: HRAUN }), []);
  assert.deepEqual(checkDeclension("Þetta er innan við Hraun.", { names: HRAUN }), []);

  // 3rd-person finite verbs warn on nominative (V2 subject) and error on oblique wrong case.
  assert.deepEqual(
    checkDeclension("Í dag notar Ólafur kerfið.", { names: OLAFUR }).filter((h) => h.level === "error"),
    [],
  );
  assert.equal(fixDeclension("Í dag notar Ólafur kerfið.", { names: OLAFUR }), "Í dag notar Ólafur kerfið.");
  assert.equal(fixDeclension("Hún notar Ólafs.", { names: OLAFUR }), "Hún notar Ólaf.");
  assert.equal(fixDeclension("Hún svarar Ólafs.", { names: OLAFUR }), "Hún svarar Ólafi.");

  // 'notið' allows ef (njóta) and þf (nota); 'tengt' allows þf (verb) and þgf (adj).
  assert.deepEqual(checkDeclension("Við höfum notið Hrauns.", { names: HRAUN }), []);
  assert.deepEqual(checkDeclension("Þetta er tengt Ólafi.", { names: OLAFUR }), []);
  assert.deepEqual(checkDeclension("Ég hef tengt Ólaf.", { names: OLAFUR }), []);
  assert.deepEqual(checkDeclension("Ég hef tengt Baki.", { names: BAKI })[0].expected, ["Baka"]);
});

test("fixDeclension fixes errors with one answer and keeps warnings", () => {
  const text = "Takk fyrir að prófa Baki! Svar frá Baki. Við Baki tölum saman. Sjá frá Baki.example";
  assert.equal(fixDeclension(text, { names: BAKI }), "Takk fyrir að prófa Baka! Svar frá Baka. Við Baki tölum saman. Sjá frá Baki.example");
});

test("a custom governor list replaces the bundled one", () => {
  const governors = [{ word: "hæ", cases: ["þf"] }];
  assert.equal(checkDeclension("hæ Baki", { names: BAKI, governors }).length, 1);
  assert.equal(checkDeclension("frá Baki", { names: BAKI, governors }).length, 0);
});

test("rules/governors.json has unique lowercase words, valid cases, and unique lowercase modifiers", () => {
  const governors = defaultGovernors();
  const modifiers = defaultModifiers();
  const validCases = new Set(["þf", "þgf", "ef"]);

  assert.ok(governors.length > 80, `expected expanded governors, got ${governors.length}`);
  const seenGov = new Set();
  for (const g of governors) {
    assert.equal(typeof g.word, "string");
    assert.ok(g.word.length > 0);
    const key = g.word.toLowerCase();
    assert.ok(!seenGov.has(key), `duplicate governor word: ${key}`);
    seenGov.add(key);
    assert.ok(Array.isArray(g.cases) && g.cases.length > 0, `governor ${g.word} needs cases`);
    for (const c of g.cases) {
      assert.ok(validCases.has(c), `governor ${g.word} has invalid case ${c}`);
    }
    if (g.warnCases !== undefined) {
      assert.ok(Array.isArray(g.warnCases) && g.warnCases.length > 0, `governor ${g.word} warnCases must be non-empty array`);
      for (const c of g.warnCases) {
        assert.ok(validCases.has(c), `governor ${g.word} has invalid warnCase ${c}`);
      }
    }
  }

  assert.ok(modifiers.length > 50, `expected curated modifiers, got ${modifiers.length}`);
  const seenMod = new Set();
  for (const m of modifiers) {
    assert.equal(typeof m, "string");
    assert.equal(m, m.toLowerCase(), `modifier must be lowercase: ${m}`);
    assert.ok(m.length > 0);
    assert.ok(!seenMod.has(m), `duplicate modifier: ${m}`);
    seenMod.add(m);
  }
});

test("HTML block tags, closing </a>, and script/style act as token boundaries while inline tags stay transparent", () => {
  const noFalsePositives = [
    '<nav><a href="#um">Um</a> <a href="/">Baki</a></nav>',
    "<button>Opna</button><h3>Baki</h3>",
    "<p>Kveðja frá</p>\n<p>Baki svarar strax.</p>",
    "<p>Prófaðu</p><script>const x = 1;</script><p>Baki svarar.</p>",
    "<p>Prófaðu<style>.a { color: red; }</style>Baki svarar.</p>",
    "<table><tr><th>Frá</th><td>Baki</td></tr></table>",
    "<ul><li>Um</li><li>Baki</li></ul>",
    "<p>Kveðja frá<br>Baki svarar.</p>",
  ];
  for (const html of noFalsePositives) {
    assert.deepEqual(checkDeclension(html, { names: BAKI, fileName: "index.html" }), [], html);
    assert.equal(fixDeclension(html, { names: BAKI, fileName: "index.html" }), html, html);
  }

  // Inline tags remain transparent and indices stay exact across multi-line blocks and URLs.
  assert.equal(
    fixDeclension("<p>Kveðja frá <b>Baki</b>.</p>", { names: BAKI, fileName: "index.html" }),
    "<p>Kveðja frá <b>Baka</b>.</p>",
  );
  assert.equal(
    fixDeclension('<p>Prófaðu <a href="/baki">Baki</a> í dag.</p>', { names: BAKI, fileName: "index.html" }),
    '<p>Prófaðu <a href="/baki">Baka</a> í dag.</p>',
  );
  const withUrlAndBlock = "<p>Sjá https://example.com</p>\n<p>Kveðja frá <strong>Baki</strong>.</p>";
  const hits = checkDeclension(withUrlAndBlock, { names: BAKI, fileName: "index.html" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
  assert.equal(hits[0].found, "Baki");
  assert.equal(
    fixDeclension(withUrlAndBlock, { names: BAKI, fileName: "index.html" }),
    "<p>Sjá https://example.com</p>\n<p>Kveðja frá <strong>Baka</strong>.</p>",
  );
});

test("ditransitive kynna, noun-homograph genitive warnings, and weak feminine nominative opna", () => {
  // kynna e-m (þgf) e-ð (þf) allows both dative and accusative.
  assert.deepEqual(checkDeclension("Við viljum kynna Ólafi nýja kerfið.", { names: OLAFUR }), []);
  assert.equal(
    fixDeclension("Við viljum kynna Ólafi nýja kerfið.", { names: OLAFUR }),
    "Við viljum kynna Ólafi nýja kerfið.",
  );
  assert.deepEqual(checkDeclension("Við viljum kynna Ólaf fyrir liðinu.", { names: OLAFUR }), []);
  assert.deepEqual(checkDeclension("Kynntu Ólafi kerfið.", { names: OLAFUR }), []);
  assert.equal(fixDeclension("Við viljum kynna Baki.", { names: BAKI }), "Við viljum kynna Baka.");

  // Noun-homograph governors warn on possessive genitives and are never corrupted by fixDeclension.
  const homographGenitives = [
    ["Ákvörðun stjórnar Hrauns var skýr.", HRAUN],
    ["Þetta tókst án hjálpar Ólafs.", OLAFUR],
    ["Þetta er í valdi Ólafs.", OLAFUR],
    ["Kynnir Hrauns bauð gesti velkomna.", HRAUN],
    ["Fjöldi svara Hrauns jókst.", HRAUN],
  ];
  for (const [text, names] of homographGenitives) {
    const hits = checkDeclension(text, { names });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "warning", text);
    assert.doesNotMatch(hits[0].message, /undefined/, text);
    assert.equal(fixDeclension(text, { names }), text, text);
  }

  // True wrong cases after those same governors remain hard errors and still fix cleanly.
  assert.equal(fixDeclension("Hún hjálpar Ólaf.", { names: OLAFUR }), "Hún hjálpar Ólafi.");
  assert.equal(fixDeclension("Hún stjórnar Ólaf.", { names: OLAFUR }), "Hún stjórnar Ólafi.");
  assert.equal(fixDeclension("Hún valdi Ólafi.", { names: OLAFUR }), "Hún valdi Ólaf.");
  assert.equal(fixDeclension("Ég vil svara Ólaf.", { names: OLAFUR }), "Ég vil svara Ólafi.");
  assert.equal(fixDeclension("Ég vil svara Baki.", { names: BAKI }), "Ég vil svara Baka.");

  // Weak nominative adjective 'opna' after definite determiners is not treated as verb governor.
  const SAGA = [{ name: "Saga", pattern: "veikt-kvk-a" }];
  const KERFI = [{ name: "Kerfi", pattern: "sterkt-hk-i" }];
  for (const [text, names] of [
    ["Hin opna Saga er góð.", SAGA],
    ["Hin opna nýja Saga er góð.", SAGA],
    ["Þessi opna Saga er góð.", SAGA],
    ["Hið opna Hraun er fallegt.", HRAUN],
    ["Þetta opna Kerfi virkar vel.", KERFI],
  ]) {
    assert.deepEqual(checkDeclension(text, { names }), [], text);
    assert.equal(fixDeclension(text, { names }), text, text);
  }
  // Verb 'opna' without a nominative determiner still fires as an error.
  assert.equal(fixDeclension("Það er gott að opna Baki.", { names: BAKI }), "Það er gott að opna Baka.");
  assert.equal(fixDeclension("Opna Baki strax.", { names: BAKI }), "Opna Baka strax.");
});

test("formsOf rejects empty stems and whitespace-only names or forms", () => {
  assert.throws(() => formsOf({ name: "ur", pattern: "sterkt-kk-ur" }), /stem/);
  assert.throws(() => formsOf({ name: "ll", pattern: "sterkt-kk-ll" }), /stem/);
  assert.throws(() => formsOf({ name: "nn", pattern: "sterkt-kk-ll" }), /stem/);
  assert.throws(() => formsOf({ name: "i", pattern: "veikt-kk-i" }), /stem/);
  assert.throws(() => formsOf({ name: "a", pattern: "veikt-kvk-a" }), /stem/);
  assert.throws(() => formsOf({ name: "i", pattern: "sterkt-hk-i" }), /stem/);
  assert.throws(() => formsOf({ name: "   ", pattern: "sterkt-kk-0" }), /non-empty/);
  assert.throws(
    () => formsOf({ name: "X", forms: { nf: " ", þf: "X", þgf: "X", ef: "X" } }),
    /needs/,
  );
  assert.throws(
    () => formsOf({ name: "X", forms: { nf: "X", þf: "", þgf: "X", ef: "X" } }),
    /needs/,
  );
  assert.throws(
    () => checkDeclension("Kveðja frá ur.", { names: [{ name: "ur", pattern: "sterkt-kk-ur" }] }),
    /stem/,
  );
  assert.deepEqual(wrongFormsOf({ name: "i", pattern: "veikt-kk-i" }), []);
});

test("wrongFormHits is order-independent, respects cross-name valid forms, and isNom checks all candidates", () => {
  // Cross-name valid form exclusion: 'Böku' is a valid oblique form of 'Baka'.
  const bakiAndBaka = [
    { name: "Baki", pattern: "veikt-kk-i" },
    { name: "Baka", pattern: "veikt-kvk-a" },
  ];
  assert.deepEqual(checkDeclension("Kveðja frá Böku.", { names: bakiAndBaka }), []);
  assert.deepEqual(checkDeclension("Kveðja frá Böku.", { names: [...bakiAndBaka].reverse() }), []);
  // 'Bakan' is still invalid for both Baki and Baka.
  assert.equal(checkDeclension("Bakan svarar.", { names: bakiAndBaka }).length, 1);

  // Longest-first wrong-form match across names regardless of array order.
  const baki = { name: "Baki", pattern: "veikt-kk-i" };
  const bakiPro = {
    name: "Baki Pro",
    forms: { nf: "Baki Pro", þf: "Baka Pro", þgf: "Baka Pro", ef: "Baka Pro" },
    wrongForms: ["Böku Pro"],
  };
  for (const names of [[baki, bakiPro], [bakiPro, baki]]) {
    const hits = checkDeclension("Prófaðu Böku Pro.", { names });
    assert.equal(hits.length, 1, JSON.stringify(names));
    assert.equal(hits[0].found, "Böku Pro");
    assert.deepEqual(hits[0].expected, ["Baka Pro"]);
    assert.equal(fixDeclension("Prófaðu Böku Pro.", { names }), "Prófaðu Baka Pro.");
  }

  // isNom checks all candidates so V2 nominative warning does not depend on name order.
  const sol = { name: "Sól", pattern: "sterkt-kvk-0" };
  const solar = { name: "Sólar", pattern: "sterkt-kk-0" };
  for (const names of [[sol, solar], [solar, sol]]) {
    const hits = checkDeclension("Í dag svarar Sólar gestum.", { names });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].level, "warning");
  }
});

test("rules/governors.json is cached in src/declension.mjs and callers receive shallow copies", () => {
  // Warm cache once.
  const govA = defaultGovernors();
  const modA = defaultModifiers();
  const origGovLen = govA.length;
  const origModLen = modA.length;

  // Mutating returned arrays does not pollute the cache.
  govA.push({ word: "plat", cases: ["þf"] });
  modA.push("plat");
  assert.equal(defaultGovernors().length, origGovLen);
  assert.equal(defaultModifiers().length, origModLen);
  assert.notEqual(defaultGovernors(), defaultGovernors());
  assert.notEqual(defaultModifiers(), defaultModifiers());

  // Subsequent calls do not re-read rules/governors.json from disk.
  const origReadFileSync = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (...args) => {
    reads++;
    return origReadFileSync.apply(fs, args);
  };
  try {
    defaultGovernors();
    defaultModifiers();
    checkDeclension("Kveðja frá Baki.", { names: BAKI });
    fixDeclension("Kveðja frá Baki.", { names: BAKI });
  } finally {
    fs.readFileSync = origReadFileSync;
  }
  assert.equal(reads, 0, `expected 0 disk reads after cache warm-up, got ${reads}`);
});
