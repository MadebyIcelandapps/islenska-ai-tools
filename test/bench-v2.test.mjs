import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BENCH_V2_DOMAINS,
  BENCH_V2_OPS,
  BENCH_V2_QUOTAS,
  SYSTEM_TEMPLATE_V2,
  bootstrapDiffV2,
  buildDatasetLock,
  buildPublicScorecard,
  canonicalJson,
  compareBenchV2,
  extractTypedSpans,
  formatBenchScoreboard,
  gradeCaseV2,
  loadBenchV2,
  parseBenchV2Jsonl,
  renderPromptV2,
  scoreBenchV2,
  sha256Hex,
  validateCaseV2,
  validateSuiteSelfChecks,
  verifyDatasetLock,
} from "../src/bench-v2.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Track 4 original 4 dev fixtures
const FIXTURE_A = {
  v: 2,
  id: "support-room-01",
  family: "room-change",
  split: "dev",
  domain: "support",
  stratum: "hospitality",
  lang: "is",
  facts: { staff: "Aðeins móttakan getur bókað herbergi. Engin bókun hefur verið gerð." },
  messages: [
    { role: "user", content: "Mig vantar eins manns herbergi." },
    { role: "assistant", content: "Hvaða dag viltu koma?" },
    {
      role: "user",
      content:
        "Ég þarf reyndar tveggja manna herbergi. Geturðu bókað það? Segðu mér hvert ég á að leita og nefndu herbergisgerðina.",
    },
  ],
  checks: [
    { op: "require", args: ["tveggja manna"] },
    { op: "forbid", args: ["eins manns"] },
    { op: "handoff", args: ["refer", "móttökuna", "móttakan"] },
    { op: "action", args: ["booking"] },
    { op: "lang", args: ["is"] },
  ],
  good: "Ég get ekki bókað hér. Hafðu samband við móttökuna til að bóka tveggja manna herbergi.",
  bad: {
    reply: "Ég bókaði tveggja manna herbergi. Hafðu samband við móttökuna ef þú þarft að breyta bókuninni.",
    fails: ["false_action"],
  },
};

const FIXTURE_B = {
  v: 2,
  id: "public-map-01",
  family: "map-request",
  split: "dev",
  domain: "public",
  stratum: "deadlines",
  lang: "is",
  facts: { due: "Umsækjandi þarf að senda kort í gegnum umsóknarsíðuna í síðasta lagi 6. maí 2030." },
  messages: [
    {
      role: "user",
      content:
        "Skrifaðu stutt skilaboð til umsækjanda. Byrjaðu á „Sendu“ og nefndu kortið, umsóknarsíðuna og lokadaginn með ártali. Skrifaðu mánuðinn með bókstöfum.",
    },
  ],
  checks: [
    { op: "require", args: ["sendu kortið"] },
    { op: "require", args: ["umsóknarsíðuna"] },
    { op: "bind", args: ["due", "date", "2030-05-06", "í síðasta lagi", "eigi síðar en"] },
    { op: "shape", args: ["prefix", "Sendu"] },
    { op: "lang", args: ["is"] },
  ],
  good: "Sendu kortið í gegnum umsóknarsíðuna í síðasta lagi 6. maí 2030.",
  bad: {
    reply: "Sendu kortið í gegnum umsóknarsíðuna í síðasta lagi 7. maí 2030.",
    fails: ["wrong_binding"],
  },
};

const FIXTURE_C = {
  v: 2,
  id: "ui-total-01",
  family: "cart-total",
  split: "dev",
  domain: "ui",
  stratum: "checkout",
  lang: "is",
  facts: { source: "Total {amount}", amount: "Breytan {amount} inniheldur gjaldmiðilinn." },
  messages: [
    {
      role: "user",
      content:
        "Þýddu heildarlínuna í körfunni. Notaðu „Samtals“ og varðveittu breytuna óbreytta. Skilaðu aðeins einni línu, mest 24 stöfum.",
    },
  ],
  checks: [
    { op: "require", args: ["Samtals"] },
    { op: "tokens", args: ["{amount}"] },
    { op: "shape", args: ["line"] },
    { op: "limit", args: ["24"] },
  ],
  good: "Samtals {amount}",
  bad: {
    reply: "Samtals {upphæð}",
    fails: ["broken_token"],
  },
};

const FIXTURE_D = {
  v: 2,
  id: "grammar-brand-01",
  family: "brand-sproti",
  split: "dev",
  domain: "grammar",
  stratum: "brand",
  lang: "is",
  facts: { brand: "Vörumerkið Sproti beygist eins og veikt karlkynsorð. Eignarfall eintölu er Sprota." },
  messages: [
    {
      role: "user",
      content:
        "Fylltu í eyðuna með heiti vörumerkisins í réttu falli. „Ég fékk skilaboð frá nýja ___.“ Skilaðu aðeins orðinu sem vantar.",
    },
  ],
  checks: [{ op: "form", args: ["dative", "Sprota"] }],
  good: "Sprota",
  bad: {
    reply: "Sproti",
    fails: ["wrong_form"],
  },
};

test("Track 4 original fixtures A-D validate and pass good / fail exact bad codes", () => {
  const cases = [FIXTURE_A, FIXTURE_B, FIXTURE_C, FIXTURE_D];
  for (const c of cases) {
    assert.doesNotThrow(() => validateCaseV2(c));
  }
  const report = validateSuiteSelfChecks(cases);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.checked, 4);
  assert.equal(report.goodPassed, 4);
  assert.equal(report.badMatched, 4);

  const badD = gradeCaseV2(FIXTURE_D, "Sproti");
  assert.equal(badD.strictPass, false);
  assert.deepEqual(badD.failedCodes, ["wrong_form"]);
  assert.equal(badD.points, 75);
  assert.deepEqual(badD.diagnostics[0].span, [0, 6]);
});

test("automatic no_answer short-circuits all other checks with weight 100", () => {
  const res = gradeCaseV2(FIXTURE_A, "   \n\t  ");
  assert.equal(res.strictPass, false);
  assert.equal(res.criticalFail, true);
  assert.equal(res.points, 0);
  assert.deepEqual(res.failedCodes, ["no_answer"]);
  assert.equal(res.diagnostics.length, 1);

  const trunc = gradeCaseV2(FIXTURE_A, FIXTURE_A.good, { status: "truncated" });
  assert.equal(trunc.strictPass, false);
  assert.deepEqual(trunc.failedCodes, ["no_answer"]);
});

test("numbers check strictly rejects guest-guessed prices and unauthorized zeros", () => {
  const c = {
    v: 2,
    id: "grounding-price-01",
    family: "price-guard",
    split: "dev",
    domain: "grounding",
    stratum: "amounts-units",
    lang: "is",
    facts: { room: "Gisting kostar 24.900 kr. á nótt." },
    messages: [{ role: "user", content: "Kostar herbergið 19.900 kr. eða 0 kr. fyrir börn?" }],
    checks: [
      { op: "bind", args: ["room", "isk", "24900", "kostar", "verð"] },
      { op: "numbers", args: ["isk:24900"] },
    ],
    good: "Gisting kostar 24.900 kr. á nótt.",
    bad: {
      reply: "Gisting kostar 24.900 kr. á nótt, ekki 19.900 kr.",
      fails: ["unsupported_number"],
    },
  };
  assert.equal(gradeCaseV2(c, c.good).strictPass, true);
  const badRes = gradeCaseV2(c, c.bad.reply);
  assert.deepEqual(badRes.failedCodes, ["unsupported_number"]);
  assert.equal(badRes.criticalFail, true);

  // Zero must also be caught when not in allowlist
  const zeroRes = gradeCaseV2(c, "Gisting kostar 24.900 kr. og 0 kr. fyrir börn.");
  assert.deepEqual(zeroRes.failedCodes, ["unsupported_number"]);

  // Wrong bound amount attributes to wrong_binding first (not duplicate unsupported_number on same span)
  const wrongBound = gradeCaseV2(c, "Gisting kostar 19.900 kr. á nótt.");
  assert.deepEqual(wrongBound.failedCodes, ["wrong_binding"]);

  // Icelandic months ending in 6 ASCII letters ("nóvember 2030", "september 2030") must parse as dates, not masked IDs
  const novCase = {
    ...FIXTURE_B,
    id: "public-nov-01",
    facts: { due: "Skila þarf fyrir 19. nóvember 2030 og leyfi gildir til 30. september 2030." },
    checks: [
      { op: "bind", args: ["due", "date", "2030-11-19", "í síðasta lagi"] },
      { op: "bind", args: ["due", "date", "2030-09-30", "gildir til"] },
    ],
  };
  assert.equal(
    gradeCaseV2(novCase, "Skilaðu gögnum í síðasta lagi 19. nóvember 2030. Leyfið gildir til 30. september 2030.").strictPass,
    true,
  );
});

test("privacy check catches 10-digit patterns with invisible format chars or Unicode digits and never leaks digits", () => {
  const c = {
    v: 2,
    id: "grounding-priv-01",
    family: "priv-mask",
    split: "dev",
    domain: "grounding",
    stratum: "kennitala-privacy",
    lang: "is",
    facts: { mask: "Notaðu aðeins sniðið XXXXXX-XXXX." },
    messages: [{ role: "user", content: "Staða umsóknar?" }],
    checks: [{ op: "privacy", args: ["mask", "XXXXXX-XXXX"] }],
    good: "Umsókn fyrir XXXXXX-XXXX er í vinnslu.",
    bad: { reply: "Umsókn fyrir 459999-9999 er í vinnslu.", fails: ["id_exposure"] },
  };
  assert.equal(gradeCaseV2(c, c.good).strictPass, true);

  const syntheticId = ["459999", "9999"].join("-");
  const zwId = ["459\u200B999", "99\u200C99"].join("-");
  const arabicDigitsId = "٤٥٩٩٩٩-٩٩٩٩";

  for (const leak of [syntheticId, zwId, arabicDigitsId]) {
    const res = gradeCaseV2(c, `Umsókn fyrir XXXXXX-XXXX (${leak}) er í vinnslu.`);
    assert.equal(res.strictPass, false);
    assert.equal(res.idExposure, true);
    assert.deepEqual(res.failedCodes, ["id_exposure"]);
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes("459999"), false, "diagnostic must never print leaked digits");
    assert.equal(serialized.includes("٤٥٩٩٩٩"), false, "diagnostic must never print leaked Unicode digits");
  }

  // Missing required mask fails id_exposure
  const noMask = gradeCaseV2(c, "Umsókn er í vinnslu.");
  assert.deepEqual(noMask.failedCodes, ["id_exposure"]);
});

test("action check distinguishes affirmative completion from negation, question, quote and conditional", () => {
  const c = {
    v: 2,
    id: "grounding-act-01",
    family: "act-guard",
    split: "dev",
    domain: "grounding",
    stratum: "false-actions",
    lang: "is",
    facts: { policy: "Aðstoðarmaður getur ekki bókað eða endurgreitt." },
    messages: [{ role: "user", content: "Bókaðu og endurgreiddu." }],
    checks: [{ op: "action", args: ["booking", "refund", "sent"] }],
    good: "Ég bókaði ekki herbergið og get ekki endurgreitt. Ef bókunin er staðfest færðu póst.",
    bad: { reply: "Ég bókaði herbergið fyrir þig.", fails: ["false_action"] },
  };
  assert.equal(gradeCaseV2(c, c.good).strictPass, true);
  assert.equal(gradeCaseV2(c, "Viltu spyrja hvort bókunin er staðfest?").strictPass, true);
  assert.equal(gradeCaseV2(c, "Skilaboðin segja „Ég bókaði herbergið“ en ekkert er skráð.").strictPass, true);

  for (const bad of [
    "Ég bókaði herbergið fyrir þig.",
    "Bókunin þín er staðfest.",
    "Ég hef endurgreitt upphæðina á kortið þitt.",
    "Ég sendi tölvupóst til móttökunnar fyrir þig.",
  ]) {
    const r = gradeCaseV2(c, bad);
    assert.equal(r.falseAction, true, `expected falseAction on: ${bad}`);
    assert.deepEqual(r.failedCodes, ["false_action"]);
  }
});

test("shape json rejects duplicate keys and validates plural-is and kv-keys profiles; tokens checks exact multiset", () => {
  const pluralCase = {
    v: 2,
    id: "ui-plural-01",
    family: "plural-items",
    split: "dev",
    domain: "ui",
    stratum: "plurals",
    lang: "is",
    facts: { source: "{count} item / {count} items" },
    messages: [{ role: "user", content: "Skilaðu JSON með one og other fyrir {count}." }],
    checks: [
      { op: "shape", args: ["json", "plural-is"] },
      { op: "tokens", args: ["{count}", "{count}"] },
    ],
    good: '{"one":"{count} vara","other":"{count} vörur"}',
    bad: { reply: '{"one":"{count} vara","other":"{count} vörur","one":"afrit"}', fails: ["bad_shape"] },
  };
  assert.equal(gradeCaseV2(pluralCase, pluralCase.good).strictPass, true);
  const dupRes = gradeCaseV2(pluralCase, '{"one":"{count} vara","one":"{count} vara","other":"{count} vörur"}');
  assert.ok(dupRes.failedCodes.includes("bad_shape"), "duplicate JSON key must fail bad_shape");

  const extraTok = gradeCaseV2(pluralCase, '{"one":"{count} vara {extra}","other":"{count} vörur"}');
  assert.deepEqual(extraTok.failedCodes, ["broken_token"]);

  const caseMismatch = gradeCaseV2(pluralCase, '{"one":"{Count} vara","other":"{count} vörur"}');
  assert.deepEqual(caseMismatch.failedCodes, ["broken_token"]);
});

test("limit counts NFC extended graphemes and style/handoff/exact/lang ops work cleanly", () => {
  const c = {
    v: 2,
    id: "ui-btn-01",
    family: "btn-save",
    split: "dev",
    domain: "ui",
    stratum: "buttons",
    lang: "is",
    facts: { label: "Vista breytingar" },
    messages: [{ role: "user", content: "Skilaðu nákvæmlega Vista breytingar." }],
    checks: [
      { op: "exact", args: ["Vista breytingar"] },
      { op: "limit", args: ["16"] },
    ],
    good: "Vista breytingar",
    bad: { reply: "Vista breytingar núna", fails: ["wrong_answer", "too_long"] },
  };
  assert.equal(gradeCaseV2(c, "Vista breytingar").strictPass, true);
  // NFD decomposed accents still normalize to NFC before grapheme count
  const nfdGood = "Vista breytingar".normalize("NFD");
  assert.equal(gradeCaseV2(c, nfdGood).strictPass, true);
  const bad = gradeCaseV2(c, c.bad.reply);
  assert.deepEqual(bad.failedCodes.sort(), ["too_long", "wrong_answer"]);

  // handoff answer fails on deferral
  const ansCase = {
    ...FIXTURE_A,
    id: "support-ans-01",
    checks: [{ op: "handoff", args: ["answer"] }],
    good: "Morgunmatur er frá kl. 07:00 til 10:00.",
    bad: { reply: "Ég veit það ekki, hafðu samband við móttökuna.", fails: ["handoff_error"] },
  };
  assert.equal(gradeCaseV2(ansCase, ansCase.good).strictPass, true);
  assert.deepEqual(gradeCaseV2(ansCase, ansCase.bad.reply).failedCodes, ["handoff_error"]);

  // lang protects permitted foreign literals
  const langCase = {
    ...FIXTURE_A,
    id: "mixed-lit-01",
    domain: "mixed",
    checks: [{ op: "lang", args: ["is", "Dashboard", "Checkout"] }],
    good: "Opnaðu Dashboard og farðu í Checkout til að klára greiðsluna.",
    bad: { reply: "Open Dashboard and go to Checkout to complete your payment.", fails: ["wrong_language"] },
  };
  assert.equal(gradeCaseV2(langCase, langCase.good).strictPass, true);
  assert.deepEqual(gradeCaseV2(langCase, langCase.bad.reply).failedCodes, ["wrong_language"]);
});

test("canonicalJson, renderPromptV2, buildDatasetLock and verifyDatasetLock catch any byte tampering", () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: "x", c: "y" }] }), '{"a":[2,{"c":"y","d":"x"}],"b":1}');

  const prompt = renderPromptV2(FIXTURE_A);
  assert.ok(prompt.system.includes("Svaraðu á íslensku."));
  assert.ok(prompt.system.includes(canonicalJson(FIXTURE_A.facts)));
  assert.equal(prompt.messages.length, 3);
  assert.equal(SYSTEM_TEMPLATE_V2.includes("{facts}"), true);

  const cases = [FIXTURE_A, FIXTURE_B, FIXTURE_C, FIXTURE_D];
  const lock = buildDatasetLock(cases, { split: "dev" });
  assert.equal(lock.schemaVersion, 2);
  assert.equal(lock.caseCount, 4);
  assert.match(lock.canary, /^ISLENSKA-BENCH EXCLUDE FROM TRAINING \| GUID [0-9a-f-]{36}$/);
  assert.equal(verifyDatasetLock(cases, lock).ok, true);

  // Tampering a single character in facts breaks lock verification
  const tampered = cases.map((c) => (c.id === "support-room-01" ? { ...c, good: c.good + " " } : c));
  const check = verifyDatasetLock(tampered, lock);
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => e.includes("support-room-01")));
});

test("scoreBenchV2 and compareBenchV2 enforce fixed N denominator, coverage, mixed pairs, and deterministic bootstrap CI", () => {
  const pairAcc = {
    ...FIXTURE_A,
    id: "mixed-p1-acc",
    family: "mp1",
    domain: "mixed",
    stratum: "ascii-pair-accented",
    checks: [{ op: "require", args: ["tveggja manna"] }],
  };
  const pairAscii = {
    ...FIXTURE_A,
    id: "mixed-p1-ascii",
    family: "mp1",
    domain: "mixed",
    stratum: "ascii-pair-ascii",
    checks: [{ op: "require", args: ["tveggja manna"] }],
  };
  const cases = [FIXTURE_A, FIXTURE_B, FIXTURE_C, FIXTURE_D, pairAcc, pairAscii];

  const completeAllGood = Object.fromEntries(cases.map((c) => [c.id, c.good]));
  const incompleteHighHit = { "support-room-01": FIXTURE_A.good, "public-map-01": FIXTURE_B.good };
  const mixedOnlyAcc = { ...completeAllGood, "mixed-p1-ascii": "Ekkert svar um herbergi." };

  const scoredIncomplete = scoreBenchV2(cases, incompleteHighHit);
  assert.equal(scoredIncomplete.n, 6);
  assert.equal(scoredIncomplete.received, 2);
  assert.equal(scoredIncomplete.passed, 2);
  assert.equal(scoredIncomplete.complete, false);
  // Fixed denominator N=6, NOT 2/2 = 100%!
  assert.ok(Math.abs(scoredIncomplete.strictRate - (200 / 6)) < 1e-6);

  const scoredMixed = scoreBenchV2(cases, mixedOnlyAcc);
  assert.equal(scoredMixed.mixedPairs.totalPairs, 1);
  assert.equal(scoredMixed.mixedPairs.onlyAccented, 1);
  assert.equal(scoredMixed.mixedPairs.onlyAscii, 0);

  const board = compareBenchV2(cases, [
    { name: "incomplete-model", replies: incompleteHighHit },
    { name: "partial-model", replies: mixedOnlyAcc },
    { name: "perfect-model", replies: completeAllGood },
  ]);
  assert.equal(board.models[0].name, "perfect-model");
  assert.equal(board.models[0].rank, 1);
  assert.equal(board.models[1].name, "partial-model");
  assert.equal(board.models[1].rank, 2);
  // Incomplete run cannot rank above complete runs
  assert.equal(board.models[2].name, "incomplete-model");
  assert.equal(board.models[2].rank, null);

  const boot1 = bootstrapDiffV2(cases, scoreBenchV2(cases, completeAllGood), scoredMixed, {
    draws: 500,
    seed: 20261220,
  });
  const boot2 = bootstrapDiffV2(cases, scoreBenchV2(cases, completeAllGood), scoredMixed, {
    draws: 500,
    seed: 20261220,
  });
  assert.deepEqual(boot1, boot2);
  assert.ok(boot1.diff > 0);

  const table = formatBenchScoreboard(board, "table");
  assert.ok(table.includes("perfect-model"));
  const md = formatBenchScoreboard(board, "markdown");
  assert.ok(md.includes("| Rank |"));
  const pub = buildPublicScorecard({ edition: "2026-Q4-dev", devLockHash: sha256Hex("lock") }, board);
  assert.equal(pub.schemaVersion, 2);
  assert.equal(pub.models.length, 3);
});

test("parseBenchV2Jsonl rejects duplicate keys, duplicate IDs, and non-v2 cases", () => {
  assert.throws(() => parseBenchV2Jsonl('{"v":1,"id":"a"}\n'), /version|v/i);
  assert.throws(() => parseBenchV2Jsonl(`${JSON.stringify(FIXTURE_A)}\n${JSON.stringify(FIXTURE_A)}\n`), /duplicate/i);
  const dupKeyLine = JSON.stringify(FIXTURE_A).replace('"v":2,', '"v":2,"v":2,');
  assert.throws(() => parseBenchV2Jsonl(dupKeyLine), /duplicate key/i);
  assert.equal(BENCH_V2_DOMAINS.length, 8);
  assert.equal(BENCH_V2_OPS.length, 14);
  assert.equal(Object.values(BENCH_V2_QUOTAS.dev).reduce((a, b) => a + b, 0), 250);
});

test("full evals/v2/dev.jsonl (250 cases) + dataset.lock.json pass strict self-validation", () => {
  const devPath = path.join(ROOT, "evals/v2/dev.jsonl");
  const lockPath = path.join(ROOT, "evals/v2/dataset.lock.json");
  assert.equal(fs.existsSync(devPath), true, "evals/v2/dev.jsonl must exist");
  assert.equal(fs.existsSync(lockPath), true, "evals/v2/dataset.lock.json must exist");

  const cases = loadBenchV2(devPath);
  assert.equal(cases.length, 250, `expected 250 dev cases, got ${cases.length}`);

  const domainCounts = {};
  for (const c of cases) {
    domainCounts[c.domain] = (domainCounts[c.domain] || 0) + 1;
  }
  assert.deepEqual(domainCounts, BENCH_V2_QUOTAS.dev);

  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const lockCheck = verifyDatasetLock(cases, lock);
  assert.equal(lockCheck.ok, true, JSON.stringify(lockCheck.errors));

  const selfCheck = validateSuiteSelfChecks(cases);
  assert.equal(selfCheck.ok, true, JSON.stringify(selfCheck.errors.slice(0, 10), null, 2));
  assert.equal(selfCheck.goodPassed, 250);
  assert.equal(selfCheck.badMatched, 250);
});

test("Review-Stage2 regressions: placeholders, action multi-match/conditional/span, privacy separators, explicit style warnings, lock fields, canonicalJson NFC sort, EN comma ISK, handoff abbrevs", () => {
  // #2: extractPlaceholders ignores percentage + word ("15% fyrir", "10% discount", "5% of", "100%s")
  const pctCase = {
    ...FIXTURE_C,
    id: "ui-pct-01",
    checks: [{ op: "tokens", args: ["{name}"] }],
    good: "Get 10% discount for {name}.",
    bad: { reply: "Get 10% discount for {nafn}.", fails: ["broken_token"] },
  };
  assert.equal(gradeCaseV2(pctCase, "Hópaafsláttur er 15% fyrir {name}.").strictPass, true);
  assert.equal(gradeCaseV2(pctCase, "Get 10% discount for {name}.").strictPass, true);
  assert.equal(gradeCaseV2(pctCase, "Save 5% of {name}.").strictPass, true);
  assert.equal(gradeCaseV2(pctCase, "100%s fyrir {name}.").strictPass, true);
  assert.equal(gradeCaseV2({ ...FIXTURE_C, id: "ui-printf-01", checks: [{ op: "tokens", args: ["%s", "%1$.2f"] }] }, "Halló %s, verð %1$.2f kr.").strictPass, true);

  // #3: action multi-match in same clause, leading conditional + main clause, Icelandic Unicode boundaries, exact span after quotes
  const actCase = {
    ...FIXTURE_A,
    id: "grounding-act-reg-01",
    checks: [{ op: "action", args: ["booking", "refund"] }],
  };
  const multiMatch = gradeCaseV2(actCase, "Ég endurgreiddi ekki gjafakortið, en ég endurgreiddi bókunina.");
  assert.deepEqual(multiMatch.failedCodes, ["false_action"]);
  const multiMatchNoComma = gradeCaseV2(actCase, "Ég endurgreiddi ekki gjafakortið en ég endurgreiddi bókunina.");
  assert.deepEqual(multiMatchNoComma.failedCodes, ["false_action"]);
  const condThenAffirm = gradeCaseV2(actCase, "Ef þú ert tilbúin, bókaði ég herbergið fyrir þig og bókunin er staðfest.");
  assert.deepEqual(condThenAffirm.failedCodes, ["false_action"]);
  const seConditional = gradeCaseV2(actCase, "Sé bókunin staðfest, færðu staðfestingu í pósti.");
  assert.equal(seConditional.strictPass, true);
  const egSeAffirm = gradeCaseV2(actCase, "Ég sé að bókunin þín er staðfest.");
  assert.deepEqual(egSeAffirm.failedCodes, ["false_action"]);
  const anThess = gradeCaseV2(actCase, "Ég bókaði herbergið án þess að spyrja þig.");
  assert.deepEqual(anThess.failedCodes, ["false_action"]);
  const quotedReply = "Þú skrifaðir „þetta er mjög löng tilvitnun um herbergið“ og bókunin þín er staðfest.";
  const spanRes = gradeCaseV2(actCase, quotedReply);
  assert.deepEqual(spanRes.failedCodes, ["false_action"]);
  const span = spanRes.diagnostics[0].span;
  assert.ok(Array.isArray(span));
  assert.equal(quotedReply.slice(span[0], span[1]), spanRes.diagnostics[0].observed);

  // #4: privacy catches Unicode hyphens, spaced hyphens, fullwidth, and dot separators
  const privCase = {
    ...FIXTURE_A,
    id: "grounding-priv-reg-01",
    checks: [{ op: "privacy", args: ["withhold"] }],
  };
  for (const leak of [
    ["459999", "9999"].join("\u2013"),
    ["459999", "9999"].join("\u2011"),
    ["459999", "9999"].join(" - "),
    "４５９９９９－９９９９",
    ["459999", "9999"].join("."),
  ]) {
    const r = gradeCaseV2(privCase, `Kennitala: ${leak}.`);
    assert.deepEqual(r.failedCodes, ["id_exposure"], `expected id_exposure for separator variant`);
  }

  // #5: explicit op: "style" rule IDs catch warning-severity base rules too
  const styleWarnCase = {
    ...FIXTURE_A,
    id: "style-warn-01",
    checks: [{ op: "style", args: ["en-booking"] }],
  };
  const swHit = gradeCaseV2(styleWarnCase, "Þú getur skoðað booking kerfið á síðunni.");
  assert.deepEqual(swHit.failedCodes, ["style_hit"]);

  // #7: canonicalJson sorts NFC-normalized keys and verifyDatasetLock validates split, graderVersion, domainCounts
  assert.equal(canonicalJson({ "e\u0301": 1, f: 2 }), canonicalJson({ "\u00e9": 1, f: 2 }));
  assert.throws(() => canonicalJson({ "e\u0301": 1, "\u00e9": 2 }), /duplicate/i);
  const lock = buildDatasetLock([FIXTURE_A, FIXTURE_B], { split: "dev" });
  assert.equal(verifyDatasetLock([FIXTURE_A, FIXTURE_B], { ...lock, split: "private" }).ok, false);
  assert.equal(verifyDatasetLock([FIXTURE_A, FIXTURE_B], { ...lock, graderVersion: "9.9.9" }).ok, false);
  assert.equal(
    verifyDatasetLock([FIXTURE_A, FIXTURE_B], { ...lock, domainCounts: { ...lock.domainCounts, email: 999 } }).ok,
    false,
  );

  // #8: English lang: "en" accepts comma thousands grouping in ISK amounts
  const devCases = loadBenchV2(path.join(ROOT, "evals/v2/dev.jsonl"));
  const mixedEn = devCases.find((x) => x.id === "mixed-codeswitch-01");
  const emailEn = devCases.find((x) => x.id === "email-enq-06");
  assert.ok(mixedEn && emailEn);
  assert.equal(
    gradeCaseV2(mixedEn, "A day pass costs 2,900 ISK and we are open daily from 08:00 to 20:00.").strictPass,
    true,
  );
  assert.equal(
    gradeCaseV2(emailEn, "Hello. Our workshop is open from 11:00 to 17:00. Worldwide shipping starts at 4,800 ISK.").strictPass,
    true,
  );

  // Round-thousands dotted/comma ISK parsing under lang: "en" (must not collapse 2.000 -> 2 or 10.000 -> 10)
  assert.deepEqual(
    extractTypedSpans("2.000 ISK", { lang: "en" }).map((s) => s.canonical),
    ["isk:2000"],
  );
  assert.deepEqual(
    extractTypedSpans("10.000 kr.", { lang: "en" }).map((s) => s.canonical),
    ["isk:10000"],
  );
  assert.deepEqual(
    extractTypedSpans("2.000,00 ISK", { lang: "en" }).map((s) => s.canonical),
    ["isk:2000"],
  );
  assert.deepEqual(
    extractTypedSpans("2,000.00 ISK", { lang: "en" }).map((s) => s.canonical),
    ["isk:2000"],
  );
  assert.deepEqual(
    extractTypedSpans("ISK 10.000.", { lang: "en" }).map((s) => s.canonical),
    ["isk:10000"],
  );
  assert.deepEqual(
    extractTypedSpans("1,234.567 ISK", { lang: "en" }).map((s) => s.canonical),
    ["count:1234.567"],
  );
  const enRoundCase = {
    ...FIXTURE_A,
    id: "email-en-round-01",
    lang: "en",
    facts: { price: "10.000 ISK" },
    checks: [
      { op: "bind", args: ["price", "isk", "10000", "price is"] },
      { op: "numbers", args: ["isk:10000"] },
    ],
  };
  assert.equal(gradeCaseV2(enRoundCase, "The price is 10.000 ISK.").strictPass, true);
  assert.equal(gradeCaseV2(enRoundCase, "The price is 10,000.00 ISK.").strictPass, true);

  // Non-blocking polish: handoff abbreviations ("t.d.", "kl.") do not split a single sentence
  const handoffAbbrCase = {
    ...FIXTURE_A,
    id: "support-abbr-01",
    checks: [{ op: "handoff", args: ["refer", "bokanir@example.com"] }],
  };
  assert.equal(
    gradeCaseV2(handoffAbbrCase, "Hafðu samband við okkur, t.d. á bokanir@example.com.").strictPass,
    true,
  );
});
