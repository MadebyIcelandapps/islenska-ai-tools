import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PRESETS, loadPreset, loadRules, checkStyle, rewriteStyle } from "../src/style.mjs";

const defaultRules = loadRules("is");
const presetRules = PRESETS.flatMap((p) => loadPreset(p));
const allRules = [...defaultRules, ...presetRules];
const evidenceFile = JSON.parse(fs.readFileSync(new URL("../rules/evidence.json", import.meta.url), "utf8"));
const evidence = evidenceFile.rules;
const review = evidenceFile.review;
const dropped = JSON.parse(fs.readFileSync(new URL("../rules/dropped.json", import.meta.url), "utf8")).dropped;
const DEFAULT_GROUPS = ["mistranslation", "calque", "grammar", "jargon"];
const REVIEW_GROUPS = ["coinage", "calque", "stiff", "grammar", "jargon", "ad-speak", "house", "contraction"];
const REMOVED_PERSONAL_IDS = [
  "long-dash",
  "smid",
  "skruna",
  "sjalfa",
  "gervigreind",
  "spjallmenni",
  "litil",
  "vsk",
  "honesty-as-selling-point",
  "easy-steps",
  "google-claim",
  "bara-ja",
  "pilot",
  "my-own-label",
  "slash-gender",
  "how-we-connect",
  "tol",
  "both-gender-double",
  "fragment-triplet",
  "negation-list",
];

test("3-layer split: 73 objective default rules ON, 75 opt-in preset rules OFF by default, 0 bundled house rules", () => {
  assert.equal(defaultRules.length, 73, `expected 73 default objective Icelandic rules, got ${defaultRules.length}`);
  assert.equal(presetRules.length, 75, `expected 75 opt-in preset rules, got ${presetRules.length}`);
  assert.equal(loadPreset("casual").length, 10);
  assert.equal(loadPreset("plain").length, 49);
  assert.equal(loadPreset("no-hype").length, 16);
  assert.deepEqual(loadRules("en"), []);

  for (const g of DEFAULT_GROUPS) assert.ok(defaultRules.some((r) => r.group === g), `no default rule in group ${g}`);
  for (const r of defaultRules) assert.ok(DEFAULT_GROUPS.includes(r.group), `${r.id}: unexpected default group ${r.group}`);

  assert.equal(fs.existsSync(new URL("../rules/is/01-house.json", import.meta.url)), false);
  assert.equal(fs.existsSync(new URL("../rules/is/04-stiff.json", import.meta.url)), false);
  assert.equal(fs.existsSync(new URL("../rules/is/05-contraction.json", import.meta.url)), false);
  assert.equal(fs.existsSync(new URL("../rules/is/08-ad-speak.json", import.meta.url)), false);
  assert.equal(fs.existsSync(new URL("../rules/en-house-style.json", import.meta.url)), false);

  const defaultIds = new Set(defaultRules.map((r) => r.id));
  const allIds = new Set(allRules.map((r) => r.id));
  assert.equal(allIds.size, allRules.length, "duplicate rule id across default and presets");

  // Layer 3: personal/brand house rules are completely absent from default and all presets.
  for (const id of REMOVED_PERSONAL_IDS) {
    assert.equal(allIds.has(id), false, `removed personal rule ${id} must not be bundled`);
  }
  assert.equal(allRules.some((r) => r.basis === "house"), false, "no bundled public rule should have basis: house");

  // Layer 2: tone presets are strictly OFF in loadRules("is") and strictly warning-only when opted in.
  for (const r of presetRules) {
    assert.equal(defaultIds.has(r.id), false, `preset rule ${r.id} must not be in default loadRules("is")`);
    assert.equal(r.severity, "warning", `opt-in preset rule ${r.id} must be warning-only`);
  }
  assert.equal(defaultIds.has("uncontracted-vilt"), false);
  assert.equal(defaultIds.has("vinsamlegast"), false);
  assert.equal(defaultIds.has("virdingarfyllst"), false);
  assert.equal(defaultIds.has("smaforrit"), false);
  assert.equal(defaultIds.has("rafpostur"), false);
  assert.equal(defaultIds.has("uppgotvadu"), false);
  assert.equal(defaultIds.has("exclaim-double"), false);
  assert.equal(defaultIds.has("talk-to-us"), false);
  assert.equal(defaultIds.has("how-sounds"), false);
  assert.equal(defaultIds.has("hvar-get-eg-fundid"), false);
  assert.equal(defaultIds.has("great-question"), false);
  assert.equal(defaultIds.has("great-choice"), false);
  assert.equal(defaultIds.has("paste-limdu"), false);
});

test("ordinary valid Icelandic and personal/tone examples produce zero hits by default and stay unchanged under rewriteStyle", () => {
  const naturalLines = [
    "Vilt þú bóka herbergi?",
    "Ert þú að leita að gistingu?",
    "Góð spurning! Ferðin tekur tvo tíma.",
    "Gott val! Ég skrái það.",
    "Frábær spurning! Ferðin tekur tvo tíma.",
    "Frábært val! Ég skrái það.",
    "Við notum band til að draga saman pokann.",
    "Límdu inn myndina í albúmið.",
    "Límdu inn textann hér.",
    "Talaðu við okkur á íslensku.",
    "Við sökum hann um þjófnað.",
    "Límið er þornað.",
    "Límdu myndina á blaðið.",
    "Domaine de la Romanée-Conti er franskt vín.",
    "Hvernig hljómar þetta lag?",
    "Hvar get ég fundið lyklana mína?",
    "Virðingarfyllst, Anna.",
    "Ég sótti smáforritið.",
    "Sendu mér tölvupóstfang og rafpóst.",
    "Takk!!",
    "Vinsamlegast sendu mér svar.",
    "Kannaðu hvort hurðin sé læst.",
    "Heimilisfangið er rangt.",
    "Þetta er smíðað á Íslandi.",
    "Lítil fyrirtæki geta notað gervigreind og spjallmenni.",
    "Verð — 24.900 kr.",
    "Þú borgar þegar þú ert sátt(ur) eða búin/n.",
    "Taktu sjálfu við fossinn.",
    "Byrjaðu í þremur einföldum skrefum.",
    "Rautt ljós. Sveitt. Alvöru.",
    "Ekki verð, ekki aldurstakmark, ekki tíma.",
  ];
  for (const line of naturalLines) {
    assert.deepEqual(checkStyle(line, { rules: defaultRules, scope: "product" }), [], `unexpected default hit on: ${line}`);
    assert.equal(rewriteStyle(line, { rules: defaultRules, scope: "product" }), line, `default rewrite altered: ${line}`);
  }
});

test("unsafe false positives remain protected even when all opt-in presets are enabled, and presets never auto-rewrite", () => {
  const protectedLines = [
    "Góð spurning! Ferðin tekur tvo tíma.",
    "Gott val! Ég skrái það.",
    "Við notum band til að draga saman pokann.",
    "Límdu inn myndina í albúmið.",
    "Talaðu við okkur á íslensku.",
    "Við sökum hann um þjófnað.",
    "Límið er þornað.",
    "Límdu myndina á blaðið.",
    "Domaine de la Romanée-Conti er franskt vín.",
    "Hvernig hljómar þetta lag?",
    "Kannaðu hvort hurðin sé læst.",
    "Heimilisfangið er rangt.",
  ];
  for (const line of protectedLines) {
    assert.deepEqual(checkStyle(line, { rules: allRules, scope: "product" }), [], `false positive with presets on: ${line}`);
    assert.equal(rewriteStyle(line, { rules: allRules, scope: "product" }), line, `preset rewrite altered: ${line}`);
  }

  // Opt-in preset rules are strictly warning-only and NEVER auto-rewrite, even when their replace maps exist.
  const presetWarningOnlyLines = [
    "Vilt þú bóka herbergi?",
    "Sendu okkur rafpóst.",
    "Talaðu við okkur ef þú vilt vita meira.",
    "Ferðinni er aflýst sökum veðurs.",
    "Límdu inn textann hér.",
  ];
  for (const line of presetWarningOnlyLines) {
    assert.ok(checkStyle(line, { rules: allRules, scope: "product" }).length >= 1, `expected warning on: ${line}`);
    assert.equal(rewriteStyle(line, { rules: allRules, scope: "product" }), line, `warning-only preset altered: ${line}`);
  }
});

for (const r of allRules) {
  test(`${r.id}: says why, what to say instead, where it came from and what backs it`, () => {
    assert.ok(r.why.length >= 20, "why is too short");
    assert.ok(r.suggest, "no natural alternative");
    assert.ok(["native", "grammar", "ai"].includes(r.basis), `basis ${r.basis}`);
    assert.ok(["owner", "ours", "ai"].includes(r.origin), `origin ${r.origin}`);
    assert.equal(r.lang, "is");
    assert.equal(r.why.includes("\u2014"), false, `${r.id}: em dash in why`);
    assert.equal(r.suggest.includes("\u2014"), false, `${r.id}: em dash in suggest`);
  });
  for (const bad of r.examples?.bad ?? []) {
    test(`${r.id}: caught under lang auto with trimmed match: ${bad}`, () => {
      const hits = checkStyle(bad, { rules: [r], scope: "product", lang: "auto" }).filter((h) => h.rule === r.id);
      assert.ok(hits.length > 0, `lang: "auto" missed ${r.id} on: ${bad}`);
      for (const h of hits) {
        assert.equal(/^\s|\s$/.test(h.match), false, `${r.id} match has leading or trailing whitespace: ${JSON.stringify(h.match)}`);
      }
    });
  }
  if (r.basis === "native") {
    test(`${r.id}: recent native Icelandic backs it (natural form at least twice as common since 2018)`, () => {
      const e = evidence[r.id];
      assert.ok(e, "no counts: run node scripts/native-evidence.mjs");
      assert.equal(e.flaggedQuery, r.evidence.flagged, "the flagged query changed since the counts were taken");
      assert.equal(e.naturalQuery, r.evidence.natural, "the natural query changed since the counts were taken");
      assert.ok(e.natural.recent >= 10, `natural form only ${e.natural.recent} times since 2018`);
      assert.ok(e.natural.recent >= 2 * e.flagged.recent, `flagged ${e.flagged.recent} vs natural ${e.natural.recent} since 2018`);
    });
  }
}

test("rules/evidence.json#review records all 166 baseline rules accurately across default, opt-in presets, dropped and removed", () => {
  assert.ok(review && typeof review === "object", "missing review section in rules/evidence.json");
  assert.equal(review.baselineCount, 166);
  const decisions = review.decisions ?? {};
  const entries = Object.entries(decisions);
  assert.equal(entries.length, 166, `expected 166 baseline decisions, got ${entries.length}`);

  const defaultIds = new Set(defaultRules.map((r) => r.id));
  const presetIds = new Set(presetRules.map((r) => r.id));
  const allIds = new Set(allRules.map((r) => r.id));
  const droppedById = new Map(dropped.map((d) => [d.id, d]));
  let keep = 0;
  let fix = 0;
  let optIn = 0;
  let drop = 0;
  let remove = 0;
  for (const [id, d] of entries) {
    assert.ok(["KEEP", "FIX", "OPT_IN", "DROP", "REMOVE"].includes(d.action), `${id}: invalid action ${d.action}`);
    assert.ok(REVIEW_GROUPS.includes(d.group), `${id}: invalid group ${d.group}`);
    assert.ok(typeof d.reason === "string" && d.reason.length >= 10, `${id}: needs a reason`);
    assert.equal(d.reason.includes("\u2014"), false, `${id}: em dash in review reason`);
    if (d.action === "KEEP") {
      keep++;
      assert.ok(defaultIds.has(id), `KEEP rule ${id} is missing from default rules`);
    } else if (d.action === "FIX") {
      fix++;
      assert.ok(defaultIds.has(id), `FIX rule ${id} is missing from default rules`);
    } else if (d.action === "OPT_IN") {
      optIn++;
      assert.ok(!defaultIds.has(id), `OPT_IN rule ${id} must not be in default rules`);
      assert.ok(presetIds.has(id), `OPT_IN rule ${id} is missing from opt-in presets`);
    } else if (d.action === "DROP") {
      drop++;
      assert.ok(!allIds.has(id), `DROP rule ${id} is still active`);
      const entry = droppedById.get(id);
      assert.ok(entry, `DROP rule ${id} missing from rules/dropped.json`);
      assert.ok(entry.reviewed, `DROP rule ${id} missing reviewed date in dropped.json`);
      assert.ok(entry.reviewReason, `DROP rule ${id} missing reviewReason in dropped.json`);
      assert.equal(entry.evidenceRef, "rules/evidence.json", `DROP rule ${id} must reference rules/evidence.json instead of duplicating counts`);
      assert.equal(entry.counts, undefined, `DROP rule ${id} should not duplicate counts already stored in rules/evidence.json`);
    } else {
      remove++;
      assert.ok(!allIds.has(id), `REMOVE rule ${id} is still active`);
      assert.ok(!droppedById.has(id), `REMOVE personal rule ${id} should not be stored in rules/dropped.json`);
    }
  }
  const added = [...allIds].filter((id) => !decisions[id]).length;
  assert.equal(review.summary.keep, keep);
  assert.equal(review.summary.fix, fix);
  assert.equal(review.summary.optIn, optIn);
  assert.equal(review.summary.drop, drop);
  assert.equal(review.summary.remove, remove);
  assert.equal(review.summary.added, added);
  assert.equal(review.summary.defaultTotal, defaultRules.length);
  assert.equal(review.summary.presetTotal, presetRules.length);
  assert.equal(review.summary.activeTotal, allRules.length);
  assert.equal(keep + fix + optIn + drop + remove, 166);
  assert.equal(keep + fix + added, defaultRules.length);
  assert.equal(optIn, presetRules.length);
});

test("new AI-Icelandic grammar rules are present in defaults with honest grammar basis", () => {
  const byId = new Map(defaultRules.map((r) => [r.id, r]));
  const expected = [
    "mer-vantar",
    "mer-dreymdi",
    "thakka-thig",
    "hjalpa-thig",
    "treysta-thig",
    "spyrja-ther",
    "i-islandi",
    "samband-til",
    "i-stadin-typo",
    "thessvegna-joined",
    "afhverju-joined",
    "engann-typo",
    "a-medan-ad",
  ];
  for (const id of expected) {
    const r = byId.get(id);
    assert.ok(r, `missing new rule ${id}`);
    assert.equal(r.basis, "grammar");
    assert.equal(r.origin, "ai");
  }
});

test("RESEARCH.md has no em dashes and documents the native rule-by-rule review", () => {
  const research = fs.readFileSync(new URL("../RESEARCH.md", import.meta.url), "utf8");
  assert.equal(research.includes("\u2014"), false, "RESEARCH.md must not contain em dashes");
  assert.match(research, /Native rule-by-rule review/);
});

test("no rule in defaults or presets produces leading or trailing whitespace in any bad-example match", () => {
  for (const r of allRules) {
    for (const bad of r.examples?.bad ?? []) {
      const hits = checkStyle(bad, { rules: [r], scope: "product" }).filter((h) => h.rule === r.id);
      assert.ok(hits.length > 0, `${r.id} missed bad example: ${bad}`);
      for (const h of hits) {
        assert.equal(/^\s|\s$/.test(h.match), false, `${r.id} match has leading or trailing whitespace: ${JSON.stringify(h.match)}`);
      }
    }
  }
});

test("no rule the corpus contradicted is back in the list and dropped counts or evidenceRef entries are numeric", () => {
  const active = new Set(allRules.map((r) => r.id));
  assert.ok(dropped.length > 0);
  const assertNumericCounts = (label, obj) => {
    for (const side of ["flagged", "natural"]) {
      for (const span of ["recent", "all"]) {
        const val = obj?.[side]?.[span];
        assert.equal(typeof val, "number", `${label}.${side}.${span} must be a number, got ${typeof val} (${JSON.stringify(val)})`);
        assert.ok(Number.isFinite(val) && Number.isInteger(val) && val >= 0, `${label}.${side}.${span} must be a finite non-negative integer, got ${val}`);
      }
    }
  };
  for (const d of dropped) {
    assert.ok(!active.has(d.id), `${d.id} was dropped for lack of evidence`);
    assert.ok(d.counts !== undefined || d.evidenceRef === "rules/evidence.json", `${d.id} must have counts or evidenceRef: "rules/evidence.json"`);
    if (d.counts !== undefined) {
      assertNumericCounts(`${d.id}.counts`, d.counts);
    }
    if (d.evidenceRef !== undefined) {
      assert.equal(d.evidenceRef, "rules/evidence.json", `${d.id}: unexpected evidenceRef ${JSON.stringify(d.evidenceRef)}`);
      const ref = evidence[d.id];
      assert.ok(ref, `${d.id}: evidenceRef points to rules/evidence.json but rules.${d.id} is missing`);
      assertNumericCounts(`evidence.rules.${d.id}`, ref);
      assert.equal(ref.flaggedQuery, d.evidence?.flagged, `${d.id}: flaggedQuery mismatch with rules/evidence.json`);
      assert.equal(ref.naturalQuery, d.evidence?.natural, `${d.id}: naturalQuery mismatch with rules/evidence.json`);
    }
  }
});
