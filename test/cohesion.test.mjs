import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../src/tokenize.mjs";
import { buildHeadIndex } from "../src/declension-v2.mjs";
import { checkCohesion } from "../src/cohesion.mjs";

const headsData = JSON.parse(fs.readFileSync(new URL("../rules/compound-heads.json", import.meta.url), "utf8"));
const splitData = JSON.parse(fs.readFileSync(new URL("../rules/split-compounds.json", import.meta.url), "utf8"));
const headIndex = buildHeadIndex(headsData);

test("src/cohesion.mjs has zero node:* imports", () => {
  const src = fs.readFileSync(new URL("../src/cohesion.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
});

test("Layer A curated split compounds catch all inflections and preserve capitalization", () => {
  const cases = [
    ["Við notum nýtt bókunar kerfi.", "bókunarkerfi", "error", true],
    ["Breytingin er í bókunar kerfinu.", "bókunarkerfinu", "error", true],
    ["Opnunar tímar á laugardögum.", "Opnunartímar", "error", true],
    ["Ný net verslun opnar í haust.", "netverslun", "error", true],
    ["Sendu mér tölvu póst í dag.", "tölvupóst", "error", true],
    ["Sjáðu nýjan verð lista á síðunni.", "verðlista", "error", true],
    ["Góð persónu vernd skiptir máli.", "persónuvernd", "error", true],
    ["Okkar starfs fólk svarar fljótt.", "starfsfólk", "error", true],
    ["Við bjóðum góða viðskiptavina þjónustu.", "viðskiptavinaþjónustu", "warning", false],
  ];
  for (const [text, expected, sev, safe] of cases) {
    const hits = checkCohesion(tokenize(text), { headIndex, splitData });
    const sc = hits.filter((h) => h.category === "split-compound");
    assert.equal(sc.length, 1, `expected 1 split-compound hit for "${text}", got ${JSON.stringify(sc)}`);
    assert.equal(sc[0].severity, sev);
    assert.equal(sc[0].safeToAutoFix, safe);
    assert.equal(sc[0].replacement, safe ? expected : null);
    assert.ok(sc[0].suggest.includes(expected));
  }
});

test("Layer B productive linking-stem split compound warns without auto-fixing", () => {
  const hits = checkCohesion(tokenize("Góð vetrar ferð um landið."), { headIndex, splitData });
  const sc = hits.filter((h) => h.category === "split-compound");
  assert.equal(sc.length, 1);
  assert.equal(sc[0].severity, "warning");
  assert.equal(sc[0].safeToAutoFix, false);
  assert.equal(sc[0].suggest, "vetrarferð");
});

test("all five split-compound false-positive guards hold", () => {
  const safeTexts = [
    // 1. Valid definite genitives and genitive prepositions
    "bókunarinnar kerfi er tilbúið.",
    "Þetta er vegna bókunar kerfisins.",
    "Þetta er til þjónustu síðunnar.",
    // 2. Verb / predicate homographs & adjectives
    "Ég verð að fara núna.",
    "Það er nýja síða fyrirtækisins.",
    "Ég bóka kerfi fyrir gesti.",
    // 3. Direct object + adverbial
    "Við bjóðum upp á vöru daglega.",
    // 4. Coordinated suspensive hyphen
    "Inn- og útritun fer fram í móttöku.",
    "Opnunar- og lokunartími er á síðunni.",
    // 5. Structural / newline / block / capitalized proper noun boundaries
    "Opnunar\ntími er kl. 09:00.",
    "Starfs Kári vinnur á net Google.",
    "<h1>Bókunar</h1><p>kerfi fyrir gesti.</p>",
  ];
  for (const text of safeTexts) {
    const format = text.startsWith("<") ? "html" : "plain";
    const hits = checkCohesion(tokenize(text, { format }), { headIndex, splitData }).filter(
      (h) => h.category === "split-compound",
    );
    assert.deepEqual(hits, [], `unexpected split-compound hit on: ${text}`);
  }
});

test("paragraph-level pronoun gender tracker warns on English 'it' -> 'það' drift and respects all six skip cases", () => {
  // Positive cases (warning, safeToAutoFix: false)
  const f1 = checkCohesion(tokenize("Bókunin er gild. Það gildir í viku."), { headIndex, splitData });
  const p1 = f1.filter((h) => h.category === "pronoun-cohesion");
  assert.equal(p1.length, 1, JSON.stringify(f1));
  assert.equal(p1[0].severity, "warning");
  assert.equal(p1[0].safeToAutoFix, false);
  assert.match(p1[0].suggest, /Hún/);

  const f2 = checkCohesion(tokenize("Tölvupósturinn er sendur. Það kemur bráðum."), { headIndex, splitData });
  const p2 = f2.filter((h) => h.category === "pronoun-cohesion");
  assert.equal(p2.length, 1);
  assert.match(p2[0].suggest, /Hann/);

  // All 6 mandatory skip cases must produce 0 pronoun-cohesion warnings
  const safeDiscourse = [
    // 1. Dummy / expletive það + að clause
    "Bókunin er skýr. Það er auðvelt að breyta henni.",
    "Síðan er opin. Það tekur 5 mínútur að skrá sig.",
    // 2. Existential / presentational það
    "Ferðin hefst kl. 09:00. Það eru tvö herbergi laus.",
    // 3. Weather / impersonal
    "Ferðin er á morgun. Það rignir úti.",
    // 4. Event / propositional evaluation
    "Bókunin féll niður. Það var leitt.",
    // 5. Competing neuter referent in window (kerfið is hk!)
    "Bókunin er í kerfinu. Það virkar aftur.",
    // 6. Neuter plural definite "-in" (börnin, húsin, kerfin) — NOT kvk singular!
    "Börnin eru mætt. Það gildir um alla.",
    "Húsin eru opin. Það er tilbúið.",
    // 7. Paragraph reset
    "Bókunin er gild.\n\nÞað gildir í viku.",
    // 8. Quoted speech
    "Bókunin er gild. „Það gildir í viku.“",
  ];
  for (const text of safeDiscourse) {
    const hits = checkCohesion(tokenize(text), { headIndex, splitData }).filter(
      (h) => h.category === "pronoun-cohesion",
    );
    assert.deepEqual(hits, [], `unexpected pronoun-cohesion warning on: ${text}`);
  }
});
