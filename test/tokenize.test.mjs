import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize, foldWord } from "../src/tokenize.mjs";
import { scanHtmlTokens, visibleText } from "../src/text.mjs";

test("src/tokenize.mjs has zero node:* imports", () => {
  const src = fs.readFileSync(new URL("../src/tokenize.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
});

test("masking preserves exact 1:1 UTF-16 offsets for HTML inline vs block boundaries and Markdown", () => {
  const html = "<p>Svar frá <strong>Kári</strong>.</p><p>Næsta lína á https://example.com/a og a@example.com.</p>";
  const doc = tokenize(html, { fileName: "page.html" });
  assert.equal(doc.format, "html");
  assert.equal(doc.maskedText.length, html.length);

  const fra = doc.tokens.find((t) => t.lower === "frá");
  const kari = doc.tokens.find((t) => t.raw === "Kári");
  const naesta = doc.tokens.find((t) => t.raw === "Næsta");
  assert.ok(fra && kari && naesta);
  assert.equal(html.slice(kari.start, kari.end), "Kári");
  assert.equal(kari.hasHardBoundaryBefore, false, "inline <strong> must not insert hard boundary");
  assert.equal(naesta.hasHardBoundaryBefore, true, "block </p><p> must insert hard boundary");
  assert.equal(doc.tokens.some((t) => t.lower === "example"), false, "URLs and emails must be masked");

  const md = "Lína eitt.\n```js\nconst x = 'mér langar';\n```\nSjá `kóði` og [texti](https://example.com/slod) hér.";
  const mdoc = tokenize(md, { fileName: "doc.md" });
  assert.equal(mdoc.format, "markdown");
  assert.equal(mdoc.maskedText.length, md.length);
  assert.equal(mdoc.tokens.some((t) => t.lower === "langar" || t.lower === "kóði" || t.lower === "slod"), false);
  const texti = mdoc.tokens.find((t) => t.lower === "texti");
  assert.ok(texti);
  assert.equal(md.slice(texti.start, texti.end), "texti");
  assert.equal(texti.line, 5);
  assert.equal(mdoc.offsetToLineCol(texti.start).line, 5);
});

test("Icelandic abbreviations, ordinals vs 4-digit years, and context-sensitive terminal units", () => {
  const s1 = "Verðið er t.d. 24.900 kr. fyrir tvo, þ.e. kl. 15.00 þann 3. desember á 1. hæð.";
  const d1 = tokenize(s1);
  assert.equal(d1.sentences.length, 1, `expected 1 sentence, got ${JSON.stringify(d1.sentences.map((s) => s.raw))}`);
  assert.ok(d1.tokens.some((t) => t.kind === "abbrev" && t.lower === "t.d."));
  assert.ok(d1.tokens.some((t) => t.kind === "abbrev" && t.lower === "kr."));
  assert.ok(d1.tokens.some((t) => t.kind === "abbrev" && t.lower === "kl."));
  assert.ok(d1.tokens.some((t) => t.kind === "ordinal" && t.raw === "3." && t.value === 3));
  assert.ok(d1.tokens.some((t) => t.kind === "clock" && t.raw === "15.00" && t.value === "15:00"));
  assert.ok(d1.tokens.some((t) => t.kind === "number" && t.raw === "24.900" && t.value === 24900 && t.rawFormat === "is-dot-thousands"));

  // Terminal unit/legal abbrev splits before capitalized new sentence, stays intact before lowercase.
  const d2 = tokenize("Verðið er 24.900 kr. Morgunmatur fylgir. Hraun ehf. svarar gestum. Rekstraraðili er Hraun ehf. Nánar á síðunni.");
  assert.deepEqual(
    d2.sentences.map((s) => s.raw),
    [
      "Verðið er 24.900 kr.",
      "Morgunmatur fylgir.",
      "Hraun ehf. svarar gestum.",
      "Rekstraraðili er Hraun ehf.",
      "Nánar á síðunni.",
    ],
  );

  // Four-digit years split sentences normally while ordinals do not.
  const d3 = tokenize("Opnað 2024. Nýtt húsnæði tók við 2. til 5. desember.");
  assert.equal(d3.sentences.length, 2, JSON.stringify(d3.sentences.map((s) => s.raw)));
});

test("clocks, dates, numbers, Icelandic quotes, and hyphenated compounds", () => {
  const doc = tokenize("Opið 10.00-14.00 og 10.00 EUR. Dagsetning 03.12.2026 og 2026-12-03. Vextir eru 3,5%.");
  const clocks = doc.tokens.filter((t) => t.kind === "clock");
  assert.deepEqual(clocks.map((c) => c.value), ["10:00", "14:00"]);
  const eurNum = doc.tokens.find((t) => t.kind === "number" && t.raw === "10.00");
  assert.ok(eurNum, "10.00 EUR must remain a number token, not a clock");
  const dates = doc.tokens.filter((t) => t.kind === "date");
  assert.deepEqual(dates.map((d) => d.value), ["2026-12-03", "2026-12-03"]);
  const pct = doc.tokens.find((t) => t.kind === "number" && t.raw === "3,5");
  assert.equal(pct?.value, 3.5);
  assert.equal(pct?.rawFormat, "is-comma-decimal");

  // Quotes: Icelandic „...“ vs English “...”
  const q1 = tokenize("„Bóka núna“ og “Book now”");
  assert.deepEqual(
    q1.tokens.filter((t) => t.kind.startsWith("quote")).map((t) => t.kind),
    ["quote-open", "quote-close", "quote-open-en", "quote-close-en"],
  );

  // Suspensive hyphen vs compound hyphen
  const hyp = tokenize("Inn- og útritun í Kári-appið.");
  assert.ok(hyp.tokens.some((t) => t.kind === "word-prefix" && t.lower === "inn-"));
  const comp = hyp.tokens.find((t) => t.kind === "compound-hyphen");
  assert.ok(comp);
  assert.deepEqual(comp.parts, ["Kári", "appið"]);
});

test("folded words, ASCII-Icelandic sentence flag, and email quote masking", () => {
  assert.equal(foldWord("Þjóðhátíð"), "thjodhatid");
  assert.equal(foldWord("Gæðabók"), "gaedabok");

  const asciiDoc = tokenize("Get eg bokad ferd a morgun eda hvenaer opnid thid?");
  assert.equal(asciiDoc.sentences.length, 1);
  assert.equal(asciiDoc.sentences[0].lang, "is");
  assert.equal(asciiDoc.sentences[0].hasAsciiIcelandic, true);

  const normalIs = tokenize("Get ég bókað ferð á morgun?");
  assert.equal(normalIs.sentences[0].lang, "is");
  assert.equal(normalIs.sentences[0].hasAsciiIcelandic, false);

  const email = tokenize("Svar okkar hér.\n> Mér langar í kaffi.\nKveðja.", { maskEmailQuotes: true });
  assert.equal(email.tokens.some((t) => t.lower === "langar"), false, "email > quote should be masked when maskEmailQuotes is true");
  assert.ok(email.maskedSpans.some((s) => s.kind === "email-quote" && s.isHardBoundary));

  // Quoted terminal punctuation followed by capitalized sentence splits cleanly into 2 sentences.
  const quoted = tokenize("„Hæ!“ Mig finnst þetta gott.");
  assert.equal(quoted.sentences.length, 2, JSON.stringify(quoted.sentences.map((s) => s.raw)));
  assert.equal(quoted.sentences[0].raw, "„Hæ!“");
  assert.equal(quoted.sentences[0].inQuote, true);
  assert.equal(quoted.sentences[1].raw, "Mig finnst þetta gott.");
  assert.equal(quoted.sentences[1].inQuote, false);

  // Lowercase speech tag stays attached to its quote.
  const speechTag = tokenize("„Mér langar í kaffi,“ sagði gesturinn.");
  assert.equal(speechTag.sentences.length, 1);
  assert.equal(speechTag.sentences[0].inQuote, true);
});

test("maskDocument masks unclosed <script>, <style> and HTML comments through EOF", () => {
  for (const [label, src, kind] of [
    ["unclosed script", "<script>Þessvegna jökulhlaup", "html-script"],
    ["unclosed script with attrs", '<script type="module">Þessvegna jökulhlaup', "html-script"],
    ["unclosed style", '<style>body { content: "Þessvegna jökulhlaup" }', "html-style"],
    ["unclosed comment", "<!-- Þessvegna jökulhlaup", "html-comment"],
  ]) {
    const docHtml = tokenize(src, { format: "html" });
    assert.equal(docHtml.maskedText.length, src.length, `${label}: UTF-16 length preserved`);
    assert.equal(docHtml.tokens.length, 0, `${label} (html): expected 0 visible tokens, got ${JSON.stringify(docHtml.tokens.map((t) => t.raw))}`);
    assert.equal(docHtml.maskedSpans.length, 1);
    assert.equal(docHtml.maskedSpans[0].kind, kind);
    assert.equal(docHtml.maskedSpans[0].start, 0);
    assert.equal(docHtml.maskedSpans[0].end, src.length);

    const docMd = tokenize(src, { format: "markdown" });
    assert.equal(docMd.tokens.length, 0, `${label} (markdown): expected 0 visible tokens`);
    assert.equal(visibleText("page.html", src).trim(), "", `${label}: visibleText blanks through EOF`);
  }

  // Closed script still exposes visible text after </script>.
  const closed = tokenize("<script>jökulhlaup</script><p>Halló</p>", { format: "html" });
  assert.deepEqual(
    closed.tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Halló"],
  );
});

test("maskDocument and visibleText handle quoted closing tags, <script/>/<style/>, and incomplete attribute-bearing tags", () => {
  const surroundedCases = [
    [
      "quoted </script> inside double-quoted attribute",
      '<p>Þessvegna norðurljósabjarmi</p><script data-close="</script>">const label=\'Þessvegna gljúfurkambur\';</script><p>Þessvegna</p>',
      ["Þessvegna", "norðurljósabjarmi", "Þessvegna"],
      "html-script",
    ],
    [
      "quoted </script> inside single-quoted attribute",
      "<p>Þessvegna</p><script data-close='</script>'>const x=\"Þessvegna jökulsprunga\";</script><p>Halló</p>",
      ["Þessvegna", "Halló"],
      "html-script",
    ],
    [
      "quoted </style> inside attribute",
      '<p>Þessvegna dalalæða</p><style data-close="</style>">body{content:\'Þessvegna hraunslétta\'}</style><p>Þessvegna</p>',
      ["Þessvegna", "dalalæða", "Þessvegna"],
      "html-style",
    ],
    [
      "HTML <script/> slash opening tag",
      "<p>Þessvegna fjallganga</p><script/>Þessvegna sandeyri</script><p>Þessvegna</p>",
      ["Þessvegna", "fjallganga", "Þessvegna"],
      "html-script",
    ],
    [
      "HTML <style/> slash opening tag",
      "<p>Þessvegna víkurklettur</p><style/>Þessvegna meldýr</style><p>Þessvegna</p>",
      ["Þessvegna", "víkurklettur", "Þessvegna"],
      "html-style",
    ],
    [
      "incomplete attribute-bearing opening tag after visible text",
      "<p>Þessvegna heiðarbýli</p><input disabled placeholder='Þessvegna skriðjökull'",
      ["Þessvegna", "heiðarbýli"],
      "html-tag",
    ],
  ];

  for (const [label, src, expectedWords, expectedSpanKind] of surroundedCases) {
    for (const format of ["html", "markdown"]) {
      const doc = tokenize(src, { format });
      assert.equal(doc.maskedText.length, src.length, `${label} (${format}): UTF-16 length preserved`);
      assert.deepEqual(
        doc.tokens.filter((t) => t.kind === "word").map((t) => t.raw),
        expectedWords,
        `${label} (${format}): unexpected visible words`,
      );
      assert.ok(
        doc.maskedSpans.some((s) => s.kind === expectedSpanKind),
        `${label} (${format}): expected masked span kind ${expectedSpanKind}`,
      );
    }
    const vis = visibleText("page.html", src);
    assert.equal(vis.length, src.length, `${label}: visibleText UTF-16 length preserved`);
    assert.deepEqual(
      vis.trim().split(/\s+/).filter(Boolean),
      expectedWords,
      `${label}: visibleText exposed hidden markup`,
    );
  }

  for (const [label, src] of [
    ["standalone quoted </script>", '<script data-close="</script>">Þessvegna gljúfurkambur</script>'],
    ["standalone quoted </style>", '<style data-close="</style>">Þessvegna hraunslétta</style>'],
    ["standalone <script/>", "<script/>Þessvegna sandeyri</script>"],
    ["standalone <style/>", "<style/>Þessvegna meldýr</style>"],
    ["standalone incomplete <input> missing >", "<input disabled placeholder='Þessvegna skriðjökull'"],
    ["standalone incomplete <input> with unclosed quote", '<input disabled placeholder="Þessvegna kaldbaksnes'],
    ["standalone unclosed <script> opening tag", '<script data-close="</script>"'],
  ]) {
    assert.equal(visibleText("page.html", src).trim(), "", `${label}: visibleText must blank entirely`);
    const doc = tokenize(src, { format: "html" });
    assert.equal(doc.tokens.length, 0, `${label}: expected 0 visible tokens, got ${JSON.stringify(doc.tokens.map((t) => t.raw))}`);
  }

  // Negative guards: plain prose with '<' and non-script tag names stay visible.
  for (const plain of ["Verð er < 5000 kr. Þessvegna.", "Ef x<a og Þessvegna."]) {
    assert.equal(visibleText("page.html", plain), plain, `plain text must not be masked: ${plain}`);
    assert.ok(tokenize(plain, { format: "html" }).tokens.some((t) => t.raw === "Þessvegna"));
  }
  const nonScript = "<scripting>Þessvegna</scripting>";
  assert.equal(visibleText("page.html", nonScript).trim(), "Þessvegna");
  assert.deepEqual(
    tokenize(nonScript, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Þessvegna"],
  );
});

test("scanHtmlTokens masks valid custom elements (Icelandic letters, underscore, period) and quoted closing script/style tags", () => {
  const cases = [
    [
      "custom element with Icelandic letter (open + close)",
      '<is-þing data-note="Þessvegna hraunslétta">Þessvegna norðurljósabjarmi</is-þing>',
      ["Þessvegna", "norðurljósabjarmi"],
      "html-tag",
    ],
    [
      "custom element with underscore (open + close)",
      '<my-card_v2 data-note="Þessvegna skriðjökull">Þessvegna heiðarbýli</my-card_v2>',
      ["Þessvegna", "heiðarbýli"],
      "html-tag",
    ],
    [
      "custom element with period (open + close)",
      '<is-card.ui data-note="Þessvegna kaldbaksnes">Þessvegna fjallganga</is-card.ui>',
      ["Þessvegna", "fjallganga"],
      "html-tag",
    ],
    [
      "custom element with PCEN middle dot U+00B7 (open + close)",
      '<is-þing·kort data-note="Þessvegna hraunhólar">Þessvegna kaldbaksnes</is-þing·kort>',
      ["Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "custom element with PCEN trailing dot before attributes (open + close)",
      '<is-card. data-note="Þessvegna fjallaskjól">Þessvegna dalalæða</is-card.>',
      ["Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline custom element with PCEN trailing dot after text with attribute",
      'foo<is-card. data-note="Þessvegna fjallaskjól">Þessvegna dalalæða</is-card.>',
      ["foo", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "custom element with PCEN trailing dot and boolean attribute",
      '<is-card. disabled>Þessvegna dalalæða</is-card.>',
      ["Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline custom element with PCEN trailing dot and immediate >",
      'foo<is-card.>Þessvegna dalalæða</is-card.>',
      ["foo", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline custom element with PCEN trailing dot and boolean attribute",
      'Texti<is-card. disabled>Þessvegna dalalæða</is-card.>',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline custom element with PCEN trailing dot and uppercase boolean attribute",
      'Texti<is-card. DISABLED>Þessvegna dalalæða</is-card.>',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline custom element with PCEN trailing dot and boolean attribute without close tag",
      'Texti<is-card. disabled>Þessvegna dalalæða',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline standard tag with uppercase boolean attribute and quoted data attribute",
      'Texti<input DISABLED data-note="Þessvegna hraunhólar">Þessvegna kaldbaksnes',
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline standard tag with TitleCase boolean attribute and quoted data attribute",
      'Texti<input Disabled data-note="Þessvegna hraunhólar">Þessvegna kaldbaksnes',
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline PCEN custom element with uppercase boolean attribute and quoted data attribute",
      'Texti<is-þing·kort HIDDEN data-note="Þessvegna fjallaskjól">Þessvegna norðurfell</is-þing·kort>',
      ["Texti", "Þessvegna", "norðurfell"],
      "html-tag",
    ],
    [
      "incomplete tag with uppercase boolean attribute and quoted data attribute",
      'Góðan <input DISABLED data-note="Þessvegna klettaborg"',
      ["Góðan"],
      "html-tag",
    ],
    [
      "inline incomplete tag after text with uppercase boolean attribute and quoted data attribute",
      'Texti<input DISABLED data-note="Þessvegna klettaborg"',
      ["Texti"],
      "html-tag",
    ],
    [
      "inline incomplete trailing-dot tag with uppercase boolean attribute and quoted data attribute",
      'Texti<is-card. DISABLED data-note="Þessvegna klettaborg"',
      ["Texti"],
      "html-tag",
    ],
    [
      "inline standard tag with single boolean attribute right after text",
      'Veldu<span hidden>Þessvegna dalalæða</span>',
      ["Veldu", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline standard tag with multiple boolean attributes right after text",
      'Texti<span hidden inert>Þessvegna skjaldbreið</span>',
      ["Texti", "Þessvegna", "skjaldbreið"],
      "html-tag",
    ],
    [
      "inline standard tag with multiple uppercase boolean attributes right after text",
      'Texti<span HIDDEN INERT>Þessvegna skjaldbreið</span>',
      ["Texti", "Þessvegna", "skjaldbreið"],
      "html-tag",
    ],
    [
      "inline void tag with multiple boolean attributes without close tag",
      'Texti<input disabled readonly required>Þessvegna skjaldbreið',
      ["Texti", "Þessvegna", "skjaldbreið"],
      "html-tag",
    ],
    [
      "inline void input with unquoted type/value and numeric data-1 attribute",
      "Texti<input type=hidden data-1 value=fjallaskjól>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline incomplete void input with unquoted type/value and numeric data-123 attribute",
      "Texti<input type=hidden data-123 value=skjaldbreið",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline void input with formnovalidate and unquoted type/value",
      "Texti<input type=submit formnovalidate value=hraunhólar>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline void input with uppercase FORMNOVALIDATE and DATA-1 with unquoted value",
      "Texti<input type=submit FORMNOVALIDATE DATA-1 value=hraunhólar>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline void input with arbitrary custom bare flag and unquoted value",
      "Texti<input type=hidden customflag value=fjallaskjól>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline incomplete void input with arbitrary custom bare flag and unquoted value",
      "Texti<input type=hidden customflag value=skjaldbreið",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline void input with arbitrary custom bare flag and arbitrary unquoted key=value",
      "Texti<input foo bar=fjallaskjól>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline incomplete void input with arbitrary custom bare flag and arbitrary unquoted key=value",
      "Texti<input foo bar=skjaldbreið",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline non-void div with custom bare flag and unquoted strong id attribute without close tag",
      "Texti<div customflag id=fjallaskjól>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline incomplete non-void div with custom bare flag and unquoted strong id attribute",
      "Texti<div customflag id=skjaldbreið",
      ["Texti"],
      "html-block",
    ],
    [
      "inline trailing-dot custom element with custom flag and unquoted strong title attribute",
      "Texti<is-card. customflag title=fjallaskjól>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with custom flag and unquoted strong title attribute containing error word",
      "Texti<is-card. customflag title=Þessvegna>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline incomplete trailing-dot custom element with custom flag and unquoted strong title attribute",
      "Texti<is-card. customflag title=fjallaskjól",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with custom flag and unquoted strong title attribute resolved by close tag",
      "Texti<is-card. customflag title=fjallaskjól>Þessvegna dalalæða</is-card.>",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline p with bare class and space-padded punctuated unquoted title attribute",
      "Texti<p class title= bláfjöll!>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline incomplete p with bare class and space-padded punctuated unquoted title attribute at EOF",
      "Texti<p class title= fjallakofi!",
      ["Texti"],
      "html-block",
    ],
    [
      "inline p with bare class and punctuated unquoted id attribute containing error word",
      "Texti<p class id=Þessvegna!>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-block",
    ],
    [
      "inline incomplete p with bare class and punctuated unquoted id attribute at EOF",
      "Texti<p class id=Þessvegna!",
      ["Texti"],
      "html-block",
    ],
    [
      "inline p with bare class and comma-separated unquoted title attribute",
      "Texti<p class title=bláfjöll,fjallakofi>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline void input with Unicode bare flag sérmerkt and quoted value",
      'Texti<input type=hidden sérmerkt value="Þessvegna fjallaskjól">Þessvegna kaldbaksnes',
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline incomplete void input with Unicode bare flag sérmerkt and quoted value",
      'Texti<input type=hidden sérmerkt value="Þessvegna fjallaskjól"',
      ["Texti"],
      "html-tag",
    ],
    [
      "inline void input with Unicode bare flag sérmerkt and unquoted value",
      "Texti<input type=hidden sérmerkt value=fjallaskjól>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline incomplete void input with Unicode bare flag sérmerkt and unquoted value",
      "Texti<input type=hidden sérmerkt value=fjallaskjól",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline void input with structurally parsed punctuation bare flag and unquoted value",
      "Texti<input type=hidden sérmerkt! value=fjallaskjól>Þessvegna kaldbaksnes",
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-tag",
    ],
    [
      "inline non-void div with Unicode bare flag sérmerkt and quoted value",
      'Texti<div sérmerkt value="Þessvegna fjallaskjól">Þessvegna kaldbaksnes</div>',
      ["Texti", "Þessvegna", "kaldbaksnes"],
      "html-block",
    ],
    [
      "inline incomplete non-void div with Unicode bare flag sérmerkt and quoted value",
      'Texti<div sérmerkt value="Þessvegna fjallaskjól"',
      ["Texti"],
      "html-block",
    ],
    [
      "inline p with bare class and unquoted nonce attribute (optional end tag)",
      "Texti<p class nonce=landmannalaugar>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline incomplete p with bare class and unquoted nonce attribute",
      "Texti<p class nonce=landmannalaugar",
      ["Texti"],
      "html-block",
    ],
    [
      "inline p with bare class and numeric nonce attribute",
      "Texti<p class nonce=12345>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline p with Unicode bare flag sérmerkt and unquoted nonce attribute",
      "Texti<p sérmerkt nonce=landmannalaugar>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline incomplete p with Unicode bare flag sérmerkt and unquoted nonce attribute",
      "Texti<p sérmerkt nonce=landmannalaugar",
      ["Texti"],
      "html-block",
    ],
    [
      "inline p with bare class and unquoted integrity attribute",
      "Texti<p class integrity=hraunhólar>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline incomplete trailing-dot custom element with numeric data-1 and unquoted title",
      "Texti<is-card. data-1 title=skjaldbreið",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline standard tag with multiple custom boolean attributes resolved by close tag",
      'Texti<span foo bar>Þessvegna skjaldbreið</span>',
      ["Texti", "Þessvegna", "skjaldbreið"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with multiple custom boolean attributes resolved by close tag",
      'Texti<is-card. foo bar>Þessvegna dalalæða</is-card.>',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "block standard tag with single boolean attribute right after text",
      'Veldu<option selected>Þessvegna dalalæða</option>',
      ["Veldu", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "custom element with PCEN supplementary symbol U+1F30B (open + close)",
      '<is-🌋 data-note="Þessvegna skriðjökull">Þessvegna skjaldbreið</is-🌋>',
      ["Þessvegna", "skjaldbreið"],
      "html-tag",
    ],
    [
      "incomplete PCEN custom element with trailing dot missing >",
      '<p>Þessvegna heiðarbýli</p><is-card. data-note="Þessvegna hraunhólar"',
      ["Þessvegna", "heiðarbýli"],
      "html-tag",
    ],
    [
      "custom element prefixed with script/style stays normal html-tag",
      '<script-card data-note="Þessvegna gljúfurkambur">Þessvegna</script-card><style_v2 data-note="Þessvegna sandeyri">dalalæða</style_v2>',
      ["Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "malformed </style> closing tag with quoted >",
      '<style>body{}</style data-note="> Þessvegna kaldbaksnes">Þessvegna dalalæða',
      ["Þessvegna", "dalalæða"],
      "html-style",
    ],
    [
      "malformed </script> closing tag with quoted >",
      '<script>const x="Þessvegna";</script data-note="> Þessvegna hlíðarfjall">Þessvegna dalalæða',
      ["Þessvegna", "dalalæða"],
      "html-script",
    ],
    [
      "incomplete closing </style with quoted > masked through EOF",
      '<p>Þessvegna heiðarbýli</p><style>body{}</style data-note="> Þessvegna kaldbaksnes',
      ["Þessvegna", "heiðarbýli"],
      "html-style",
    ],
    [
      "incomplete closing </script with quoted > masked through EOF",
      "<p>Þessvegna heiðarbýli</p><script>const x=1;</script data-note='> Þessvegna hlíðarfjall'",
      ["Þessvegna", "heiðarbýli"],
      "html-script",
    ],
    [
      "inline incomplete custom element with Icelandic attribute name masked through EOF",
      '<p>Þessvegna heiðarbýli</p><is-þing data-þáttur="Þessvegna hraunslétta"',
      ["Þessvegna", "heiðarbýli"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with Unicode flag, quoted title and explicit self-close",
      'Texti<x-1. sérmerkt title="Þessvegna" />Þessvegna dalalæða',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with Unicode flag and quoted title without slash",
      'Texti<x-1. sérmerkt title="Þessvegna">Þessvegna dalalæða',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline incomplete trailing-dot custom element with Unicode flag and quoted title at EOF",
      'Texti<x-1. sérmerkt title="Þessvegna"',
      ["Texti"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with Unicode flag and explicit self-close",
      "Texti<x-1. sérmerkt />Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with Unicode flag and unquoted title",
      "Texti<x-1. sérmerkt title=Þessvegna>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with unquoted title before Unicode flag",
      "Texti<x-1. title=Þessvegna sérmerkt>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline incomplete trailing-dot custom element with unquoted title before Unicode flag at EOF",
      "Texti<x-1. title=Þessvegna sérmerkt",
      ["Texti"],
      "html-tag",
    ],
    [
      "inline div with unquoted title before Unicode flag",
      "Texti<div title=Þessvegna sérmerkt>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline p with unquoted title before Unicode flag",
      "Texti<p title=Þessvegna sérmerkt>Þessvegna dalalæða",
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "math-left custom element with quoted title before single Unicode flag",
      'a<x-1. title="Þessvegna" sérmerkt>Þessvegna dalalæða',
      ["a", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline trailing-dot custom element with flags before and after quoted title",
      'Texti<x-1. sérmerkt title="Þessvegna" auka>Þessvegna dalalæða',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-tag",
    ],
    [
      "inline p with flags before and after quoted title",
      'Texti<p sérmerkt title="Þessvegna" auka>Þessvegna dalalæða',
      ["Texti", "Þessvegna", "dalalæða"],
      "html-block",
    ],
    [
      "inline p with custom flag and non-standard unquoted attribute containing error word",
      "Texti<p custom secret=Þessvegna>Þessvegna dettifossgil",
      ["Texti", "Þessvegna", "dettifossgil"],
      "html-block",
    ],
  ];

  for (const [label, src, expectedWords, expectedSpanKind] of cases) {
    for (const format of ["html", "markdown"]) {
      const doc = tokenize(src, { format });
      assert.equal(doc.maskedText.length, src.length, `${label} (${format}): UTF-16 length preserved`);
      assert.deepEqual(
        doc.tokens.filter((t) => t.kind === "word").map((t) => t.raw),
        expectedWords,
        `${label} (${format}): unexpected visible words`,
      );
      assert.ok(
        doc.maskedSpans.some((s) => s.kind === expectedSpanKind),
        `${label} (${format}): expected masked span kind ${expectedSpanKind}`,
      );
    }
    const vis = visibleText("page.html", src);
    assert.equal(vis.length, src.length, `${label}: visibleText UTF-16 length preserved`);
    assert.deepEqual(
      vis.trim().split(/\s+/).filter(Boolean),
      expectedWords,
      `${label}: visibleText exposed hidden markup`,
    );
  }

  // Mixed Markdown code span + Icelandic custom element.
  const mixedMd = '`Þessvegna gljúfurkambur` <is-þing data-note="Þessvegna hraunslétta">Þessvegna norðurljósabjarmi</is-þing>';
  const mixedDoc = tokenize(mixedMd, { format: "markdown" });
  assert.equal(mixedDoc.maskedText.length, mixedMd.length);
  assert.deepEqual(
    mixedDoc.tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Þessvegna", "norðurljósabjarmi"],
  );
});

test("scanHtmlTokens rejects prose '<' punctuation/nested '<', enforces ASCII whitespace on closing tags, and masks incomplete bracketed framework attributes", () => {
  // 1a. Prose 'a<b,' followed by a real <script> block must NOT consume through <script>.
  const mathBeforeScript =
    'Ef a<b, þá er x jákvætt. <script>const x="Þessvegna hraunhólar";</script>Þessvegna kaldbaksnes';
  for (const format of ["html", "markdown"]) {
    const doc = tokenize(mathBeforeScript, { format });
    assert.equal(doc.maskedText.length, mathBeforeScript.length);
    const words = doc.tokens.filter((t) => t.kind === "word").map((t) => t.raw);
    assert.deepEqual(words, ["Ef", "a", "b", "þá", "er", "x", "jákvætt", "Þessvegna", "kaldbaksnes"]);
    assert.ok(doc.maskedSpans.some((s) => s.kind === "html-script"));
  }
  const visMathScript = visibleText("page.html", mathBeforeScript);
  assert.equal(visMathScript.length, mathBeforeScript.length);
  assert.ok(!visMathScript.includes("hraunhólar"), "script body must stay masked");
  assert.ok(visMathScript.includes("Ef a<b, þá er x jákvætt."), "prose before script must stay visible");
  assert.ok(visMathScript.includes("Þessvegna kaldbaksnes"), "prose after script must stay visible");

  // 1b. Plain prose 'a<b, ... c>d.' must remain completely visible (zero spans).
  const plainComparison = "Þegar a<b, þá er þetta rétt. Þessvegna er c>d.";
  assert.deepEqual(scanHtmlTokens(plainComparison), []);
  assert.equal(visibleText("page.html", plainComparison), plainComparison);
  assert.ok(tokenize(plainComparison, { format: "html" }).tokens.some((t) => t.raw === "Þessvegna"));

  // 1c. Unquoted nested '<' after '<b ' stops candidate so real <script> is scanned; quoted '<' in attrs stays intact.
  const spaceBeforeScript =
    'Ef a<b og <script>const x="Þessvegna hraunhólar";</script>Þessvegna kaldbaksnes';
  assert.deepEqual(
    tokenize(spaceBeforeScript, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Ef", "a", "b", "og", "Þessvegna", "kaldbaksnes"],
  );
  const quotedLt = '<div title="a<b">Þessvegna kaldbaksnes</div>';
  assert.deepEqual(
    tokenize(quotedLt, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Þessvegna", "kaldbaksnes"],
  );
  const dotProse = "Ef a<b. Þessvegna er c>d.";
  assert.deepEqual(scanHtmlTokens(dotProse), []);
  assert.equal(visibleText("page.html", dotProse), dotProse);

  // 1d. Prose arithmetic with subtraction/hyphenated terms before sentence period or words stays visible,
  // including inside explicit HTML tags whose real attributes remain masked.
  for (const mathProse of [
    "Ef a<b-1. Þessvegna er c>d.",
    "Ef a<b-c. Þessvegna er c>d.",
    "Ef 0<b-1. Þessvegna er c>d.",
    "Ef (a)<b-1. Þessvegna er c>d.",
    'Ef a<b-1. Hann sagði "Þessvegna" og c>d.',
    "Ef a<b-1. Þessvegna er x=1 og c>d.",
    "Ef a<b-1. Þessvegna er x=1.",
    "Ef a<b-1. Svo er c>d.",
    "Ef a<b-1. Svo er x=1.",
    "Ef a<b-1. Svo er x=1 og c>d.",
    "Ef a<b-1. Afhverju er ID=1?",
    "Ef a<b-1. Afhverju er id=1 og c>d.",
    "Ef a<b-1. Afhverju er x=1 og c>d.",
    "Ef a<b-1. Afhverju er id=abc og c>d.",
    "Ef a<b-c. Afhverju er title=Þessvegna og c>d.",
    'Ef a<b-1. Þessvegna er id="abc" og c>d.',
    "Ef a<b-1. Þessvegna er ID=1?",
    "Ef a<b-1. Þessvegna er id=1 og c>d.",
    "Ef a<b og id=1 og c>d.",
    "Ef a<b og Afhverju er ID=1?",
    "Ef a<b og Afhverju er ID=abc?",
    "Ef a<b og ID=abc?",
    "Ef a<b og Afhverju er id=1 og c>d.",
    "Ef a<b-vara. Afhverju er id=abc og c>d.",
    'Ef a<b og Afhverju er ID="abc" og c>d.',
    'Ef a<b og Afhverju er ID="abc"',
    "Ef verð<hámark og Afhverju er id=abc?",
    "Ef verð<b og Afhverju er id=abc?",
    "(Ef a<b og id=1) og c>d.",
    "Ef a<b-1. Afhverju er ID=1? Og Þessvegna.",
    "Ef a<b og x=1 og c>d.",
    "Ef a<b og alpha=1 og c>d.",
    "Ef a<b og min=1 og c>d.",
    "Ef a<b-1 og Þessvegna er c>d.",
    "Ef a<b og Þessvegna er c>d.",
    "Ef a<b og c>d.",
  ]) {
    assert.deepEqual(scanHtmlTokens(mathProse), [], `must not mask prose arithmetic: ${mathProse}`);
    assert.equal(visibleText("page.html", mathProse), mathProse, `visibleText must keep prose arithmetic: ${mathProse}`);
    if (mathProse.includes("Þessvegna")) {
      assert.ok(tokenize(mathProse, { format: "html" }).tokens.some((t) => t.raw === "Þessvegna"));
    }
  }
  const mathBeforeBalancedBold = "Ef a<b og c>d. <b>Þessvegna</b>";
  assert.deepEqual(
    tokenize(mathBeforeBalancedBold, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Ef", "a", "b", "og", "c", "d", "Þessvegna"],
    "balanced <b>...</b> later must not cause earlier prose a<b og c>d. to be masked",
  );
  const mathInsideBold = "<b>Ef a<b og c>d. Þessvegna</b>";
  assert.deepEqual(
    tokenize(mathInsideBold, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Ef", "a", "b", "og", "c", "d", "Þessvegna"],
    "outer <b>...</b> wrapping prose a<b og c>d. must keep inner prose visible",
  );
  const mathTrailingDotSub = "Ef a<b-1. c-1>d. Þessvegna";
  assert.deepEqual(scanHtmlTokens(mathTrailingDotSub), [], "subtraction after trailing dot must stay visible");
  const mathBeforeScriptClose = 'Ef a<b og c>d. <script>const s="</b>";</script>Þessvegna';
  assert.deepEqual(
    tokenize(mathBeforeScriptClose, { format: "html" }).tokens.filter((t) => t.kind === "word").map((t) => t.raw),
    ["Ef", "a", "b", "og", "c", "d", "Þessvegna"],
    "</b> inside <script> must not cause earlier prose a<b og c>d. to be masked",
  );
  const htmlWithMath = '<p data-note="Þessvegna hraunhólar">Ef a<b-1. Þessvegna er c>d.</p>';
  const visHtmlWithMath = visibleText("page.html", htmlWithMath);
  assert.equal(visHtmlWithMath.length, htmlWithMath.length);
  assert.ok(!visHtmlWithMath.includes("hraunhólar"), "real HTML attribute must stay masked");
  assert.ok(visHtmlWithMath.includes("Ef a<b-1. Þessvegna er c>d."), "inner arithmetic prose must stay visible");

  // 2. HTML ASCII whitespace only: NBSP (\u00a0) does NOT end </script> or </style> tag names.
  const nbspScript =
    '<script>const x="</script\u00a0>"; const y="Þessvegna fjallaskjól";</script>Þessvegna dalalæða';
  for (const format of ["html", "markdown"]) {
    const doc = tokenize(nbspScript, { format });
    assert.equal(doc.maskedText.length, nbspScript.length);
    assert.deepEqual(
      doc.tokens.filter((t) => t.kind === "word").map((t) => t.raw),
      ["Þessvegna", "dalalæða"],
    );
  }
  assert.equal(visibleText("page.html", nbspScript).trim(), "Þessvegna dalalæða");

  // 3. Incomplete bracketed framework attribute missing '>' is masked, while key=value and prose guards stay intact.
  const incompleteBracket = '<is-þing [title]="Þessvegna bláfjallavatn"';
  for (const format of ["html", "markdown"]) {
    const doc = tokenize(incompleteBracket, { format });
    assert.equal(doc.maskedText.length, incompleteBracket.length);
    assert.deepEqual(doc.tokens.filter((t) => t.kind === "word").map((t) => t.raw), []);
  }
  assert.equal(visibleText("page.html", incompleteBracket).trim(), "");

  const incompleteEvent = '<is-þing (click)="Þessvegna bláfjallavatn"';
  assert.equal(visibleText("page.html", incompleteEvent).trim(), "");

  // Negative guards: missing '=' or prose parentheses/brackets with '=' inside must NOT be masked.
  for (const safeProse of [
    "<is-þing [title]",
    "Ef a<b (x=1) Þessvegna.",
    "Ef a<b [x=1] Þessvegna.",
  ]) {
    assert.equal(visibleText("page.html", safeProse), safeProse, `must not mask: ${safeProse}`);
  }
});

test("scanHtmlTokens runs in linear time on adversarial repeated incomplete tags", () => {
  const n = 8000;
  const patterns = [
    ["repeated <!", "<!".repeat(n), 0],
    ["unclosed <script> with repeated </script ", "<script>" + "</script ".repeat(n), 1],
    ["repeated <a ", "<a ".repeat(n), 0],
    ["repeated </a ", "</a ".repeat(n), 0],
    ["repeated <! before quoted >", "<! ".repeat(n) + '" >', 0],
    ["repeated quoted attr trap", "<b a='" + "<b b=' c=' a='".repeat(2000) + "x' !", 0],
    ["repeated incomplete custom element (trailing incomplete)", '<is-þing [title]="a" '.repeat(2000), 1],
    ["repeated incomplete custom element (invalidated tail)", '<is-þing [title]="a" '.repeat(2000) + "!", 0],
    ["repeated incomplete PCEN custom element", '<is-þing·kort data-a="b" '.repeat(2000) + "!", 0],
    ["repeated prose arithmetic with quotes", 'a<b-1. "' + 'a<b-1. '.repeat(2000) + '" c>d', 0],
    ["repeated prose arithmetic comparisons", "Ef a<b-1. Þessvegna er c>d. ".repeat(1000), 0],
    ["repeated ambiguous inline tags without close", "Texti<span foo bar> ".repeat(2000), 0],
    ["repeated prose before balanced bold tags", "Ef a<b og c>d. <b>x</b> ".repeat(1000), 2000],
    ["repeated incomplete uppercase flags invalidated", "Texti<input DISABLED id=a ".repeat(2000) + "!", 0],
    ["bare x- directive with long letter run before comma", "Texti<div x-" + "a".repeat(12000) + ",>x</div>", 1],
    ["bare v- directive with long letter run before comma", "Texti<div v-" + "a".repeat(12000) + ",>x</div>", 1],
    ["nested promoted inline ambiguous tags", "Texti<span foo bar>".repeat(4000) + "</span>".repeat(4000), 8000],
    ["alternating promoted inline ambiguous tags", "Texti<span foo bar>x</span> ".repeat(4000), 8000],
  ];

  for (const [label, src, expectedSpanCount] of patterns) {
    const t0 = performance.now();
    const spans = scanHtmlTokens(src);
    const dt = performance.now() - t0;
    assert.equal(spans.length, expectedSpanCount, `${label}: unexpected span count`);
    for (let k = 0; k < spans.length; k++) {
      assert.ok(spans[k].start < spans[k].end, `${label}: invalid span bounds at ${k}`);
      if (k > 0) assert.ok(spans[k - 1].end <= spans[k].start, `${label}: spans out of order or overlapping at ${k}`);
    }
    assert.ok(dt < 80, `${label}: expected linear-time scan (< 80 ms), took ${dt.toFixed(1)} ms`);
  }
});
