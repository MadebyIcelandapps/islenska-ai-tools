import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadRules, checkStyle } from "../src/style.mjs";

const rules = loadRules("is");
const evidenceFile = JSON.parse(fs.readFileSync(new URL("../rules/evidence.json", import.meta.url), "utf8"));
const evidence = evidenceFile.rules;
const review = evidenceFile.review;
const dropped = JSON.parse(fs.readFileSync(new URL("../rules/dropped.json", import.meta.url), "utf8")).dropped;
const GROUPS = ["house", "coinage", "calque", "stiff", "contraction", "grammar", "jargon", "ad-speak"];

test("the Icelandic list is extensive: at least 150 rules in the eight groups", () => {
  assert.ok(rules.length >= 150, `only ${rules.length} rules`);
  for (const g of GROUPS) assert.ok(rules.some((r) => r.group === g), `no rule in group ${g}`);
  for (const r of rules) assert.ok(GROUPS.includes(r.group), `${r.id}: unknown group ${r.group}`);
});

for (const r of rules) {
  test(`${r.id}: says why, what to say instead, where it came from and what backs it`, () => {
    assert.ok(r.why.length >= 20, "why is too short");
    assert.ok(r.suggest, "no natural alternative");
    assert.ok(["native", "house", "grammar"].includes(r.basis), `basis ${r.basis}`);
    assert.ok(["owner", "ours", "ai"].includes(r.origin), `origin ${r.origin}`);
    assert.equal(r.lang, "is");
    assert.equal(r.why.includes("\u2014"), false, `${r.id}: em dash in why`);
    assert.equal(r.suggest.includes("\u2014"), false, `${r.id}: em dash in suggest`);
  });
  for (const bad of r.examples?.bad ?? []) {
    test(`${r.id}: caught under lang auto with trimmed match: ${bad}`, () => {
      const hits = checkStyle(bad, { rules, scope: "product", lang: "auto" }).filter((h) => h.rule === r.id);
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

test("rules/evidence.json#review records all 166 baseline rules accurately", () => {
  assert.ok(review && typeof review === "object", "missing review section in rules/evidence.json");
  assert.equal(review.baselineCount, 166);
  const decisions = review.decisions ?? {};
  const entries = Object.entries(decisions);
  assert.equal(entries.length, 166, `expected 166 baseline decisions, got ${entries.length}`);

  const activeIds = new Set(rules.map((r) => r.id));
  const droppedById = new Map(dropped.map((d) => [d.id, d]));
  let keep = 0;
  let fix = 0;
  let drop = 0;
  for (const [id, d] of entries) {
    assert.ok(["KEEP", "FIX", "DROP"].includes(d.action), `${id}: invalid action ${d.action}`);
    assert.ok(GROUPS.includes(d.group), `${id}: invalid group ${d.group}`);
    assert.ok(typeof d.reason === "string" && d.reason.length >= 10, `${id}: needs a reason`);
    assert.equal(d.reason.includes("\u2014"), false, `${id}: em dash in review reason`);
    if (d.action === "KEEP") {
      keep++;
      assert.ok(activeIds.has(id), `KEEP rule ${id} is missing from active rules`);
    } else if (d.action === "FIX") {
      fix++;
      assert.ok(activeIds.has(id), `FIX rule ${id} is missing from active rules`);
    } else {
      drop++;
      assert.ok(!activeIds.has(id), `DROP rule ${id} is still active`);
      const entry = droppedById.get(id);
      assert.ok(entry, `DROP rule ${id} missing from rules/dropped.json`);
      assert.ok(entry.reviewed, `DROP rule ${id} missing reviewed date in dropped.json`);
      assert.ok(entry.reviewReason, `DROP rule ${id} missing reviewReason in dropped.json`);
      assert.equal(entry.evidenceRef, "rules/evidence.json", `DROP rule ${id} must reference rules/evidence.json instead of duplicating counts`);
      assert.equal(entry.counts, undefined, `DROP rule ${id} should not duplicate counts already stored in rules/evidence.json`);
    }
  }
  const added = [...activeIds].filter((id) => !decisions[id]).length;
  assert.equal(review.summary.keep, keep);
  assert.equal(review.summary.fix, fix);
  assert.equal(review.summary.drop, drop);
  assert.equal(review.summary.added, added);
  assert.equal(review.summary.activeTotal, rules.length);
  assert.equal(keep + fix + drop, 166);
  assert.equal(keep + fix + added, rules.length);
});

test("new AI-Icelandic grammar rules are present with honest grammar basis", () => {
  const byId = new Map(rules.map((r) => [r.id, r]));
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

test("no active IS or EN rule produces leading or trailing whitespace in any bad-example match", () => {
  for (const lang of ["is", "en"]) {
    const langRules = loadRules(lang);
    for (const r of langRules) {
      for (const bad of r.examples?.bad ?? []) {
        const hits = checkStyle(bad, { rules: langRules, scope: "product" }).filter((h) => h.rule === r.id);
        assert.ok(hits.length > 0, `${lang}/${r.id} missed bad example: ${bad}`);
        for (const h of hits) {
          assert.equal(/^\s|\s$/.test(h.match), false, `${lang}/${r.id} match has leading or trailing whitespace: ${JSON.stringify(h.match)}`);
        }
      }
    }
  }
});

test("no rule the corpus contradicted is back in the list and dropped counts or evidenceRef entries are numeric", () => {
  const active = new Set(rules.map((r) => r.id));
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

test("lang auto keeps Icelandic rules off English lines and on Icelandic ones", () => {
  const text = "Book online now and get support by email.\nBókaðu online og hafðu samband við support.";
  const hits = checkStyle(text, { rules, scope: "product", lang: "auto" });
  assert.ok(hits.length >= 2);
  assert.ok(hits.every((h) => h.line === 2), JSON.stringify(hits.map((h) => [h.line, h.rule])));
  assert.ok(checkStyle(text, { rules, scope: "product" }).some((h) => h.line === 1), "without lang every rule runs on every line");
});

test("lang auto still reads a short Icelandic line that has only accented vowels and ignores English, Spanish and Danish", () => {
  assert.ok(checkStyle("Er sókn innifalin?", { rules, scope: "product", lang: "auto" }).some((h) => h.rule === "sokn-pickup"));
  assert.deepEqual(checkStyle("Pickup from the hotel is included in the price of the tour.", { rules, scope: "product", lang: "auto" }), []);
  assert.deepEqual(checkStyle("Ayer hablé con Anna en la oficina y ya me lo confirmó ella.", { rules, scope: "product", lang: "auto" }), []);
  assert.deepEqual(checkStyle("Hvad koster værelset, og hvornår er indtjekning?", { rules, scope: "product", lang: "auto" }), []);
});

test("a modern loan Icelanders really use is allowed: email, okei, takk, app", () => {
  const ok = "Sendu okkur email. Okei, takk! Sæktu appið.";
  assert.deepEqual(checkStyle(ok, { rules, scope: "product" }).map((h) => h.rule), []);
});
