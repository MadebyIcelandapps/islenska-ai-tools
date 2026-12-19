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

const VAKI = [{ name: "Vaki", pattern: "veikt-kk-i" }];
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
  const hits = core.checkDeclension("Kveðja frá nýja Vaki.", {
    names: VAKI,
    governors: [{ word: "frá", cases: ["þgf"] }],
    modifiers: ["nýja"],
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].modifier, "nýja");
  assert.deepEqual(hits[0].expected, ["Vaka"]);
  // Empty governors list does not crash or match falsely.
  assert.deepEqual(core.checkDeclension("Kveðja frá Vaki.", { names: VAKI, governors: [] }), []);
});

test("weak masculine in -i: Vaki, Vaka, Vaka, Vaka", () => {
  assert.deepEqual(formsOf({ name: "Vaki", pattern: "veikt-kk-i" }), { nf: "Vaki", þf: "Vaka", þgf: "Vaka", ef: "Vaka" });
  assert.deepEqual(formsOf({ name: "Bragi", pattern: "veikt-kk-i" }), { nf: "Bragi", þf: "Braga", þgf: "Braga", ef: "Braga" });
  assert.deepEqual(formsOf({ name: "VAKI", pattern: "veikt-kk-i" }), { nf: "VAKI", þf: "VAKA", þgf: "VAKA", ef: "VAKA" });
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
  assert.throws(() => formsOf({ name: "Vaki", pattern: "veikt-kvk-a" }), /ending in -a/);
  assert.throws(() => formsOf({ name: "Jón", pattern: "sterkt-kk-ur" }), /ending in -ur/);
  assert.throws(() => formsOf({ name: "Jón", pattern: "sterkt-kk-ll" }), /ending in -ll or -nn/);
  assert.throws(() => formsOf({ name: "Hraun", pattern: "sterkt-hk-i" }), /ending in -i/);
  assert.throws(() => formsOf({ name: "Vaki", pattern: "unknown-pattern" }), /pattern/);
});

for (const [line, want] of [
  ["Takk fyrir að prófa Vaki.", "Vaka"],
  ["Svar frá Vaki á vefnum.", "Vaka"],
  ["Þú getur prófað Vaki í dag.", "Vaka"],
  ["Spurningar um Vaki?", "Vaka"],
  ["Ekkert gerist án Vaki.", "Vaka"],
  ["Skrifaðu til\nVaki.", "Vaka"],
  ["PRÓFAÐU VAKI", "VAKA"],
]) {
  test(`catches: ${JSON.stringify(line)}`, () => {
    const hits = checkDeclension(line, { names: VAKI });
    assert.equal(hits.length, 1, JSON.stringify(hits));
    assert.equal(hits[0].level, "error");
    assert.deepEqual(hits[0].expected, [want]);
  });
}

for (const line of [
  "Vaki svarar gestum allan sólarhringinn.",
  "Takk fyrir að prófa Vaka.",
  "Svar frá Vaka.",
  "Farðu á vaki.chat til að sjá meira.",
  "Skoðaðu https://vaki.chat/um Vaki",
  "Try Vaki, with Vaki, from Vaki.",
  "Um Vaki-spjallið: það er opið.",
  "Það er gott að vaka lengi.",
  "Svar frá VakiSupport.",
]) {
  test(`leaves alone: ${JSON.stringify(line)}`, () => {
    assert.deepEqual(checkDeclension(line, { names: VAKI }).filter((h) => h.level === "error"), []);
  });
}

test("ambiguous governors warn on nominative: 'við Vaki' and 'Á Vaki að svara?'", () => {
  const vidHits = checkDeclension("Við Vaki svörum saman.", { names: VAKI });
  assert.equal(vidHits.length, 1);
  assert.equal(vidHits[0].level, "warning");
  assert.match(vidHits[0].message, /pronoun/);

  const aHits = checkDeclension("Á Vaki að svara þessu?", { names: VAKI });
  assert.equal(aHits.length, 1);
  assert.equal(aHits[0].level, "warning");
  assert.match(aHits[0].message, /eiga/);
  assert.equal(fixDeclension("Á Vaki að svara þessu?", { names: VAKI }), "Á Vaki að svara þessu?");
});

test("line and column point at the name", () => {
  const [hit] = checkDeclension("Halló.\nTakk fyrir að prófa Vaki.", { names: VAKI });
  assert.equal(hit.line, 2);
  assert.equal(hit.column, 21);
  assert.equal(hit.found, "Vaki");
});

test("feminine name: frá Saga is wrong, frá Sögu is right", () => {
  const names = [{ name: "Saga", pattern: "veikt-kvk-a" }];
  assert.deepEqual(checkDeclension("Kveðja frá Saga.", { names })[0].expected, ["Sögu"]);
  assert.deepEqual(checkDeclension("Kveðja frá Sögu.", { names }), []);
});

test("Vöku, Vakan, ALL-CAPS wrong forms, and custom wrongForms", () => {
  for (const [text, found, want] of [
    ["Kveðja frá Vöku.", "Vöku", "Vaka"],
    ["Prófaðu Vöku í dag.", "Vöku", "Vaka"],
    ["Vöku svarar ekki.", "Vöku", "Vaka"],
    ["Vakan svarar gestum.", "Vakan", "Vaka"],
    ["Spurðu Vökuna.", "Vökuna", "Vaka"],
    ["Í stjórnborði Vökunnar.", "Vökunnar", "Vaka"],
    ["PRÓFAÐU VÖKU", "VÖKU", "VAKA"],
  ]) {
    const hits = checkDeclension(text, { names: VAKI });
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].level, "error", text);
    assert.equal(hits[0].found, found, text);
    assert.deepEqual(hits[0].expected, [want], text);
  }
  assert.equal(fixDeclension("Kveðja frá Vöku.", { names: VAKI }), "Kveðja frá Vaka.");
  assert.equal(fixDeclension("PRÓFAÐU VÖKU", { names: VAKI }), "PRÓFAÐU VAKA");

  // ALL-CAPS name yields properly uppercased wrong forms, never mixed-case "VÖKu".
  const upperWrong = wrongFormsOf({ name: "VAKI", pattern: "veikt-kk-i" });
  assert.ok(upperWrong.includes("VÖKU"));
  assert.ok(upperWrong.includes("VAKAN"));
  assert.ok(upperWrong.includes("VÖKUNNAR"));
  for (const w of upperWrong) {
    assert.equal(w, w.toUpperCase(), `expected uppercase wrongForm, got ${w}`);
  }

  // Lowercase "vöku" stays untouched unless anyCase: true.
  assert.deepEqual(checkDeclension("Kveðja frá Vaka. Vaki svarar. Hún var á vöku.", { names: VAKI }), []);
  assert.equal(
    checkDeclension("Hún var á vöku.", { names: [{ name: "Vaki", pattern: "veikt-kk-i", anyCase: true }] }).length,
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
    { name: "Vaki", pattern: "veikt-kk-i" },
    { name: "Vaki Pro", forms: { nf: "Vaki Pro", þf: "Vaka Pro", þgf: "Vaka Pro", ef: "Vaka Pro" } },
  ];
  const [hit] = checkDeclension("Kveðja frá Vaki Pro.", { names: pro });
  assert.equal(hit.found, "Vaki Pro");
  assert.deepEqual(hit.expected, ["Vaka Pro"]);
  assert.equal(fixDeclension("Kveðja frá Vaki Pro.", { names: pro }), "Kveðja frá Vaka Pro.");

  const [nlHit] = checkDeclension("Kveðja frá Vaki\nPro.", { names: pro });
  assert.equal(nlHit.found, "Vaki\nPro");
  assert.deepEqual(nlHit.expected, ["Vaka Pro"]);

  // HTML fileName ignores scripts, styles, comments, and tag attributes while keeping exact indices.
  const html = [
    "<!doctype html>",
    "<style>/* frá Vaki */</style>",
    "<script>const x = 'prófaðu Vaki';</script>",
    "<!-- án Vaki -->",
    '<p data-tip="frá Vaki">Takk fyrir að prófa <b>Vaki</b>.</p>',
  ].join("\n");
  const htmlHits = checkDeclension(html, { names: VAKI, fileName: "page.html" });
  assert.equal(htmlHits.length, 1, JSON.stringify(htmlHits));
  assert.equal(htmlHits[0].line, 5);
  assert.equal(htmlHits[0].found, "Vaki");
  assert.equal(
    fixDeclension(html, { names: VAKI, fileName: "page.html" }),
    html.replace("<b>Vaki</b>", "<b>Vaka</b>"),
  );
});

test("intervening adjectives and modifiers are caught and fixed without false positives", () => {
  const caught = [
    ["Kveðja frá nýja Vaki.", VAKI, "frá", "nýja", ["Vaka"], "Kveðja frá nýja Vaka."],
    ["Þú getur prófað nýja Vaki í dag.", VAKI, "prófað", "nýja", ["Vaka"], "Þú getur prófað nýja Vaka í dag."],
    ["Hjá nýja Vaki er allt skýrt.", VAKI, "Hjá", "nýja", ["Vaka"], "Hjá nýja Vaka er allt skýrt."],
    ["Hjá okkar nýja Vaki.", VAKI, "Hjá", "okkar nýja", ["Vaka"], "Hjá okkar nýja Vaka."],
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
  const opnaHits = checkDeclension("Það er auðvelt að opna Vaki.", { names: VAKI });
  assert.equal(opnaHits.length, 1);
  assert.equal(opnaHits[0].level, "error");
  assert.equal(opnaHits[0].governor, "opna");
  assert.deepEqual(opnaHits[0].expected, ["Vaka"]);

  const opnaModHits = checkDeclension("Það er auðvelt að opna nýja Vaki.", { names: VAKI });
  assert.equal(opnaModHits.length, 1);
  assert.equal(opnaModHits[0].level, "error");
  assert.equal(opnaModHits[0].governor, "opna");
  assert.equal(opnaModHits[0].modifier, "nýja");
  assert.deepEqual(opnaModHits[0].expected, ["Vaka"]);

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
  const inlineHtml = "<p>Hjá <em>nýja</em> <b>Vaki</b> og <i>Vöku</i>.</p>";
  assert.equal(
    fixDeclension(inlineHtml, { names: VAKI, fileName: "page.html" }),
    "<p>Hjá <em>nýja</em> <b>Vaka</b> og <i>Vaka</i>.</p>",
  );

  // Critical false-positive guard: non-modifier words between preposition and subject must give 0 errors.
  const clean = [
    ["Í dag svarar Vaki strax.", VAKI],
    ["Á vefnum svarar Vaki gestum.", VAKI],
    ["Á morgun kemur Vaki.", VAKI],
    ["Frá upphafi hefur Vaki svarað.", VAKI],
    ["Með tímanum verður Vaki betri.", VAKI],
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
    ["Hafðu samband við Vaki.", VAKI, "samband við", ["Vaka"]],
    ["Ég tala við Ólafur.", OLAFUR, "tala við", ["Ólaf"]],
    ["Hún spjallar við Ólafi.", OLAFUR, "spjallar við", ["Ólaf"]],
    ["Þetta er í boði Hraun.", HRAUN, "í boði", ["Hrauns"]],
    ["Þetta er á vegum Ólafur.", OLAFUR, "á vegum", ["Ólafs"]],
    ["Þetta er fyrir hönd Lind.", LIND, "fyrir hönd", ["Lindar"]],
    ["Hún fékk aðgang að Vaki.", VAKI, "aðgang að", ["Vaka"]],
    ["Hún leitar að Ólafur.", OLAFUR, "leitar að", ["Ólafi"]],
    ["Við bíðum, eða betra: að bíða eftir Ólafur.", OLAFUR, "bíða eftir", ["Ólafi"]],
    ["Skoðaðu Vaki í dag.", VAKI, "Skoðaðu", ["Vaka"]],
    ["Veldu Ólafi rétt.", OLAFUR, "Veldu", ["Ólaf"]],
    ["Fylgdu Vaki hér.", VAKI, "Fylgdu", ["Vaka"]],
    ["Svaraðu Ólafur strax.", OLAFUR, "Svaraðu", ["Ólafi"]],
    ["Kynnast Vaki betur.", VAKI, "Kynnast", ["Vaka"]],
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
  assert.deepEqual(checkDeclension("Ég hef tengt Vaki.", { names: VAKI })[0].expected, ["Vaka"]);
});

test("fixDeclension fixes errors with one answer and keeps warnings", () => {
  const text = "Takk fyrir að prófa Vaki! Svar frá Vaki. Við Vaki tölum saman. Sjá vaki.chat";
  assert.equal(fixDeclension(text, { names: VAKI }), "Takk fyrir að prófa Vaka! Svar frá Vaka. Við Vaki tölum saman. Sjá vaki.chat");
});

test("a custom governor list replaces the bundled one", () => {
  const governors = [{ word: "hæ", cases: ["þf"] }];
  assert.equal(checkDeclension("hæ Vaki", { names: VAKI, governors }).length, 1);
  assert.equal(checkDeclension("frá Vaki", { names: VAKI, governors }).length, 0);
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
