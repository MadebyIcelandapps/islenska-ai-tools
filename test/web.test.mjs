import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRules } from "../src/style.mjs";
import { defaultGovernors, defaultModifiers } from "../src/declension.mjs";
import { CORE_MODULES, assertBrowserSafe, runBuild } from "../scripts/build-web.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_SCRIPT = path.join(ROOT, "scripts", "build-web.mjs");
const WEB_DIR = path.join(ROOT, "web");
const WEB_LIB_DIR = path.join(WEB_DIR, "lib");
const BUNDLE_PATH = path.join(WEB_DIR, "rules-bundle.json");

const NODE_IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["']node:/;
const EXTERNAL_URL_RE = new RegExp("https?:" + "//", "i");
const EM_DASH = "\u2014";
const EN_DASH_PUNCT_RE = /(?<=\s)\u2013(?=\s)/;

test("scripts/build-web.mjs --check exits 0 with zero drift", () => {
  const res = spawnSync(process.execPath, [BUILD_SCRIPT, "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `build-web --check failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /OK web\/lib \(5 modules\) and web\/rules-bundle\.json/);
});

test("scripts/build-web.mjs detects drift and refuses node:* imports", () => {
  assert.throws(() => assertBrowserSafe('import fs from "node:fs";\n', "src/bad.mjs"), /node:\*/);
  assert.throws(() => assertBrowserSafe('const x = await import("node:path");\n', "src/bad.mjs"), /node:\*/);
  assert.doesNotThrow(() => assertBrowserSafe("// zero node:* imports\nexport const x = 1;\n", "src/ok.mjs"));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-web-drift-"));
  try {
    fs.cpSync(path.join(ROOT, "package.json"), path.join(tmp, "package.json"));
    fs.cpSync(path.join(ROOT, "src"), path.join(tmp, "src"), { recursive: true });
    fs.cpSync(path.join(ROOT, "rules"), path.join(tmp, "rules"), { recursive: true });

    // Before building, --check reports every artifact as drifted.
    const before = runBuild({ check: true, rootDir: tmp });
    assert.equal(before.ok, false);
    assert.equal(before.drifted.length, CORE_MODULES.length + 1);

    // Building makes --check pass.
    const built = runBuild({ check: false, rootDir: tmp });
    assert.equal(built.ok, true);
    assert.equal(runBuild({ check: true, rootDir: tmp }).ok, true);

    // Modifying a copied module or bundle triggers drift detection (both API and CLI exit 1).
    fs.appendFileSync(path.join(tmp, "web", "lib", "text.mjs"), "\n// drift\n", "utf8");
    const drifted = runBuild({ check: true, rootDir: tmp });
    assert.equal(drifted.ok, false);
    assert.deepEqual(drifted.drifted, ["web/lib/text.mjs"]);

    fs.cpSync(BUILD_SCRIPT, path.join(tmp, "scripts", "build-web.mjs"));
    const cliDrift = spawnSync(process.execPath, [path.join(tmp, "scripts", "build-web.mjs"), "--check"], {
      cwd: tmp,
      encoding: "utf8",
    });
    assert.equal(cliDrift.status, 1);
    assert.match(cliDrift.stderr, /web\/lib\/text\.mjs/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("web/rules-bundle.json matches exact active counts in rules/ and package.json", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, "utf8"));
  const isRules = loadRules("is");
  const enRules = loadRules("en");
  const governors = defaultGovernors();
  const modifiers = defaultModifiers();

  assert.equal(bundle.version, pkg.version);
  assert.deepEqual(bundle.counts, {
    is: isRules.length,
    en: enRules.length,
    governors: governors.length,
    modifiers: modifiers.length,
  });
  assert.equal(bundle.is.length, isRules.length);
  assert.equal(bundle.en.length, enRules.length);
  assert.equal(bundle.governors.length, governors.length);
  assert.equal(bundle.modifiers.length, modifiers.length);

  assert.deepEqual(
    bundle.is.map((r) => r.id),
    isRules.map((r) => r.id),
  );
  assert.deepEqual(
    bundle.en.map((r) => r.id),
    enRules.map((r) => r.id),
  );
});

test("zero node:* imports in web/lib/*.mjs and web/app.mjs", () => {
  for (const mod of CORE_MODULES) {
    const filePath = path.join(WEB_LIB_DIR, mod);
    assert.ok(fs.existsSync(filePath), `missing web/lib/${mod}`);
    const src = fs.readFileSync(filePath, "utf8");
    assert.equal(NODE_IMPORT_RE.test(src), false, `web/lib/${mod} must not import node:*`);
  }
  const appSrc = fs.readFileSync(path.join(WEB_DIR, "app.mjs"), "utf8");
  assert.equal(NODE_IMPORT_RE.test(appSrc), false, "web/app.mjs must not import node:*");
});

test("zero external http/https URLs and zero unsafe HTML sinks in web/ files", () => {
  for (const rel of ["index.html", "styles.css", "app.mjs"]) {
    const src = fs.readFileSync(path.join(WEB_DIR, rel), "utf8");
    assert.equal(EXTERNAL_URL_RE.test(src), false, `web/${rel} must not contain external http/https URLs`);
  }
  const appSrc = fs.readFileSync(path.join(WEB_DIR, "app.mjs"), "utf8");
  assert.doesNotMatch(appSrc, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
});

test("zero literal em dashes or en-dash sentence punctuation in web/ files and scripts/build-web.mjs", () => {
  const files = [
    path.join(WEB_DIR, "index.html"),
    path.join(WEB_DIR, "styles.css"),
    path.join(WEB_DIR, "app.mjs"),
    path.join(WEB_DIR, "rules-bundle.json"),
    BUILD_SCRIPT,
  ];
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.equal(src.includes(EM_DASH), false, `${rel} must not contain literal U+2014 em dashes`);
    assert.equal(EN_DASH_PUNCT_RE.test(src), false, `${rel} must not contain en-dash sentence punctuation`);
  }
});

test("bundled browser modules run end-to-end against web/rules-bundle.json in Node", async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, "utf8"));
  const styleCore = await import("../web/lib/style-core.mjs");
  const declCore = await import("../web/lib/declension-core.mjs");
  const langMod = await import("../web/lib/language.mjs");
  const numMod = await import("../web/lib/numbers.mjs");

  // Style checking, deduplication, product scope and auto-rewrite
  const bothRules = [...bundle.is, ...bundle.en];
  const sampleGuesthouse =
    "Góðan daginn! Hjá Gistihúsinu Sýnidæmi kostar herbergið 29.900 kr. án vsk. " +
    EM_DASH +
    " innritun er kl. 15.00.\n" +
    "Takk fyrir að prófa Vaki. Sendu okkur rafpóst ef þú vilt bóka og hafðu góðan dag!";
  const styleHits = styleCore.checkStyle(sampleGuesthouse, { rules: bothRules, scope: "all", lang: "auto" });
  const ruleIds = styleHits.map((h) => h.rule);
  assert.ok(ruleIds.includes("vsk"), `expected vsk in ${JSON.stringify(ruleIds)}`);
  assert.equal(ruleIds.filter((id) => id === "long-dash").length, 1, "long-dash should deduplicate to 1 hit");
  assert.ok(ruleIds.includes("rafpostur"));
  assert.ok(ruleIds.includes("have-a-day"));

  const rewritten = styleCore.rewriteStyle("Skrunaðu niður. Sendu okkur rafpóst.", {
    rules: bothRules,
    scope: "all",
    lang: "auto",
  });
  assert.equal(rewritten, "Sjáðu neðar. Sendu okkur tölvupóst.");

  // Product-scope jargon rules
  const shopHits = styleCore.checkStyle("Skrunaðu niður til að skoða nýtt pricing og einfalt onboarding.", {
    rules: bothRules,
    scope: "product",
    lang: "auto",
  });
  assert.ok(shopHits.some((h) => h.rule === "en-pricing"));
  assert.ok(shopHits.some((h) => h.rule === "en-onboarding"));

  // web/index.html itself passes Icelandic style checks
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  assert.deepEqual(
    styleCore.checkStyle(indexHtml, { rules: bundle.is, scope: "product", fileName: "index.html", lang: "auto" }),
    [],
  );

  // Declension engine with all 9 patterns, intervening modifiers, wrong forms and auto-fix
  assert.equal(Object.keys(declCore.PATTERNS).length, 9);
  const declNames = [
    { name: "Vaki", pattern: "veikt-kk-i" },
    { name: "Saga", pattern: "veikt-kvk-a" },
    { name: "Hraun", pattern: "sterkt-hk-0" },
    { name: "Ólafur", pattern: "sterkt-kk-ur" },
  ];
  const declInput =
    "Kveðja frá nýja Vaki og takk fyrir að prófa Vöku. Ferðin með Saga fer til Hrauni. Hafðu samband við íslenska Ólafur. Við Vaki svörum saman.";
  const declHits = declCore.checkDeclension(declInput, {
    names: declNames,
    governors: bundle.governors,
    modifiers: bundle.modifiers,
  });
  assert.ok(declHits.some((h) => h.found === "Vaki" && h.modifier === "nýja" && h.expected[0] === "Vaka"));
  assert.ok(declHits.some((h) => h.found === "Vöku" && h.expected[0] === "Vaka"));
  assert.ok(declHits.some((h) => h.found === "Saga" && h.expected[0] === "Sögu"));
  assert.ok(declHits.some((h) => h.found === "Hrauni" && h.expected[0] === "Hrauns"));
  assert.ok(declHits.some((h) => h.found === "Ólafur" && h.modifier === "íslenska" && h.expected[0] === "Ólaf"));
  assert.ok(declHits.some((h) => h.governor === "Við" && h.found === "Vaki" && h.level === "warning"));

  const fixedDecl = declCore.fixDeclension(declInput, {
    names: declNames,
    governors: bundle.governors,
    modifiers: bundle.modifiers,
  });
  assert.equal(
    fixedDecl,
    "Kveðja frá nýja Vaka og takk fyrir að prófa Vaka. Ferðin með Sögu fer til Hrauns. Hafðu samband við íslenska Ólaf. Við Vaki svörum saman.",
  );

  // Language detection and foreign sentence detection
  assert.equal(langMod.detectLanguage("Góðan daginn, herbergið kostar 24.900 kr.").lang, "is");
  assert.equal(langMod.detectLanguage("Please call reception directly if you need urgent medical help.").lang, "en");
  const mixed = langMod.foreignSentences(
    "Tímabókun er opin alla virka daga. Please call reception directly if you need urgent medical help.",
    "is",
  );
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].lang, "en");

  // Number, dot clock, range and written/dotted date tracing
  const facts =
    "Jöklaferðin Saga er daglega kl. 08:30 til 14:00, næsta brottför 3. desember 2026. Verð er 18.900 kr.";
  assert.deepEqual(
    numMod.untracedNumbers("Ferðin er kl. 08.30-14.00 þann 03.12.2026 og kostar 18.900 kr.", [facts]),
    [],
  );
  const badNums = numMod.untracedNumbers(
    "Ferðin er kl. 08.30-14.00 þann 03.12.2026 og kostar 18.900 kr., en búnaður kostar 2.500 kr.",
    [facts],
  );
  assert.deepEqual(
    badNums.map((n) => n.raw),
    ["2.500"],
  );

  // Clean preset passes all checks with 0 hits
  const cleanText =
    "Góðan daginn. Tveggja manna herbergi hjá Gistihúsinu Sýnidæmi kostar 24.900 kr. á nótt.\n" +
    "Innritun er kl. 15.00 og útritun kl. 11.00.\n" +
    "Takk fyrir að prófa Vaka og senda okkur línu frá Hrauni. Hafðu samband ef eitthvað er.";
  const cleanFacts =
    "Gistihúsið Sýnidæmi\nTveggja manna herbergi kostar 24.900 kr. á nótt.\nInnritun er kl. 15:00 og útritun kl. 11:00.";
  assert.deepEqual(styleCore.checkStyle(cleanText, { rules: bothRules, scope: "product", lang: "auto" }), []);
  assert.deepEqual(
    declCore.checkDeclension(cleanText, {
      names: [
        { name: "Vaki", pattern: "veikt-kk-i" },
        { name: "Hraun", pattern: "sterkt-hk-0" },
      ],
      governors: bundle.governors,
      modifiers: bundle.modifiers,
    }),
    [],
  );
  assert.deepEqual(langMod.foreignSentences(cleanText, "is"), []);
  assert.deepEqual(numMod.untracedNumbers(cleanText, [cleanFacts]), []);
});

test("web/index.html and web/app.mjs keep IDs, i18n landmarks and nested warning notes consistent", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const app = fs.readFileSync(path.join(WEB_DIR, "app.mjs"), "utf8");
  const css = fs.readFileSync(path.join(WEB_DIR, "styles.css"), "utf8");

  // Every document.getElementById(...) in web/app.mjs exists in web/index.html.
  const ids = [...app.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 60);
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `web/index.html is missing id="${id}"`);
  }

  // Footer and landmark ARIA labels are wired into applyUiLanguage.
  assert.match(app, /dom\.footerText\.textContent\s*=/);
  assert.match(app, /dom\.patternSelect\.setAttribute\("aria-label"/);
  assert.match(app, /\/\\\(athugaðu:\\s\*\(\.\+\)\\\)\$\//);

  // Mobile media query keeps interactive controls at 44px minimum touch target.
  const mobileBlock = css.slice(css.indexOf("@media (max-width: 640px)"));
  assert.doesNotMatch(mobileBlock, /min-height:\s*(?:3[0-9]|2[0-9])px/);
});

test("web/index.html declares an inline SVG favicon and web/app.mjs presets avoid literal skruna strings", async () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const app = fs.readFileSync(path.join(WEB_DIR, "app.mjs"), "utf8");

  assert.match(
    html,
    /<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+">/,
    "web/index.html must include an inline SVG data-URI favicon to prevent failed /favicon.ico requests",
  );
  assert.doesNotMatch(
    app,
    /skruna/i,
    "web/app.mjs must avoid literal skruna strings in preset copy",
  );

  // Verify the updated shop preset still catches product-scope style and declension issues.
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, "utf8"));
  const styleCore = await import("../web/lib/style-core.mjs");
  const shopText =
    "Velkomin í Netverslunina Sýnidæmi! Uppgötvaðu nýtt pricing og einfalt onboarding fyrir Hraun.\n" +
    "Allar sendingar frá Hraun eru afgreiddar daglega og þú færð staðfestingu á tölvupóstfangið þitt.";
  const shopHits = styleCore.checkStyle(shopText, {
    rules: [...bundle.is, ...bundle.en],
    scope: "product",
    lang: "auto",
  });
  const shopRules = shopHits.map((h) => h.rule);
  assert.ok(shopRules.includes("uppgotvadu"), `expected uppgotvadu in ${JSON.stringify(shopRules)}`);
  assert.ok(shopRules.includes("en-pricing"), `expected en-pricing in ${JSON.stringify(shopRules)}`);
  assert.ok(shopRules.includes("en-onboarding"), `expected en-onboarding in ${JSON.stringify(shopRules)}`);
  assert.ok(shopRules.includes("tolvupostfang"), `expected tolvupostfang in ${JSON.stringify(shopRules)}`);
});

test("web UI avoids decorative dots, keeps WCAG AA error contrast, 12px+ text and 44px mobile touch targets", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(WEB_DIR, "styles.css"), "utf8");

  // No decorative dot elements or leftover dot classes.
  assert.doesNotMatch(html, /\b(?:legend-dot|live-dot)\b/);
  assert.doesNotMatch(css, /\.(?:legend-dot|live-dot|dot-error|dot-warning)\b/);
  assert.match(html, /class="legend-swatch swatch-error" id="legendError"/);
  assert.match(html, /class="legend-swatch swatch-warning" id="legendWarning"/);

  // Error color keeps >= 4.5:1 contrast on --err-bg (#fef2f2).
  assert.match(css, /--err:\s*#b91c1c;/);

  // No font-size smaller than 12px anywhere in styles.css.
  const smallFonts = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)]
    .map((m) => Number(m[1]))
    .filter((px) => px < 12);
  assert.deepEqual(smallFonts, [], `found font sizes below 12px: ${JSON.stringify(smallFonts)}`);

  // Mobile media query enforces 44px width on segmented buttons and >=8px filter gap.
  const mobileBlock = css.slice(css.indexOf("@media (max-width: 640px)"));
  assert.match(mobileBlock, /\.seg-btn\s*\{[^}]*min-width:\s*44px;/);
  assert.match(mobileBlock, /\.filter-bar\s*\{[^}]*gap:\s*8px;/);
});

test("web/styles.css button and active filter count badges meet WCAG AA contrast (>= 4.5:1)", () => {
  const css = fs.readFileSync(path.join(WEB_DIR, "styles.css"), "utf8");
  const rootMatch = css.match(/:root\s*\{([^}]+)\}/);
  assert.ok(rootMatch, "missing :root block in web/styles.css");
  const vars = new Map();
  for (const [, name, val] of rootMatch[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars.set(name, val.trim());
  }

  const resolveColor = (raw, parentRgb) => {
    let val = raw.trim();
    const varMatch = val.match(/^var\((--[a-z0-9-]+)\)$/i);
    if (varMatch) val = vars.get(varMatch[1]) || val;
    const hex = val.match(/^#([0-9a-f]{6})$/i);
    if (hex) {
      return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16));
    }
    const rgba = val.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i);
    if (rgba) {
      const a = Number(rgba[4]);
      return [0, 1, 2].map((i) => Math.round(Number(rgba[i + 1]) * a + parentRgb[i] * (1 - a)));
    }
    throw new Error(`Unsupported color value in test: ${raw}`);
  };

  const luminance = ([r, g, b]) =>
    [r, g, b]
      .map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      })
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

  const contrastRatio = (fg, bg) => {
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const accentRgb = resolveColor("var(--accent)");
  for (const selector of [".btn-badge", ".filter-pill.is-active .filter-count"]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const blockMatch = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
    assert.ok(blockMatch, `missing CSS rule for ${selector}`);
    const bgMatch = blockMatch[1].match(/background\s*:\s*([^;]+);/);
    const fgMatch = blockMatch[1].match(/(?:^|[\s;])color\s*:\s*([^;]+);/);
    assert.ok(bgMatch && fgMatch, `${selector} must declare explicit background and color`);
    const bgRgb = resolveColor(bgMatch[1], accentRgb);
    const fgRgb = resolveColor(fgMatch[1], bgRgb);
    const ratio = contrastRatio(fgRgb, bgRgb);
    assert.ok(
      ratio >= 4.5,
      `${selector} contrast ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1 (fg=${fgMatch[1].trim()}, bg=${bgMatch[1].trim()})`,
    );
  }
});
