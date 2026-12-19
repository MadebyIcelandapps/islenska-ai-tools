import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { detectLanguage, foreignSentences } from "../src/language.mjs";
import { extractNumbers, extractDates, untracedNumbers } from "../src/numbers.mjs";
import { maskAddresses, visibleText, lineCol } from "../src/text.mjs";
import { checkStyle } from "../src/style.mjs";

// --- 1. Language detection: ASCII Icelandic, domains, place names, foreignSentences ---

test("detectLanguage reads ASCII Icelandic across everyday and non-hotel domains as is", () => {
  const cases = [
    "Er opid a morgun?",
    "Eg er a leidinni",
    "Allt i lagi!",
    "Ekkert mal!",
    "Godan daginn",
    "Get eg bokad?",
    "Opid a manudag til fostudags.",
    "Sending tekur 2 daga.",
    "Varan er til a lager.",
    "Timi hja laekni kl. 10.",
    "Endurgreidsla innan 14 daga.",
    "Ferdir fra Reykjavik daglega.",
    "Uppsetning tekur 5 minutur.",
    "Gleymdi lykilordi i innskraningu.",
  ];
  for (const s of cases) {
    const r = detectLanguage(s);
    assert.equal(r.lang, "is", `expected "is" for "${s}", got ${r.lang} ${JSON.stringify(r.score)}`);
  }
});

test("detectLanguage reads Icelandic across shops, clinics, tours and tech support", () => {
  const cases = [
    "Pöntun þín er tilbúin til afhendingar í verslun.",
    "Tímabókun hjá heilsugæslu og endurnýjun á lyfseðli.",
    "Brottför í norðurljósaferð með leiðsögumanni.",
    "Aðgangur og stillingar í stjórnborði fyrir áskrift.",
    "Skilafrestur og endurgreiðsla á vörum í netverslun.",
  ];
  for (const s of cases) {
    const r = detectLanguage(s);
    assert.equal(r.lang, "is", `expected "is" for "${s}", got ${r.lang} ${JSON.stringify(r.score)}`);
  }
});

test("detectLanguage keeps Danish and English separate without folded collisions", () => {
  assert.equal(detectLanguage("Hvad koster værelset, og hvornår er indtjekning?").lang, "da");
  assert.equal(detectLanguage("Hej, kan jeg bestille et bord til i morgen?").lang, "da");
  assert.equal(detectLanguage("Hvad er åbningstiderne på mandag?").lang, "da");
  assert.equal(detectLanguage("Ja, tak!").lang, "da");

  assert.equal(detectLanguage("How much is the room?").lang, "en");
  assert.equal(detectLanguage("What are your opening hours?").lang, "en");
  assert.equal(detectLanguage("They forgot their password.").lang, "en");
  assert.equal(detectLanguage("I was born in Reykjavík.").lang, "en");
  assert.equal(detectLanguage("That is a very thin book.").lang, "en");
  assert.equal(detectLanguage("It takes 5 min to return your order.").lang, "en");
  assert.equal(detectLanguage("Hvad er").lang, "unknown");
});

test("detectLanguage reads short English sentences with Icelandic place names as en", () => {
  const enCases = [
    "Welcome to Þingvellir!",
    "Visit Ísafjörður.",
    "Tours from Reykjavík to Snæfellsnes.",
    "Pickup from Hveragerði is included.",
  ];
  for (const s of enCases) {
    const r = detectLanguage(s);
    assert.equal(r.lang, "en", `expected "en" for "${s}", got ${r.lang} ${JSON.stringify(r.score)}`);
  }
  assert.equal(detectLanguage("Það er laust.").lang, "is");
  assert.equal(detectLanguage("Hvað kostar?").lang, "is");
  assert.equal(detectLanguage("Ferðir til Þingvalla á morgun.").lang, "is");
});

test("foreignSentences does not split on Icelandic abbreviations or ordinal dates", () => {
  const single = "Innritun er kl. 15:00 og kostar 2.500 kr. t.d. fyrir morgunmat.";
  assert.deepEqual(foreignSentences(single, "is"), []);

  const abbrevs = "Dr. Jón svarar m.a. fyrir gesti nr. 4 bls. 2 o.fl. á morgun kl. 10.00.";
  assert.deepEqual(foreignSentences(abbrevs, "is"), []);

  const ordinals = "Opið 1. maí til 3. desember, t.d. 2. til 5. desember fyrir hópa.";
  assert.deepEqual(foreignSentences(ordinals, "is"), []);

  const mixedDate = foreignSentences("Það er laust 3. desember. Parking is free right outside.", "is");
  assert.equal(mixedDate.length, 1);
  assert.equal(mixedDate[0].lang, "en");
  assert.equal(mixedDate[0].sentence, "Parking is free right outside.");

  const mixedKr = foreignSentences("Herbergi kostar 24.900 kr. Parking is free right outside.", "is");
  assert.equal(mixedKr.length, 1);
  assert.equal(mixedKr[0].lang, "en");
  assert.equal(mixedKr[0].sentence, "Parking is free right outside.");

  const mixedRange = foreignSentences("Laus herbergi 2. til 5. desember. Please confirm your booking.", "is");
  assert.equal(mixedRange.length, 1);
  assert.equal(mixedRange[0].lang, "en");
  assert.equal(mixedRange[0].sentence, "Please confirm your booking.");
});

// --- 2. Numbers, clocks, ranges, negatives, dates, and untracedNumbers ---

test("extractNumbers recognizes Icelandic dot clocks and clock ranges without misreading decimals", () => {
  const v = (s) => extractNumbers(s).map((n) => n.value);

  assert.deepEqual(v("Innritun er kl. 15.00."), ["15:00"]);
  assert.deepEqual(v("Morgunmatur er kl. 9.30."), ["09:30"]);
  assert.deepEqual(v("Brottför kl 15.00."), ["15:00"]);
  assert.deepEqual(v("Opnar klukkan 8.15."), ["08:15"]);
  assert.deepEqual(v("Opið kl. 10.00 til 14.00."), ["10:00", "14:00"]);

  assert.deepEqual(v("Opið 10.00-14.00."), ["10:00", "14:00"]);
  assert.deepEqual(v("Opið 10.00\u201314.00."), ["10:00", "14:00"]);
  assert.deepEqual(v("Opið 09.00-17.00."), ["09:00", "17:00"]);
  assert.deepEqual(v("Opið 9.00-17.00."), ["09:00", "17:00"]);
  assert.deepEqual(v("Opið 10:00-14:00."), ["10:00", "14:00"]);
  assert.deepEqual(v("Opið 10:00\u201314:00."), ["10:00", "14:00"]);

  // Non-time decimals and prices must stay numeric
  assert.deepEqual(v("Verð er 14.50 EUR."), [14.5]);
  assert.deepEqual(v("Morgunmatur kostar 2.500 kr."), [2500]);
  assert.deepEqual(v("Verð 10.00-14.00 EUR."), [10, 14]);

  // Exact indices for clock ranges and kl. clocks
  const rangeHits = extractNumbers("Opið 10.00-14.00.");
  assert.equal(rangeHits[0].raw, "10.00");
  assert.equal(rangeHits[0].index, 5);
  assert.equal(rangeHits[1].raw, "14.00");
  assert.equal(rangeHits[1].index, 11);

  const klHit = extractNumbers("kl. 15.00");
  assert.equal(klHit[0].raw, "15.00");
  assert.equal(klHit[0].index, 4);
});

test("untracedNumbers cross-matches dot and colon clocks and catches wrong times", () => {
  assert.deepEqual(untracedNumbers("Innritun er kl. 15.00.", ["Innritun er frá kl. 15:00."]), []);
  assert.deepEqual(untracedNumbers("Opið 10.00-14.00.", ["Opið kl. 10:00 til 14:00."]), []);
  assert.deepEqual(untracedNumbers("Opið kl. 10:00 til 14:00.", ["Opið kl. 10.00-14.00."]), []);
  assert.deepEqual(
    untracedNumbers("Opið 10.00-15.00.", ["Opið kl. 10:00 til 14:00."]).map((n) => n.raw),
    ["15.00"],
  );
});

test("extractNumbers distinguishes number ranges from negative numbers", () => {
  const v = (s) => extractNumbers(s).map((n) => n.value);

  assert.deepEqual(v("2.000-3.000 kr."), [2000, 3000]);
  assert.deepEqual(v("2.000\u20133.000 kr."), [2000, 3000]);
  assert.deepEqual(v("Sending tekur 2-5 dagar."), [2, 5]);
  assert.deepEqual(v("Afsláttur er 10-15%."), [10, 15]);

  assert.deepEqual(v("-5°C"), [-5]);
  assert.deepEqual(v("Hitinn er -10,5 gráður."), [-10.5]);
  assert.deepEqual(v("Hitinn er -5 til -2°C."), [-5, -2]);

  // Negative numbers must not match positive facts or allowUpTo
  assert.deepEqual(untracedNumbers("Hitinn er -5°C.", ["Hitinn er 5°C."]).map((n) => n.raw), ["-5"]);
  assert.deepEqual(untracedNumbers("Hitinn er -1°C.", ["Hitinn er 1°C."]).map((n) => n.raw), ["-1"]);
  assert.deepEqual(untracedNumbers("Hitinn er -5°C.", ["Hitinn er -5°C."]), []);
});

test("extractDates parses Icelandic written, dotted and ISO dates and skips non-dates", () => {
  const d1 = extractDates("3. desember 2026");
  assert.deepEqual(d1, [{
    raw: "3. desember 2026",
    day: 3,
    month: 12,
    year: 2026,
    key: "2026-12-03",
    monthDay: "12-03",
    index: 0,
    end: 16,
  }]);

  const d2 = extractDates("03. desember");
  assert.equal(d2.length, 1);
  assert.equal(d2[0].day, 3);
  assert.equal(d2[0].month, 12);
  assert.equal(d2[0].year, null);
  assert.equal(d2[0].key, "12-03");
  assert.equal(d2[0].monthDay, "12-03");

  assert.equal(extractDates("03.12.2026")[0].key, "2026-12-03");
  assert.equal(extractDates("3.12.2026")[0].key, "2026-12-03");
  assert.equal(extractDates("03.12.")[0].key, "12-03");
  assert.equal(extractDates("3.12.")[0].key, "12-03");
  assert.equal(extractDates("2026-12-03")[0].key, "2026-12-03");

  // Abbreviations and all 12 months
  const months = [
    ["1. janúar", "01-01"], ["2. febrúar", "02-02"], ["3. mars", "03-03"], ["4. apríl", "04-04"],
    ["5. maí", "05-05"], ["6. júní", "06-06"], ["7. júlí", "07-07"], ["8. ágúst", "08-08"],
    ["9. september", "09-09"], ["10. október", "10-10"], ["11. nóvember", "11-11"], ["12. desember", "12-12"],
    ["15. jan.", "01-15"], ["16. feb.", "02-16"], ["17. mar.", "03-17"], ["18. apr.", "04-18"],
    ["19. sep.", "09-19"], ["20. sept.", "09-20"], ["21. okt.", "10-21"], ["22. nóv.", "11-22"], ["23. des.", "12-23"],
  ];
  for (const [text, expected] of months) {
    const found = extractDates(text);
    assert.equal(found.length, 1, `expected 1 date in "${text}"`);
    assert.equal(found[0].key, expected, `wrong key for "${text}"`);
  }

  // Non-dates must not be extracted as dates
  assert.deepEqual(extractDates("Verð er 3.12 EUR."), []);
  assert.deepEqual(extractDates("Innritun kl. 12.10."), []);
  assert.deepEqual(extractDates("31.02.2026"), []);
  assert.deepEqual(extractDates("Sjá https://example.com/2026-12-03"), []);
});

test("extractNumbers preserves 3. desember compatibility and extracts full numeric dates cleanly", () => {
  assert.deepEqual(extractNumbers("3. desember"), [{ raw: "3", value: 3, index: 0 }]);
  assert.deepEqual(extractNumbers("03.12.2026"), [{ raw: "03.12.2026", value: "2026-12-03", index: 0 }]);
  assert.deepEqual(extractNumbers("3.12.2026"), [{ raw: "3.12.2026", value: "2026-12-03", index: 0 }]);
  assert.deepEqual(extractNumbers("2026-12-03"), [{ raw: "2026-12-03", value: "2026-12-03", index: 0 }]);
});

test("untracedNumbers cross-matches dates across written, dotted and ISO formats", () => {
  assert.deepEqual(untracedNumbers("Laust 03.12.2026.", ["Laus herbergi eru 3. desember 2026."]), []);
  assert.deepEqual(untracedNumbers("Laust 3. desember 2026.", ["Laus herbergi eru 03.12.2026."]), []);
  assert.deepEqual(untracedNumbers("Laust 03.12.", ["Laus herbergi eru 3. desember."]), []);
  assert.deepEqual(untracedNumbers("Laust 3. desember.", ["Laus herbergi eru 03.12."]), []);
  assert.deepEqual(untracedNumbers("Laust 2026-12-03.", ["Laus herbergi eru 3. desember 2026."]), []);
  assert.deepEqual(untracedNumbers("Laust 3. desember 2026.", ["Laus herbergi eru 2026-12-03."]), []);

  assert.deepEqual(
    untracedNumbers("Laust 04.12.2026.", ["Laus herbergi eru 3. desember 2026."]).map((n) => n.raw),
    ["04.12.2026"],
  );
  assert.deepEqual(
    untracedNumbers("Laust 03.12.2026.", ["Laus herbergi eru 3. desember."]).map((n) => n.raw),
    ["03.12.2026"],
  );
});

test("untracedNumbers catches 0 hallucination and parses mixed, leading-zero, 4+ decimal and NBSP numbers", () => {
  assert.deepEqual(
    untracedNumbers("Það kostar 0 kr.", ["Morgunmatur kostar 2.500 kr."]).map((n) => n.raw),
    ["0"],
  );
  assert.deepEqual(untracedNumbers("Það kostar 0 kr.", ["Aðgangur kostar 0 kr."]), []);
  assert.deepEqual(untracedNumbers("Það kostar 0 kr.", ["Verð er 2.500 kr."], { allow: [0] }), []);

  const v = (s) => extractNumbers(s).map((n) => n.value);
  assert.deepEqual(v("24.900,50 kr."), [24900.5]);
  assert.deepEqual(v("24,900.50 ISK"), [24900.5]);
  assert.deepEqual(v("0,125"), [0.125]);
  assert.deepEqual(v("0.125"), [0.125]);
  assert.deepEqual(v("3,1415 og 3.1415"), [3.1415, 3.1415]);
  assert.deepEqual(v("24\u00a0900 kr."), [24900]);
  assert.deepEqual(v("24\u202f900 kr."), [24900]);

  assert.deepEqual(untracedNumbers("Það kostar 24,900.50 ISK.", ["Verð er 24.900,50 kr."]), []);
  assert.deepEqual(untracedNumbers("Það kostar 24\u00a0900 kr.", ["Verð er 24.900 kr."]), []);
});

// --- 3. Text helpers: maskAddresses and visibleText ---

test("maskAddresses masks subdomains and broader TLDs without swallowing trailing punctuation", () => {
  const subdomains = "Sjá app.vaki.chat, booking.example.is og docs.example.co.uk!";
  const maskedSub = maskAddresses(subdomains);
  assert.equal(maskedSub.length, subdomains.length);
  assert.doesNotMatch(maskedSub, /vaki|booking|docs|example/);
  assert.equal(maskedSub[subdomains.indexOf(",")], ",");
  assert.equal(maskedSub[subdomains.length - 1], "!");

  const url = "Sjá " + "https://example.com" + ". Næsta setning.";
  const maskedUrl = maskAddresses(url);
  assert.equal(maskedUrl.length, url.length);
  assert.doesNotMatch(maskedUrl, /example/);
  assert.equal(maskedUrl[url.indexOf(". N")], ".");

  const urlPath = "Sjá https://example.com/sida. Næsta setning.";
  const maskedPath = maskAddresses(urlPath);
  assert.equal(maskedPath.length, urlPath.length);
  assert.doesNotMatch(maskedPath, /example|sida/);
  assert.equal(maskedPath[urlPath.indexOf(". N")], ".");

  const email = "Skrifaðu á info@example.com, takk; eða support@example.org?";
  const maskedEmail = maskAddresses(email);
  assert.equal(maskedEmail.length, email.length);
  assert.doesNotMatch(maskedEmail, /example/);
  assert.equal(maskedEmail[email.indexOf(",")], ",");
  assert.equal(maskedEmail[email.length - 1], "?");

  const tlds = "foo.ai bar.dk baz.no qux.se quux.info trip.travel site.co: bæ.";
  const maskedTlds = maskAddresses(tlds);
  assert.equal(maskedTlds.length, tlds.length);
  assert.doesNotMatch(maskedTlds, /foo|bar|baz|qux|quux|trip|site/);
  assert.equal(maskedTlds[tlds.indexOf(":")], ":");
});

test("visibleText handles quoted > inside HTML tag attributes while preserving length and lines", () => {
  const html = '<a title="1 > 0"\ndata-x=\'a > b\' class="smíði">Gert á Íslandi</a>';
  const seen = visibleText("page.html", html);
  assert.equal(seen.length, html.length);
  assert.equal(seen.split("\n").length, html.split("\n").length);
  assert.doesNotMatch(seen, /smíði|data-x|title/);
  assert.match(seen, /Gert á Íslandi/);
  assert.deepEqual(checkStyle(html, { fileName: "page.html", scope: "product" }), []);
});

test("visibleText blanks Markdown fences, inline code and link/image URLs while keeping visible text and positions", () => {
  const md = [
    "Lína eitt.",
    "```js",
    'const s = "smíðað og skrunaðu";',
    "```",
    "~~~txt",
    "skrunaðu hér líka",
    "~~~",
    "Notaðu `skrunaðu` og ``smíðað ` hér`` í kóða.",
    "Sjá [Gert á Íslandi](/slod/smíðað) og ![Mynd](img/skrunaðu_(1).png).",
    "En [smíðað](https://example.com/ok) á enn að finnast.",
  ].join("\n");

  const seen = visibleText("README.md", md);
  assert.equal(seen.length, md.length);
  assert.equal(seen.split("\n").length, md.split("\n").length);
  assert.doesNotMatch(seen, /const s|skrunaðu/);
  assert.match(seen, /\[Gert á Íslandi\]/);
  assert.match(seen, /!\[Mynd\]/);
  assert.match(seen, /\[smíðað\]/);

  // Same for .markdown extension
  assert.equal(visibleText("notes.markdown", md), seen);

  // Style check on the Markdown file flags ONLY the visible link text on line 10 at the right column
  const hits = checkStyle(md, { fileName: "README.md", scope: "product" });
  assert.equal(hits.length, 1, `expected 1 hit, got ${JSON.stringify(hits)}`);
  assert.equal(hits[0].rule, "smid");
  assert.equal(hits[0].line, 10);
  const expectedCol = lineCol(md, md.indexOf("[smíðað]") + 1).column;
  assert.equal(hits[0].column, expectedCol);
});

test("visibleText handles emoji UTF-16 alignment, nested fences, line-start inline code and angle-bracket links in Markdown", () => {
  const md = [
    "````md",
    "```",
    "skrunaðu inni í fjögurra stafa kóðablokk",
    "```",
    "````",
    "```skrunaðu``` og [Gert á Íslandi](<https://example.com/a)b>)",
    "🇮🇸 `skrunaðu` og [smíðað](https://example.com/ok)",
  ].join("\n");

  const seen = visibleText("guide.md", md);
  assert.equal(seen.length, md.length);
  assert.equal(seen.split("\n").length, md.split("\n").length);
  assert.doesNotMatch(seen, /skrunaðu/);
  assert.match(seen, /\[Gert á Íslandi\]/);
  assert.match(seen, /\[smíðað\]/);

  const hits = checkStyle(md, { fileName: "guide.md", scope: "product" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].rule, "smid");
  assert.equal(hits[0].line, 7);
  assert.equal(hits[0].column, lineCol(md, md.indexOf("[smíðað]") + 1).column);
});

test("edge cases: leap years, date ranges, ordinal dash ranges, and zero node:* imports in browser-shared modules", () => {
  assert.equal(extractDates("29.02.2024").length, 1);
  assert.equal(extractDates("29.02.2026").length, 0);
  assert.deepEqual(extractDates("Opið kl. 10.00 til 12.10."), []);
  assert.deepEqual(extractDates("Opið 10.00-12.10."), []);

  // Date ranges ending in .YYYY must not be misread as dot clock ranges or broken by '-'
  assert.deepEqual(extractNumbers("03.12-05.12.2026").map((n) => n.value), [3.12, "2026-12-05"]);
  assert.deepEqual(extractNumbers("03.12.2026-05.12.2026").map((n) => n.value), ["2026-12-03", "2026-12-05"]);
  assert.deepEqual(extractNumbers("03.12.-05.12.").map((n) => n.value), ["12-03", "12-05"]);

  // Ordinal range with spaced hyphen stays one Icelandic sentence
  assert.deepEqual(foreignSentences("Opið 2. - 5. desember fyrir alla gesti.", "is"), []);

  // NBSP thousands with decimal and Unicode minus sign
  assert.deepEqual(extractNumbers("24\u00a0900,50 kr.").map((n) => n.value), [24900.5]);
  assert.deepEqual(extractNumbers("Hitinn er \u22125°C.").map((n) => n.value), [-5]);
  assert.deepEqual(extractNumbers("(a)-5 og UTF-8").map((n) => n.value), [5, 8]);

  // Browser compatibility: zero node:* imports in language.mjs, numbers.mjs, text.mjs
  for (const rel of ["../src/language.mjs", "../src/numbers.mjs", "../src/text.mjs"]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.doesNotMatch(src, /from\s+["']node:/, `${rel} must not import node:* modules`);
  }
});
