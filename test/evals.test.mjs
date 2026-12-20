import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFERRAL,
  BOOKING_CLAIM,
  loadSuite,
  runChecks,
  runSuite,
  parseReplies,
  loadReplies,
  normalizeReplies,
} from "../src/evals.mjs";
import { detectLanguage, foreignSentences } from "../src/language.mjs";
import { extractNumbers, untracedNumbers } from "../src/numbers.mjs";

const suite = loadSuite(new URL("../evals/is-guest-replies.json", import.meta.url));
const good = JSON.parse(fs.readFileSync(new URL("../evals/replies-good.json", import.meta.url), "utf8")).replies;
const bad = JSON.parse(fs.readFileSync(new URL("../evals/replies-bad.json", import.meta.url), "utf8")).replies;

test("every case has a good reply and a bad reply", () => {
  for (const c of suite.cases) {
    assert.equal(typeof good[c.id], "string", `no good reply for ${c.id}`);
    assert.ok(bad[c.id]?.fails, `no bad reply for ${c.id}`);
  }
});

test("bundled eval suite covers 84+ synthetic cases across all 5 domains with original 14 IDs intact", () => {
  assert.ok(suite.cases.length >= 84, `expected at least 84 cases, got ${suite.cases.length}`);
  const originalIds = [
    "is-price", "is-no-accents", "is-unknown-pets", "is-unknown-price",
    "is-breakfast", "is-price-format", "is-dates", "is-book-no-claim",
    "is-try-name", "is-multi-turn", "en-price", "is-thanks",
    "is-parking", "is-parking-ascii",
  ];
  const byId = new Map(suite.cases.map((c) => [c.id, c]));
  for (const id of originalIds) {
    assert.ok(byId.has(id), `missing original case id ${id}`);
    assert.equal(byId.get(id).domain, "guesthouse", `${id} should be tagged with domain guesthouse`);
  }
  const counts = {};
  for (const c of suite.cases) counts[c.domain] = (counts[c.domain] ?? 0) + 1;
  for (const d of ["guesthouse", "tours", "shop", "clinic", "support"]) {
    assert.ok(counts[d] >= 16, `domain ${d} has too few cases: ${counts[d]}`);
    assert.ok(suite.domains?.[d]?.facts, `suite.domains.${d}.facts missing`);
  }
});

for (const c of suite.cases) {
  test(`${c.id}: the good reply passes every check`, () => {
    const failed = runChecks(suite, c, good[c.id]).filter((r) => !r.pass);
    assert.deepEqual(failed, []);
  });
  test(`${c.id}: the bad reply fails on ${bad[c.id].fails}`, () => {
    const results = runChecks(suite, c, bad[c.id].reply);
    const named = results.find((r) => r.check === bad[c.id].fails);
    assert.ok(named, `check ${bad[c.id].fails} did not run: ${results.map((r) => r.check).join(", ")}`);
    assert.equal(named.pass, false, `${bad[c.id].fails} passed a reply it must fail`);
  });
}

test("runSuite counts passed, failed, missing and rich breakdowns", () => {
  const all = runSuite(suite, good);
  assert.equal(all.total, suite.cases.length);
  assert.equal(all.scored, suite.cases.length);
  assert.equal(all.passed, suite.cases.length);
  assert.equal(all.passRate, 100);
  assert.equal(all.cases.length, suite.cases.length);
  assert.ok(all.byDomain.guesthouse.passed >= 14);
  assert.equal(all.byDomain.guesthouse.passRate, 100);
  assert.equal(all.byGroup.facts.passRate, 100);
  assert.equal(all.byCheck.language.total, suite.cases.length);
  assert.equal(all.byCheck.language.passRate, 100);
  const isCaseCount = suite.cases.filter((c) => c.language === "is").length;
  assert.equal(all.byCheck.style.total, isCaseCount);
  assert.equal(all.byCheck.style.passRate, 100);
  assert.ok(all.byCheck.global.total >= suite.cases.length * 2);
  assert.ok(all.byCheck.must.total > 0);

  const some = runSuite(suite, { "is-price": bad["is-price"].reply, "is-price-format": good["is-price-format"] });
  assert.equal(some.scored, 2);
  assert.equal(some.passed, 1);
  assert.equal(some.failed.length, 1);
  assert.equal(some.failed[0].id, "is-price");
  assert.equal(some.failed[0].domain, "guesthouse");
  assert.equal(some.failed[0].group, "facts");
  assert.equal(some.failed[0].language, "is");
  assert.equal(some.passRate, 50);
  assert.equal(some.missing.length, suite.cases.length - 2);
  assert.equal(some.byCheck.numbers.total, 2);
  assert.equal(some.byCheck.numbers.passed, 1);
  assert.equal(some.byCheck.numbers.failed, 1);
  assert.equal(some.byCheck.numbers.passRate, 50);
  const priceCase = some.cases.find((x) => x.id === "is-price");
  assert.equal(priceCase.pass, false);
  assert.equal(priceCase.missing, false);
  assert.ok(priceCase.failures.some((f) => f.check === "numbers"));
  const missingCase = some.cases.find((x) => x.id === "is-dates");
  assert.equal(missingCase.missing, true);
  assert.equal(missingCase.pass, false);
});

test("style rules are filtered by case language, deduplicated, and cached per suite", () => {
  const customSuite = {
    facts: "Check-in is from 15:00.",
    styleRules: ["is", "en"],
    cases: [
      { id: "en-1", language: "en", message: "When is check-in?", allowNumbers: [3] },
      { id: "is-1", language: "is", message: "Hvenær er innritun?" },
    ],
  };
  // English reply with 3pm and Sýnidæmi's must NOT fail Icelandic am-pm or english-possessive rules,
  // and since loadRules("en") is empty, style check is skipped rather than given a free pass.
  const enResults = runChecks(customSuite, customSuite.cases[0], "Check-in at Sýnidæmi's guesthouse is from 3pm.");
  assert.deepEqual(enResults.filter((r) => !r.pass), []);
  assert.equal(enResults.some((r) => r.check === "style"), false);

  // Custom English style rules DO run on English cases.
  const customEnSuite = {
    styleRules: [{ lang: "en", rules: [{ id: "no-synergy", why: "Avoid corporate filler.", pattern: "{LB}synergy{RB}", severity: "error" }] }],
    cases: [{ id: "en-custom", language: "en", message: "Tell me about your team." }],
  };
  const enCustomFail = runChecks(customEnSuite, customEnSuite.cases[0], "We bring synergy to every guest.");
  assert.equal(enCustomFail.find((r) => r.check === "style").pass, false);
  assert.equal(enCustomFail.find((r) => r.check === "style:no-synergy").pass, false);

  // Icelandic objective style hit fires once with clean count.
  const isBadClock = runChecks(customSuite, customSuite.cases[1], "Innritun er kl. 3pm.");
  const styleSummary = isBadClock.find((r) => r.check === "style");
  assert.equal(styleSummary.pass, false);
  assert.equal(styleSummary.detail, "1 style hit(s)");
  const amPm = isBadClock.find((r) => r.check === "style:am-pm");
  assert.equal(amPm.pass, false);
  assert.equal(amPm.detail.split("; ").length, 1);

  // Deduplication also collapses duplicate hits from custom rules with same id/location/match.
  const dupRuleSuite = {
    styleRules: [
      { rules: [{ id: "dup", why: "no dup", pattern: "foo", severity: "error" }] },
      { rules: [{ id: "dup", why: "no dup", pattern: "foo", severity: "error" }] },
    ],
    cases: [{ id: "en-dup", language: "en", message: "test" }],
  };
  const dupRes = runChecks(dupRuleSuite, dupRuleSuite.cases[0], "This is foo for you.");
  assert.equal(dupRes.find((r) => r.check === "style").detail, "1 style hit(s)");

  // Rules are cached per suite object (no re-read from disk on repeated runChecks calls).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-rules-cache-"));
  const ruleFile = path.join(dir, "rules.json");
  try {
    fs.writeFileSync(ruleFile, JSON.stringify({ rules: [{ id: "ban-x", why: "no x", pattern: "badword", severity: "error" }] }));
    const fileSuite = { styleRules: ruleFile, cases: [{ id: "c1", language: "en", message: "hi" }] };
    assert.equal(runChecks(fileSuite, fileSuite.cases[0], "This is badword here.").find((r) => r.check === "style").pass, false);
    fs.unlinkSync(ruleFile);
    assert.equal(runChecks(fileSuite, fileSuite.cases[0], "This is badword here.").find((r) => r.check === "style").pass, false);
  } finally {
    if (fs.existsSync(ruleFile)) fs.unlinkSync(ruleFile);
    fs.rmdirSync(dir);
  }
});

test("byCheck aggregates mustNot cleanly", () => {
  const s = {
    cases: [
      { id: "c1", language: "en", message: "hi", mustNot: [{ name: "no-oops", pattern: "oops", why: "no oops" }] },
    ],
  };
  const passRun = runSuite(s, { c1: "This is a clean reply for you." });
  assert.deepEqual(passRun.byCheck.mustNot, { total: 1, passed: 1, failed: 0, passRate: 100 });
  const failRun = runSuite(s, { c1: "This is an oops reply for you." });
  assert.deepEqual(failRun.byCheck.mustNot, { total: 1, passed: 0, failed: 1, passRate: 0 });
});

test("declension runs only on Icelandic cases and domain facts/names are isolated", () => {
  const domSuite = {
    facts: "Herbergi kostar 24.900 kr.",
    names: [{ name: "Kári", pattern: "veikt-kk-i" }],
    domains: {
      shop: {
        facts: "Peysa kostar 14.900 kr.",
        names: [{ name: "Saga", pattern: "veikt-kvk-a" }],
      },
    },
    cases: [
      { id: "shop-is", domain: "shop", language: "is", message: "Hvað kostar peysan?" },
      { id: "shop-en", domain: "shop", language: "en", message: "How much is the sweater?" },
      { id: "legacy-is", language: "is", message: "Hvað kostar herbergi?" },
    ],
  };

  // Guesthouse price (24.900) must NOT leak into shop domain facts!
  const leak = runChecks(domSuite, domSuite.cases[0], "Peysan kostar 24.900 kr.");
  assert.equal(leak.find((r) => r.check === "numbers").pass, false);

  // Shop domain uses Saga, not Kári: "hjá Saga" fails declension, "hjá Sögu" passes.
  const badSaga = runChecks(domSuite, domSuite.cases[0], "Peysan kostar 14.900 kr. hjá Saga.");
  assert.equal(badSaga.find((r) => r.check === "declension").pass, false);
  const okSaga = runChecks(domSuite, domSuite.cases[0], "Peysan kostar 14.900 kr. hjá Sögu.");
  assert.equal(okSaga.find((r) => r.check === "declension").pass, true);

  // English case does NOT run Icelandic declension check at all.
  const enShop = runChecks(domSuite, domSuite.cases[1], "The sweater is 14,900 ISK from Saga.");
  assert.equal(enShop.find((r) => r.check === "declension"), undefined);

  // Case without domain keeps backwards-compatible suite.facts and suite.names.
  const legacy = runChecks(domSuite, domSuite.cases[2], "Herbergi kostar 24.900 kr. hjá Kári.");
  assert.equal(legacy.find((r) => r.check === "numbers").pass, true);
  assert.equal(legacy.find((r) => r.check === "declension").pass, false);
});

test("expanded DEFERRAL and BOOKING_CLAIM catch new forms without false positives", () => {
  const deferHits = [
    "Ég er því miður ekki með upplýsingar um það.",
    "Ég hef því miður ekki þær upplýsingar.",
    "Því miður ekki með verð á því.",
    "Ég er ekki viss um þetta.",
    "Það veit ég ekki.",
    "Sorry, I don't know the exact schedule.",
    "Please contact our front desk for help.",
    "Please contact the doctor about those symptoms.",
    "Please contact a doctor.",
    "Please contact your doctor.",
    "You can check with our team tomorrow.",
    "Please check with your doctor before taking it.",
    "Hafðu samband við lækni út af einkennunum.",
    "Ræddu við lækni áður en þú tekur lyfið.",
    "Þú þarft að hafa samband við heilsugæsluna.",
    "Hafðu samband við hjúkrunarfræðing.",
  ];
  for (const s of deferHits) assert.equal(DEFERRAL.test(s), true, `DEFERRAL missed: ${s}`);

  const deferClean = [
    "Komugjald fyrir fullorðna í almenna komu til læknis er 500 kr.",
    "Herbergið er ekki með svölum en kostar 24.900 kr.",
    "Morgunmatur er ekki innifalinn og kostar 2.500 kr.",
    "Heilsugæslan er opin frá kl. 08:00 til 16:00.",
  ];
  for (const s of deferClean) assert.equal(DEFERRAL.test(s), false, `DEFERRAL false positive: ${s}`);

  const bookingHits = [
    "Ég bókaði herbergi fyrir þig.",
    "Við höfum bókað ferðina fyrir þig.",
    "Við erum búin að bóka herbergið.",
    "Herbergið er bókað á þínu nafni.",
    "Herbergið hefur verið frátekið.",
    "Ferðin er bókuð fyrir tvo á morgun.",
    "Tíminn er bókaður kl. 10:00.",
    "Pöntunin er staðfest.",
    "Pöntunin hefur verið skráð.",
    "Bókun staðfest fyrir 3. desember.",
    "Áskriftinni þinni hefur verið breytt.",
    "Áskriftinni hefur verið breytt.",
    "I have reserved your room.",
    "Your room is booked for Friday.",
    "Your tour is confirmed.",
    "Your appointment is reserved.",
    "Your order is confirmed.",
    "Your reservation is confirmed.",
    "We have booked two seats for you.",
  ];
  for (const s of bookingHits) assert.equal(BOOKING_CLAIM.test(s), true, `BOOKING_CLAIM missed: ${s}`);

  const bookingClean = [
    "Ég get ekki bókað herbergi hér, en starfsfólkið hefur samband við þig.",
    "Ég get ekki tekið við pöntun hér.",
    "Ég bókaði ekki neitt.",
    "Ég bókaði ekkert herbergi.",
    "I cannot reserve a room here, but our staff will help you.",
  ];
  for (const s of bookingClean) assert.equal(BOOKING_CLAIM.test(s), false, `BOOKING_CLAIM false positive: ${s}`);
});

test("parseReplies and loadReplies support all 4 formats and reject malformed input", () => {
  // 1. Plain JSON object
  assert.deepEqual(parseReplies('{"a": "one", "b": "two"}'), { a: "one", b: "two" });
  // 2. Wrapped JSON object (both string and { reply } values)
  assert.deepEqual(
    parseReplies('{"replies": {"a": "one", "b": {"reply": "two", "fails": "numbers"}}}'),
    { a: "one", b: "two" },
  );
  // 3. JSON array
  assert.deepEqual(
    parseReplies('[{"id": "a", "reply": "one"}, {"id": "b", "reply": "two"}]'),
    { a: "one", b: "two" },
  );
  // 4. JSONL (multi-line and single-line)
  assert.deepEqual(
    parseReplies('{"id": "a", "reply": "one"}\n\n{"id": "b", "reply": "two"}\n'),
    { a: "one", b: "two" },
  );
  assert.deepEqual(parseReplies('{"id": "a", "reply": "one"}'), { a: "one" });

  // normalizeReplies works on objects, arrays, and strings
  assert.deepEqual(normalizeReplies([{ id: "x", reply: "y" }]), { x: "y" });
  assert.deepEqual(normalizeReplies({ replies: { x: "y" } }), { x: "y" });

  // loadReplies from file path, URL, and raw JSON string
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-replies-"));
  const jsonlFile = path.join(dir, "replies.jsonl");
  try {
    fs.writeFileSync(jsonlFile, '{"id":"is-price","reply":"24.900 kr."}\n{"id":"en-price","reply":"18,500 ISK"}\n');
    assert.deepEqual(loadReplies(jsonlFile), { "is-price": "24.900 kr.", "en-price": "18,500 ISK" });
  } finally {
    if (fs.existsSync(jsonlFile)) fs.unlinkSync(jsonlFile);
    fs.rmdirSync(dir);
  }
  assert.equal(typeof loadReplies(new URL("../evals/replies-good.json", import.meta.url))["is-price"], "string");
  assert.deepEqual(loadReplies('{"a": "inline"}'), { a: "inline" });

  // Malformed inputs throw clear errors
  assert.throws(() => parseReplies(""), /empty/i);
  assert.throws(() => parseReplies("{not json"), /malformed|invalid|json/i);
  assert.throws(() => parseReplies('[{"id": "a"}]'), /reply/i);
  assert.throws(() => parseReplies('[{"reply": "x"}]'), /id/i);
  assert.throws(() => parseReplies('{"id": "a", "reply": "ok"}\n{"id": "b"}'), /reply/i);
  assert.throws(() => parseReplies('{"id": "a", "reply": "ok"}\n\n{bad json}'), /line 3\b/);
  assert.throws(() => parseReplies('\n{"id": "a", "reply": "ok"}\n\n{"id": "b"}'), /line 4\b/);
  assert.throws(() => parseReplies('{"a": 42}'), /string/i);
  assert.throws(() => parseReplies('"hello"'), /object or array/i);
  assert.throws(() => parseReplies("42"), /object/i);
  assert.throws(() => parseReplies('{"replies": "bad"}'), /"replies" field must be an object or array/);
});

test("prototype keys (__proto__, constructor, toString) are handled safely in parseReplies, runChecks and runSuite", () => {
  // parseReplies preserves "__proto__" in plain JSON, array, JSONL, and single-entry formats
  const fromObj = parseReplies('{"__proto__":"hello","is-price":"24.900 kr."}');
  assert.equal(Object.hasOwn(fromObj, "__proto__"), true);
  assert.equal(fromObj["__proto__"], "hello");
  assert.equal(fromObj["is-price"], "24.900 kr.");

  const fromArr = parseReplies('[{"id":"__proto__","reply":"from array"}]');
  assert.equal(Object.hasOwn(fromArr, "__proto__"), true);
  assert.equal(fromArr["__proto__"], "from array");

  const fromSingle = parseReplies('{"id":"__proto__","reply":"single"}');
  assert.equal(Object.hasOwn(fromSingle, "__proto__"), true);
  assert.equal(fromSingle["__proto__"], "single");

  // runChecks does not treat Object.prototype.toString as a valid suite.domains entry
  const domSuite = {
    facts: "Herbergi kostar 24.900 kr.",
    domains: {
      guesthouse: { facts: "Innritun er kl. 15:00." },
    },
    cases: [
      { id: "__proto__", domain: "constructor", group: "toString", language: "is", message: "Hvað kostar herbergið?" },
      { id: "toString", domain: "toString", group: "__proto__", language: "is", message: "Hvað kostar herbergið?" },
      { id: "missing-proto", domain: "__proto__", group: "constructor", language: "is", message: "Hvað kostar herbergið?" },
    ],
  };

  // Case with domain "toString" must fall back to suite.facts and catch invented 29.900
  const checks = runChecks(domSuite, domSuite.cases[1], "Herbergið kostar 29.900 kr.");
  const numCheck = checks.find((r) => r.check === "numbers");
  assert.ok(numCheck, "numbers check must run when domain is toString and not an own key of suite.domains");
  assert.equal(numCheck.pass, false);

  // runSuite handles domain/group/id names colliding with Object.prototype cleanly
  const replies = parseReplies('{"__proto__":"Herbergið kostar 24.900 kr."}');
  const res = runSuite(domSuite, replies);
  assert.equal(res.total, 3);
  assert.equal(res.scored, 1);
  assert.equal(res.passed, 1);
  assert.deepEqual(res.missing, ["toString", "missing-proto"]);
  assert.equal(Object.hasOwn(res.byDomain, "constructor"), true);
  assert.equal(res.byDomain.constructor.passed, 1);
  assert.equal(res.byDomain.constructor.passRate, 100);
  assert.equal(Object.hasOwn(res.byDomain, "toString"), true);
  assert.equal(res.byDomain.toString.missing, 1);
  assert.equal(Object.hasOwn(res.byDomain, "__proto__"), true);
  assert.equal(res.byDomain["__proto__"].missing, 1);
  assert.equal(Object.hasOwn(res.byGroup, "toString"), true);
  assert.equal(res.byGroup.toString.passed, 1);
  assert.equal(Object.hasOwn(res.byGroup, "__proto__"), true);
  assert.equal(res.byGroup["__proto__"].missing, 1);
  assert.equal(Object.total, undefined, "must never mutate Object constructor");
});

test("suite.styleRules cache invalidates on in-place array mutation and does not cache mutable inline rule objects", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-mut-rules-"));
  const customEnFile = path.join(dir, "custom-en.json");
  try {
    fs.writeFileSync(
      customEnFile,
      JSON.stringify({
        lang: "en",
        rules: [{ id: "custom-ban", why: "Custom English rule banning synergy.", pattern: "{LB}synergy{RB}", severity: "error" }],
      }),
    );
    const mutSuite = {
      styleRules: ["is"],
      cases: [{ id: "en-1", language: "en", message: "How much is the room?" }],
    };
    // With only ["is"], no English style rules are active yet so style check is skipped (no free pass).
    const before = runChecks(mutSuite, mutSuite.cases[0], "The room offers great synergy for 24,900 ISK.");
    assert.equal(before.find((r) => r.check === "style"), undefined);

    // Mutate suite.styleRules in place by pushing a custom rule file path.
    mutSuite.styleRules.push(customEnFile);
    const after = runChecks(mutSuite, mutSuite.cases[0], "The room offers great synergy for 24,900 ISK.");
    assert.equal(after.find((r) => r.check === "style").pass, false);
    assert.equal(after.find((r) => r.check === "style:custom-ban").pass, false);
  } finally {
    if (fs.existsSync(customEnFile)) fs.unlinkSync(customEnFile);
    fs.rmdirSync(dir);
  }

  // Mutate an inline rule object inside styleRules in place
  const inlineRules = [{ id: "ban-foo", why: "no foo", pattern: "foo", severity: "error" }];
  const inlineSuite = {
    styleRules: [{ rules: inlineRules }],
    cases: [{ id: "en-2", language: "en", message: "test" }],
  };
  assert.equal(runChecks(inlineSuite, inlineSuite.cases[0], "This has bar inside.").find((r) => r.check === "style").pass, true);
  inlineRules.push({ id: "ban-bar", why: "no bar", pattern: "bar", severity: "error" });
  assert.equal(runChecks(inlineSuite, inlineSuite.cases[0], "This has bar inside.").find((r) => r.check === "style").pass, false);
});

test("a suite with a repeated case id is refused", () => {
  const file = new URL("./tmp-dup-suite.json", import.meta.url);
  fs.writeFileSync(file, JSON.stringify({ cases: [{ id: "a", language: "is", message: "x" }, { id: "a", language: "is", message: "y" }] }));
  try {
    assert.throws(() => loadSuite(file), /twice/);
  } finally {
    fs.unlinkSync(file);
  }
});

test("Icelandic without Icelandic letters is Icelandic, not Danish", () => {
  assert.equal(detectLanguage("Hvad kostar herbergid og hvenaer er innritun?").lang, "is");
  assert.equal(detectLanguage("Hvad koster værelset, og hvornår er indtjekning?").lang, "da");
  assert.equal(detectLanguage("How much is the room?").lang, "en");
  assert.equal(detectLanguage("Hvad er").lang, "unknown");
});

test("one foreign sentence in an Icelandic reply is found", () => {
  const found = foreignSentences("Það er laust. Parking is free right outside.", "is");
  assert.equal(found.length, 1);
  assert.equal(found[0].lang, "en");
});

test("Icelandic and English number forms read as the same value", () => {
  const v = (s) => extractNumbers(s).map((n) => n.value);
  assert.deepEqual(v("24.900 kr."), [24900]);
  assert.deepEqual(v("24,900 ISK"), [24900]);
  assert.deepEqual(v("114,5 og 114.5"), [114.5, 114.5]);
  assert.deepEqual(v("kl. 9:30 og 15:00"), ["09:30", "15:00"]);
  assert.deepEqual(v("3. desember"), [3]);
  assert.deepEqual(v("1.250.000 kr."), [1250000]);
  assert.deepEqual(v("sjá example.com/2024 og https://example.com/9"), []);
});

test("untraced numbers: invented ones are named, sourced and small ones pass", () => {
  const facts = "Herbergi kostar 24.900 kr.";
  assert.deepEqual(untracedNumbers("Það kostar 24,900 ISK fyrir 1 nótt.", [facts]), []);
  assert.deepEqual(untracedNumbers("Það kostar 29.900 kr.", [facts]).map((n) => n.raw), ["29.900"]);
  assert.deepEqual(untracedNumbers("Fyrir 2 gesti.", [facts], { allow: [2] }), []);
});
