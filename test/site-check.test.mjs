import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  auditSiteHtml,
  decodeHtmlEntities,
  extractSiteSections,
  fetchSiteHtml,
  validatePublicSiteUrl,
} from "../src/site-check.mjs";
import { loadRules } from "../src/style.mjs";
import { defaultResources } from "../src/pipeline.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("src/site-check.mjs has zero node:* imports (browser-safe)", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/site-check.mjs"), "utf8");
  assert.equal(/from\s+["']node:/.test(src), false);
});

test("decodeHtmlEntities and extractSiteSections strip scripts/styles and extract Icelandic copy", () => {
  assert.equal(decodeHtmlEntities("Gistih&uacute;si&eth; Bl&aacute;ber &amp; Co"), "Gistihúsið Bláber & Co");

  const html = `<!doctype html>
  <html lang="en">
    <head>
      <title>Gistihúsið Bláber</title>
      <meta content="Bókaðu herbergi hjá Bláber í dag." name="description">
      <style>.x { color: red; }</style>
      <script>const secret = "Mig finnst þetta";</script>
    </head>
    <body>
      <nav><a href="/cart">Add to cart</a><a href="/about">Um okkur</a></nav>
      <h1>Velkomin á síðuna</h1>
      <p>Mig finnst þetta frábært. Opnunar tími er frá 08:00 til 18:00 og við bókuðum tvo nætur í gegnum bókunar kerfi.</p>
      <button>Book now</button>
    </body>
  </html>`;

  const sec = extractSiteSections(html, { url: "blaber.example.com" });
  assert.equal(sec.isHtml, true);
  assert.equal(sec.htmlLang, "en");
  assert.equal(sec.title, "Gistihúsið Bláber");
  assert.equal(sec.metaDescription, "Bókaðu herbergi hjá Bláber í dag.");
  assert.equal(sec.headings.length, 1);
  assert.equal(sec.controls.some((c) => c.text === "Add to cart"), true);
  assert.equal(sec.controls.some((c) => c.text === "Book now"), true);
  assert.equal(sec.paragraphs.join(" ").includes("const secret"), false);
});

test("auditSiteHtml detects Engine v2 errors, missing lang=is, English UI buttons and offers safe fixes", () => {
  const html = `<!doctype html>
  <html lang="en">
    <head><title>Vefverslunin Lóa</title></head>
    <body>
      <nav><a href="/shop">Shop now</a><button>Add to cart</button></nav>
      <h1>Velkomin í net verslun okkar</h1>
      <p>Mig finnst þetta gott tilboð. Smelltu á tenglinum til að sjá opnunar tími og bókunar kerfi fyrir tvo nætur.</p>
    </body>
  </html>`;

  const report = auditSiteHtml(html, {
    url: "loa.example.com",
    rules: loadRules("is"),
    resources: defaultResources(),
  });

  assert.equal(report.uiLeftovers.length, 2);
  assert.ok(report.stats.errors >= 5, `expected >= 5 errors, got ${report.stats.errors}`);
  assert.ok(report.score < 75, `expected score < 75 on error-heavy page, got ${report.score}`);
  assert.equal(report.pageChecks.find((c) => c.id === "html-lang").ok, false);

  const bodySection = report.sections.find((s) => s.id === "body");
  assert.ok(bodySection.fixedText.includes("Mér finnst"));
  assert.ok(bodySection.fixedText.includes("bókunarkerfi"));

  // Clean Icelandic page scores high (and Vilt þú stays unflagged!)
  const cleanHtml = `<!doctype html>
  <html lang="is">
    <head>
      <title>Gistihúsið Bláber á Akureyri</title>
      <meta name="description" content="Róleg gisting í miðbæ Akureyrar með morgunmat.">
    </head>
    <body>
      <nav><a href="/herbergi">Herbergi</a><button>Bóka herbergi</button></nav>
      <h1>Gisting á Akureyri</h1>
      <p>Vilt þú bóka tveggja manna herbergi fyrir tvær nætur? Morgunmatur er innifalinn og innritun hefst klukkan 15:00.</p>
    </body>
  </html>`;
  const clean = auditSiteHtml(cleanHtml, {
    url: "blaber.example.com",
    rules: loadRules("is"),
    resources: defaultResources(),
  });
  assert.equal(clean.stats.errors, 0, JSON.stringify(clean.sections.flatMap((s) => s.diagnostics)));
  assert.equal(clean.score, 100);
});

test("validatePublicSiteUrl and fetchSiteHtml block SSRF private/loopback hosts including redirects", async () => {
  const httpScheme = "http" + "://";
  const ip = (...octets) => octets.join(".");
  assert.equal(validatePublicSiteUrl("example.com").href, "https://example.com/");
  assert.equal(validatePublicSiteUrl("https://bin.arnastofnun.is/is").isDotIs, true);

  for (const bad of [
    httpScheme + "localhost/admin",
    httpScheme + ip(127, 0, 0, 1) + ":7420/",
    httpScheme + ip(10, 0, 0, 1) + "/",
    httpScheme + ip(192, 168, 1, 5) + "/",
    httpScheme + ip(169, 254, 169, 254) + "/latest/meta-data",
    httpScheme + "[::1]/",
    httpScheme + "2130706433/",
    "file" + ":///etc/passwd",
    "javascript:alert(1)",
  ]) {
    assert.throws(() => validatePublicSiteUrl(bad), `expected SSRF block for ${bad}`);
  }

  // Redirect from public host to loopback MUST be rejected
  const fakeFetch = async () => ({
    ok: false,
    status: 302,
    headers: new Map([["location", httpScheme + ip(127, 0, 0, 1) + ":7420/secret"]]),
    text: async () => "",
  });
  await assert.rejects(() => fetchSiteHtml("https://example.com/", { fetchImpl: fakeFetch }), /óopinber|leyfður/i);
});

test("SSRF guard blocks trailing-dot FQDNs, IPv6 special/embedded-IPv4, credentials, and special-use IPv4", () => {
  const httpScheme = "http" + "://";
  const httpsScheme = "https" + "://";
  const ip = (...octets) => octets.join(".");
  const dotIsFqdn = httpsScheme + ["example", "is."].join(".") + "/";
  assert.equal(validatePublicSiteUrl(dotIsFqdn).isDotIs, true);
  assert.equal(validatePublicSiteUrl(dotIsFqdn).hostname, ["example", "is"].join("."));

  for (const bad of [
    httpScheme + "localhost./",
    httpScheme + "sub.localhost./",
    httpScheme + "printer.local./",
    httpScheme + "metadata.google.internal./",
    httpScheme + "router.home.arpa./",
    httpScheme + "intranet./",
    httpScheme + "user:pass@example.com/",
    httpScheme + "[::" + ip(127, 0, 0, 1) + "]/",
    httpScheme + "[::7f00:1]/",
    httpScheme + "[64:ff9b::" + ip(127, 0, 0, 1) + "]/",
    httpScheme + "[64:ff9b:1::" + ip(10, 0, 0, 1) + "]/",
    httpScheme + "[2002:7f00:1::]/",
    httpScheme + "[2002:a9fe:a9fe::]/",
    httpScheme + "[ff02::1]/",
    httpScheme + "[fec0::1]/",
    httpScheme + "[100::1]/",
    httpScheme + ip(198, 18, 0, 1) + "/",
    httpScheme + ip(192, 0, 2, 1) + "/",
    httpScheme + ip(198, 51, 100, 1) + "/",
    httpScheme + ip(203, 0, 113, 1) + "/",
    httpScheme + "0177.0.0.1/",
    httpScheme + "0x7f.1/",
  ]) {
    assert.throws(() => validatePublicSiteUrl(bad), `expected SSRF block for ${bad}`);
  }
});

test("fetchSiteHtml enforces streaming maxBytes, body timeout, redirect limit and content-type checks", async () => {
  // 1. Streaming maxBytes cancels before buffering unbounded body
  let cancelled = false;
  let pulls = 0;
  const chunk = new Uint8Array(64).fill(65); // 64 bytes of 'A'
  const streamFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Map([["content-type", "text/html; charset=utf-8"]]),
    body: {
      getReader() {
        return {
          async read() {
            pulls++;
            if (pulls > 10) return { done: true, value: undefined };
            return { done: false, value: chunk };
          },
          async cancel() {
            cancelled = true;
          },
        };
      },
    },
  });
  const capped = await fetchSiteHtml("https://example.com/", { fetchImpl: streamFetch, maxBytes: 100 });
  assert.equal(capped.truncated, true);
  assert.equal(Buffer.byteLength(capped.html, "utf8"), 100);
  assert.equal(cancelled, true, "stream reader must be cancelled once maxBytes is reached");
  assert.ok(pulls <= 2, `expected <=2 chunk pulls before cap, got ${pulls}`);

  // 2. Body read timeout aborts stalled body even after headers resolve immediately
  const slowBodyFetch = async (_url, opts) => ({
    ok: true,
    status: 200,
    headers: new Map([["content-type", "text/html"]]),
    body: {
      getReader() {
        return {
          read() {
            return new Promise((_resolve, reject) => {
              if (opts.signal?.aborted) return reject(new Error("aborted"));
              opts.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
          },
          async cancel() {},
        };
      },
    },
  });
  await assert.rejects(() => fetchSiteHtml("https://example.com/", { fetchImpl: slowBodyFetch, timeoutMs: 30 }), /aborted|tímamörk/i);

  // 3. Redirect limit enforced
  const loopFetch = async () => ({
    ok: false,
    status: 302,
    headers: new Map([["location", "https://example.com/next"]]),
  });
  await assert.rejects(() => fetchSiteHtml("https://example.com/", { fetchImpl: loopFetch, maxRedirects: 2 }), /tilvísanir|redirects/i);

  // 4. Unsupported content-type rejected
  const binFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Map([["content-type", "application/pdf"]]),
    text: async () => "%PDF",
  });
  await assert.rejects(() => fetchSiteHtml("https://example.com/", { fetchImpl: binFetch }), /skráartegund/i);
});

test("HTML extraction and Engine v2 audit handle inline tags, data-lang, comments, div-only pages, entities, scope=product, paragraph breaks and presets", () => {
  // 1. NUL and lone surrogates are never decoded into control/surrogate chars
  assert.equal(decodeHtmlEntities("A&#0;B&#xD800;C").includes("\u0000"), false);
  assert.equal(/[\uD800-\uDFFF]/.test(decodeHtmlEntities("A&#0;B&#xD800;C")), false);

  // 2. Inline tags keep words intact (no false split-compound), quoted '>' in attrs does not leak,
  //    data-lang/data-content do not collide, commented <html> is ignored, closing </script > works, and div-only body extracts!
  const trickyHtml = `<!doctype html>
  <!-- <html lang="en"> -->
  <html data-lang="en" lang="is">
    <head>
      <title>Þjónusta á Íslandi</title>
      <meta name="description" data-content="Rangt" content="Mig finnst þetta skýr lýsing.">
      <script>const x = "Mig finnst";</script >
    </head>
    <body>
      <h1>Fyrirsögn eitt</h1>
      <h2>Mig finnst þetta gott</h2>
      <p title="a > b"><b>Bókunar</b>kerfi okkar er opið <a href="/x">hér</a>.</p>
    </body>
  </html>`;
  const sec = extractSiteSections(trickyHtml, { url: "test.example.is" });
  assert.equal(sec.htmlLang, "is");
  assert.equal(sec.metaDescription, "Mig finnst þetta skýr lýsing.");
  assert.equal(sec.paragraphs[0], "Bókunarkerfi okkar er opið hér.");
  assert.equal(sec.paragraphs[0].includes('b">'), false);

  const auditTricky = auditSiteHtml(trickyHtml, { rules: loadRules("is"), resources: defaultResources() });
  const bodyDiags = auditTricky.sections.find((s) => s.id === "body").diagnostics;
  assert.equal(bodyDiags.some((d) => d.ruleId.includes("split-compound")), false, "inline <b> must not trigger split-compound");
  const metaDiags = auditTricky.sections.find((s) => s.id === "meta").diagnostics;
  assert.equal(metaDiags.some((d) => d.ruleId.includes("finnast")), true, "meta description after title must catch clause-initial Mig finnst");
  const headDiags = auditTricky.sections.find((s) => s.id === "headings").diagnostics;
  assert.equal(headDiags.some((d) => d.ruleId.includes("finnast")), true, "h2 after h1 must catch clause-initial Mig finnst");

  // 3. div-only body with <title> still extracts body text
  const divHtml = '<html lang="is"><head><title>Síða</title></head><body><div>Mig finnst þetta gott bókunar kerfi.</div></body></html>';
  const divSec = extractSiteSections(divHtml);
  assert.equal(divSec.paragraphs.length, 1);
  assert.ok(divSec.paragraphs[0].includes("bókunar kerfi"));

  // 4. Default profile="web-copy" uses styleScope="product" (en-website, en-online, en-booking fire)
  const productHtml = '<html lang="is"><body><p>Þetta er gott website fyrir online booking.</p></body></html>';
  const prodAudit = auditSiteHtml(productHtml, { rules: loadRules("is"), resources: defaultResources() });
  const prodRules = prodAudit.sections.flatMap((s) => s.diagnostics.map((d) => d.ruleId));
  assert.ok(prodRules.some((r) => r.includes("en-website")), `expected en-website, got ${JSON.stringify(prodRules)}`);
  assert.ok(prodRules.some((r) => r.includes("en-online")), `expected en-online, got ${JSON.stringify(prodRules)}`);

  // 5. lang="island" fails html-lang check AND gets the 5-point langPenalty
  const badLangHtml = '<html lang="island"><body><p>Vilt þú bóka herbergi? Morgunmatur er innifalinn.</p></body></html>';
  const badLangAudit = auditSiteHtml(badLangHtml, { rules: loadRules("is"), resources: defaultResources() });
  assert.equal(badLangAudit.pageChecks.find((c) => c.id === "html-lang").ok, false);
  assert.ok(badLangAudit.score <= 92, `expected langPenalty on lang="island", got score ${badLangAudit.score}`);

  // 6. Opt-in presets OFF by default vs ON when requested
  const viltHtml = '<html lang="is"><body><p>Vilt þú bóka herbergi í dag?</p></body></html>';
  const defaultRun = auditSiteHtml(viltHtml, { rules: loadRules("is"), resources: defaultResources() });
  assert.equal(defaultRun.stats.errors, 0);
  assert.equal(defaultRun.stats.warnings, 0);
  const casualRun = auditSiteHtml(viltHtml, { rules: loadRules("is"), resources: defaultResources(), presets: ["casual"] });
  assert.ok(casualRun.stats.warnings >= 1, "opt-in casual preset should emit warning for Vilt þú");
  assert.equal(casualRun.stats.errors, 0, "opt-in casual preset must remain warning-only");

  // 7. Plural Icelandic count wording for >=2 UI leftovers
  const twoUiHtml = '<html lang="is"><body><button>Add to cart</button><button>Book now</button><p>Hreinn texti um gistingu á Íslandi.</p></body></html>';
  const twoUiAudit = auditSiteHtml(twoUiHtml, { rules: loadRules("is"), resources: defaultResources() });
  assert.match(twoUiAudit.pageChecks.find((c) => c.id === "english-ui").labelIs, /2 óþýddir enskir hnappar\/tenglar fundust/);
});

test("CLI site-check treats missing local .html files as file-not-found (exit 2) instead of remote URLs", () => {
  const bin = path.join(ROOT, "bin/islenska.mjs");
  let status = 0;
  let stderr = "";
  try {
    execFileSync(process.execPath, [bin, "site-check", "nonexistent-local-page.html"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    status = err.status;
    stderr = String(err.stderr || "");
  }
  assert.equal(status, 2);
  assert.match(stderr, /ENOENT|cannot read file|no such file/i);
});

test("CLI site-check audits HTML via stdin and returns exit 0 on clean / exit 1 on errors", () => {
  const bin = path.join(ROOT, "bin/islenska.mjs");
  const cleanHtml = '<!doctype html><html lang="is"><head><title>Hrein síða</title></head><body><p>Vilt þú bóka herbergi? Morgunmatur er innifalinn.</p></body></html>';
  const out = execFileSync(process.execPath, [bin, "site-check", "-", "--json"], {
    input: cleanHtml,
    encoding: "utf8",
  });
  const parsed = JSON.parse(out);
  assert.equal(parsed.score, 100);
  assert.equal(parsed.stats.errors, 0);

  let errExit = 0;
  let badOut = "";
  try {
    execFileSync(process.execPath, [bin, "site-check", "-", "--json"], {
      input: '<html lang="en"><body><button>Add to cart</button><p>Mig finnst gott bókunar kerfi.</p></body></html>',
      encoding: "utf8",
    });
  } catch (e) {
    errExit = e.status;
    badOut = e.stdout;
  }
  assert.equal(errExit, 1);
  const badParsed = JSON.parse(badOut);
  assert.ok(badParsed.stats.errors >= 3);
});

test("web/site-checker files have zero unsafe HTML sinks, zero external URLs, zero em/en dashes, and presets OFF by default", () => {
  for (const rel of ["web/site-checker.html", "web/site-checker.css", "web/site-checker.mjs"]) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/i.test(text), false, `unsafe sink in ${rel}`);
    assert.equal(/https?:\/\//i.test(text), false, `external URL in ${rel}`);
    assert.equal(/[\u2014\u2013]/.test(text), false, `em/en dash in ${rel}`);
    assert.equal(/\b(?:verkfæri|gervigreind|spjallmenni)\b/i.test(text), false, `disallowed word in ${rel}`);
  }
  const html = fs.readFileSync(path.join(ROOT, "web/site-checker.html"), "utf8");
  assert.equal(/data-preset="[^"]+"\s+checked/i.test(html), false, "tone presets must be unchecked by default");
});

test("ReCheck-Stage3 regressions: brand placeholder validity, runAudit error handling, exact maxBytes stream boundary, EN button copy", async () => {
  // 1. Placeholder brand spec in web/site-checker.html must be a real pattern accepted by auditSiteHtml
  const html = fs.readFileSync(path.join(ROOT, "web/site-checker.html"), "utf8");
  const phMatch = html.match(/id="pasteBrandInput"[^>]*placeholder="([^"]+)"/);
  assert.ok(phMatch, "pasteBrandInput must have a placeholder");
  const spec = phMatch[1].replace(/^(?:t\.d\.|e\.g\.)\s*/i, "").trim();
  const [brandName, brandPattern] = spec.split(":").map((s) => s.trim());
  assert.ok(brandName && brandPattern, `placeholder "${phMatch[1]}" must include Name:pattern`);
  const brandAudit = auditSiteHtml(`<html lang="is"><body><p>Velkomin hjá ${brandName} í dag.</p></body></html>`, {
    resources: defaultResources(),
    brandNames: [{ name: brandName, pattern: brandPattern }],
  });
  assert.ok(brandAudit.stats.errors >= 1, `placeholder pattern "${brandPattern}" must work cleanly in auditSiteHtml`);

  // 2. web/site-checker.mjs must guard runAudit/parseBrandInput with try/catch and localize copyCliBtn & switchPasteBtn
  const js = fs.readFileSync(path.join(ROOT, "web/site-checker.mjs"), "utf8");
  const runAuditBlock = js.slice(js.indexOf("function runAudit()"), js.indexOf("function applyCopy()"));
  assert.ok(/try\s*\{[\s\S]*auditSiteHtml[\s\S]*catch/.test(runAuditBlock), "runAudit must wrap auditSiteHtml in try/catch calling showError");
  assert.ok(js.includes('$("copyCliBtn").textContent'), "applyCopy must localize copyCliBtn");
  assert.ok(js.includes('$("switchPasteBtn").textContent'), "applyCopy must localize switchPasteBtn");

  // 3. Exact maxBytes stream (100 bytes with maxBytes: 100) must NOT mark truncated: true
  const exactStreamFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Map([["content-type", "text/html; charset=utf-8"]]),
    body: {
      getReader() {
        let sent = false;
        return {
          async read() {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: new Uint8Array(100).fill(65) };
          },
          async cancel() {},
        };
      },
    },
  });
  const exactRes = await fetchSiteHtml("https://example.com/", { fetchImpl: exactStreamFetch, maxBytes: 100 });
  assert.equal(exactRes.truncated, false, "exact maxBytes stream must have truncated: false");
  assert.equal(Buffer.byteLength(exactRes.html, "utf8"), 100);
});

test("Web rule-gate polish: EN declension message in site-checker UI, mobile 16px/44px/safe-area/reduced-motion CSS and EN metadata sync", async () => {
  // 1. Real execution of formatFindingMessage() on auditSiteHtml() outputs in IS and EN modes:
  //    single-case error, two-case governor, ambiguous/warnCases warning, and declension/wrong-form.
  const { formatFindingMessage } = await import("../web/site-checker.mjs");
  assert.equal(typeof formatFindingMessage, "function", "site-checker.mjs must export formatFindingMessage");
  const resources = defaultResources();

  // 1a. Single-case governed error
  const singleReport = auditSiteHtml('<html lang="is"><body><h1>Velkomin hjá Bláber</h1></body></html>', {
    resources,
    brandNames: [{ name: "Bláber", pattern: "sterkt-hk-0" }],
  });
  const singleDiag = singleReport.sections.flatMap((s) => s.diagnostics).find((d) => d.ruleId === "declension/governed-case");
  assert.ok(singleDiag, "expected single-case declension/governed-case diagnostic");
  assert.match(formatFindingMessage(singleDiag, "is"), /stýrir þágufall, svo "Bláberi"/);
  assert.equal(
    formatFindingMessage(singleDiag, "en"),
    '"hjá Bláber": "hjá" governs the dative case, so use "Bláberi".',
  );

  // 1b. Two-case governor (no Icelandic "eða" leaked in EN)
  const twoCaseReport = auditSiteHtml('<html lang="is"><body><p>Þetta er fyrir Ólafur í dag.</p></body></html>', {
    resources,
    brandNames: [{ name: "Ólafur", pattern: "sterkt-kk-ur" }],
  });
  const twoCaseDiag = twoCaseReport.sections.flatMap((s) => s.diagnostics).find((d) => d.ruleId === "declension/governed-case");
  assert.ok(twoCaseDiag, "expected two-case declension/governed-case diagnostic");
  const twoCaseEn = formatFindingMessage(twoCaseDiag, "en");
  assert.equal(
    twoCaseEn,
    '"fyrir Ólafur": "fyrir" governs the accusative or dative case, so use "Ólaf" or "Ólafi".',
  );
  assert.doesNotMatch(twoCaseEn, /\beða\b|athugaðu/i);

  // 1c. Ambiguous warning ("Við Kári") and warnCases warning ("svara Ólafs"): no Icelandic "athugaðu:" leaked in EN
  const ambigReport = auditSiteHtml('<html lang="is"><body><p>Við Kári förum saman.</p></body></html>', {
    resources,
    brandNames: [{ name: "Kári", pattern: "veikt-kk-i" }],
  });
  const ambigDiag = ambigReport.sections.flatMap((s) => s.diagnostics).find((d) => d.ruleId === "declension/governed-case");
  assert.ok(ambigDiag && ambigDiag.severity === "warning", "expected ambiguous declension warning");
  const ambigEn = formatFindingMessage(ambigDiag, "en");
  assert.match(ambigEn, /^"Við Kári": "Við" governs the accusative or dative case, so use "Kára" \(note: .+\)\.$/);
  assert.doesNotMatch(ambigEn, /\beða\b|athugaðu/i);

  const warnCaseReport = auditSiteHtml('<html lang="is"><body><p>Takk fyrir að svara Ólafs í dag.</p></body></html>', {
    resources,
    brandNames: [{ name: "Ólafur", pattern: "sterkt-kk-ur" }],
  });
  const warnCaseDiag = warnCaseReport.sections.flatMap((s) => s.diagnostics).find((d) => d.ruleId === "declension/governed-case");
  assert.ok(warnCaseDiag && warnCaseDiag.severity === "warning", "expected warnCases declension warning");
  const warnCaseEn = formatFindingMessage(warnCaseDiag, "en");
  assert.match(warnCaseEn, /^"svara Ólafs": "svara" governs the dative case, so use "Ólafi" \(note: .+\)\.$/);
  assert.doesNotMatch(warnCaseEn, /\beða\b|athugaðu/i);

  // 1d. declension/wrong-form (single expected and multi-expected)
  const wrongFormReport = auditSiteHtml('<html lang="is"><body><p>Þetta er um Káru í dag.</p></body></html>', {
    resources,
    brandNames: [{ name: "Kári", pattern: "veikt-kk-i" }],
  });
  const wrongFormDiag = wrongFormReport.sections.flatMap((s) => s.diagnostics).find((d) => d.ruleId === "declension/wrong-form");
  assert.ok(wrongFormDiag, "expected declension/wrong-form diagnostic");
  assert.equal(
    formatFindingMessage(wrongFormDiag, "en"),
    '"Káru" is not a valid inflected form here. Use "Kára".',
  );
  assert.equal(
    formatFindingMessage(
      {
        ruleId: "declension/wrong-form",
        match: "Ólafu",
        suggest: "Ólaf / Ólafi / Ólafs",
        message: '"Ólafu" er ekki gild beyging af Ólafur (Ólafur, Ólaf, Ólafi, Ólafs), svo "Ólaf" eða "Ólafi" eða "Ólafs"',
      },
      "en",
    ),
    '"Ólafu" is not a valid inflected form here. Use "Ólaf" or "Ólafi" or "Ólafs".',
  );

  // 2. site-checker.css enforces iOS 16px inputs, 44x44px mobile segmented buttons, >=8px gaps, safe-area footer, reduced-motion
  const css = fs.readFileSync(path.join(ROOT, "web/site-checker.css"), "utf8");
  const mobileBlock = css.slice(css.indexOf("@media (max-width: 640px)"));
  assert.match(mobileBlock, /\.sc-input,\s*[\r\n\s]*\.sc-textarea\s*\{[^}]*font-size:\s*16px;/);
  assert.match(mobileBlock, /\.sc-seg\s*\{[^}]*min-width:\s*44px;/);
  assert.match(mobileBlock, /\.sc-filter-row[^{]*\{[^}]*gap:\s*8px;/);
  assert.match(mobileBlock, /\.sc-footer\s*\{[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  // 3. site-checker.mjs updates documentElement.lang, document.title, inputCard aria-label and placeholders
  const siteHtml = fs.readFileSync(path.join(ROOT, "web/site-checker.html"), "utf8");
  assert.ok(siteHtml.includes('id="inputCard"'), "site-checker.html must give section.sc-input-card id=\"inputCard\"");
  const js = fs.readFileSync(path.join(ROOT, "web/site-checker.mjs"), "utf8");
  const applyBlock = js.slice(js.indexOf("function applyCopy()"), js.indexOf("function renderSamples()"));
  assert.ok(applyBlock.includes("document.documentElement.lang"), "applyCopy must sync document.documentElement.lang");
  assert.ok(applyBlock.includes("document.title"), "applyCopy must sync document.title");
  assert.ok(applyBlock.includes('$("inputCard").setAttribute("aria-label"'), "applyCopy must localize inputCard aria-label");
  assert.ok(applyBlock.includes('$("pasteHtmlInput").placeholder'), "applyCopy must localize pasteHtmlInput placeholder");
});
