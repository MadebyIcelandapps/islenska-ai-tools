import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, loadPreset, loadRules } from "../src/style.mjs";
import { defaultGovernors, defaultModifiers } from "../src/declension.mjs";
import { BRIDGE_MODULES, CORE_MODULES, assertBrowserSafe, minifyJs, runBuild, verifyModuleSyntax } from "../scripts/build-web.mjs";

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
  assert.ifError(res.error);
  assert.equal(res.status, 0, `build-web --check failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, new RegExp(`OK web/lib \\(${CORE_MODULES.length} core \\+ ${BRIDGE_MODULES.length} bridge modules\\) and web/rules-bundle\\.json`));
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
    assert.equal(before.drifted.length, CORE_MODULES.length + BRIDGE_MODULES.length + 1);

    // Building makes --check pass.
    const built = runBuild({ check: false, rootDir: tmp });
    assert.equal(built.ok, true);
    assert.equal(runBuild({ check: true, rootDir: tmp }).ok, true);

    // Stray rules/en/*.json files must NOT leak into bundle.en (loadRules("en") === []).
    fs.mkdirSync(path.join(tmp, "rules", "en"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "rules", "en", "stray.json"),
      JSON.stringify({ rules: [{ id: "stray", why: "Stray test rule should be ignored.", pattern: "stray" }] }),
      "utf8",
    );
    const rebuilt = runBuild({ check: false, rootDir: tmp });
    assert.equal(rebuilt.counts.en, 0);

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
    assert.ifError(cliDrift.error);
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
  const presetCounts = Object.fromEntries(PRESETS.map((p) => [p, loadPreset(p).length]));

  assert.equal(bundle.version, pkg.version);
  assert.equal(bundle.counts.is, isRules.length);
  assert.equal(bundle.counts.en, enRules.length);
  assert.deepEqual(bundle.counts.presets, presetCounts);
  assert.equal(bundle.counts.governors, governors.length);
  assert.equal(bundle.counts.modifiers, modifiers.length);
  assert.ok(bundle.counts.compoundHeads >= 180);
  assert.ok(bundle.counts.countableNouns >= 70);
  assert.ok(bundle.syntaxFrames && typeof bundle.syntaxFrames === "object");
  assert.ok(bundle.splitCompounds && typeof bundle.splitCompounds === "object");
  assert.equal(bundle.is.length, isRules.length);
  assert.equal(bundle.en.length, 0);
  for (const p of PRESETS) {
    assert.deepEqual(
      bundle.presets[p].map((r) => r.id),
      loadPreset(p).map((r) => r.id),
    );
  }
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
  for (const mod of [...CORE_MODULES, ...BRIDGE_MODULES]) {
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
  const pipelineMod = await import("../web/lib/pipeline-core.mjs");
  const declV2Mod = await import("../web/lib/declension-v2.mjs");
  const numeralsMod = await import("../web/lib/numerals.mjs");
  const binMod = await import("../web/lib/bridges/bin-api.mjs");

  // Engine v2 bundled pipeline runs end-to-end against web/rules-bundle.json
  const headIndex = declV2Mod.buildHeadIndex(bundle.compoundHeads);
  const countableIndex = numeralsMod.buildCountableIndex(bundle.countableNouns, headIndex);
  const v2Res = pipelineMod.analyzeCore(
    "Mig finnst þetta gott. Smelltu á tenglinum. Við bókuðum tvo nætur í bókunar kerfi.",
    {},
    {
      isRules: bundle.is,
      presetRulesMap: bundle.presets,
      governors: bundle.governors,
      modifiers: bundle.modifiers,
      headIndex,
      countableIndex,
      syntaxFrames: bundle.syntaxFrames,
      splitData: bundle.splitCompounds,
    },
  );
  const v2Rules = v2Res.diagnostics.map((d) => d.ruleId);
  assert.ok(v2Rules.some((r) => r.startsWith("syntax/oblique-subject")));
  assert.ok(v2Rules.includes("syntax/dual-case-prep"));
  assert.ok(v2Rules.includes("numerals/gender-agreement"));
  assert.ok(v2Rules.includes("cohesion/split-compound"));
  assert.equal(
    v2Res.applySafeFixes(),
    "Mér finnst þetta gott. Smelltu á tengilinn. Við bókuðum tvær nætur í bókunarkerfi.",
  );
  // Bundled BÍN adapter stays strictly OFF unless allowExternalData: true is passed
  const skippedBin = await binMod.lookupBinWord("hestur");
  assert.equal(skippedBin.ok, false);
  assert.equal(skippedBin.disabled, true);
  assert.equal(binMod.BIN_ATTRIBUTION, "BÍN, Árnastofnun, CC BY-SA 4.0");

  // Style checking (objective defaults), opt-in presets and auto-rewrite
  const bothRules = [...bundle.is, ...bundle.en];
  const sampleGuesthouse =
    "Góðan daginn. Hjá Gistihúsinu Sýnidæmi kostar herbergið 29,900 kr., og innritun er kl. 15.00.\n" +
    "Takk fyrir að prófa Kári. Þessvegna er gott að bóka og hafðu góðan dag!";
  const styleHits = styleCore.checkStyle(sampleGuesthouse, { rules: bothRules, scope: "all", lang: "auto" });
  const ruleIds = styleHits.map((h) => h.rule);
  assert.ok(ruleIds.includes("thousands-comma"), `expected thousands-comma in ${JSON.stringify(ruleIds)}`);
  assert.ok(ruleIds.includes("thessvegna-joined"), `expected thessvegna-joined in ${JSON.stringify(ruleIds)}`);
  assert.ok(ruleIds.includes("have-a-day"));

  // Safe rewrite leaves valid Icelandic untouched by default.
  assert.equal(
    styleCore.rewriteStyle("Talaðu við okkur á íslensku. Við sökum hann um þjófnað.", {
      rules: bothRules,
      scope: "all",
      lang: "auto",
    }),
    "Talaðu við okkur á íslensku. Við sökum hann um þjófnað.",
  );
  assert.equal(
    styleCore.rewriteStyle("Hafðu góðan dag. Þessvegna er lokað.", {
      rules: bothRules,
      scope: "all",
      lang: "auto",
    }),
    "Eigðu góðan dag. Þess vegna er lokað.",
  );

  // Opt-in presets work when enabled explicitly.
  const withPresets = [...bothRules, ...bundle.presets.plain, ...bundle.presets.casual, ...bundle.presets["no-hype"]];
  const presetHits = styleCore.checkStyle("Vilt þú fá rafpóst? Uppgötvaðu tilboð!!", {
    rules: withPresets,
    scope: "product",
    lang: "auto",
  });
  assert.ok(presetHits.some((h) => h.rule === "uncontracted-vilt"));
  assert.ok(presetHits.some((h) => h.rule === "rafpostur"));
  assert.ok(presetHits.some((h) => h.rule === "uppgotvadu"));
  assert.ok(presetHits.some((h) => h.rule === "exclaim-double"));

  // Product-scope jargon rules
  const shopHits = styleCore.checkStyle("Sjáðu nýtt pricing og einfalt onboarding.", {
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
    { name: "Kári", pattern: "veikt-kk-i" },
    { name: "Saga", pattern: "veikt-kvk-a" },
    { name: "Hraun", pattern: "sterkt-hk-0" },
    { name: "Ólafur", pattern: "sterkt-kk-ur" },
  ];
  const declInput =
    "Kveðja frá nýja Kári og takk fyrir að prófa Káru. Ferðin með Saga fer til Hrauni. Hafðu samband við íslenska Ólafur. Við Kári svörum saman.";
  const declHits = declCore.checkDeclension(declInput, {
    names: declNames,
    governors: bundle.governors,
    modifiers: bundle.modifiers,
  });
  assert.ok(declHits.some((h) => h.found === "Kári" && h.modifier === "nýja" && h.expected[0] === "Kára"));
  assert.ok(declHits.some((h) => h.found === "Káru" && h.expected[0] === "Kára"));
  assert.ok(declHits.some((h) => h.found === "Saga" && h.expected[0] === "Sögu"));
  assert.ok(declHits.some((h) => h.found === "Hrauni" && h.expected[0] === "Hrauns"));
  assert.ok(declHits.some((h) => h.found === "Ólafur" && h.modifier === "íslenska" && h.expected[0] === "Ólaf"));
  assert.ok(declHits.some((h) => h.governor === "Við" && h.found === "Kári" && h.level === "warning"));

  const fixedDecl = declCore.fixDeclension(declInput, {
    names: declNames,
    governors: bundle.governors,
    modifiers: bundle.modifiers,
  });
  assert.equal(
    fixedDecl,
    "Kveðja frá nýja Kára og takk fyrir að prófa Kára. Ferðin með Sögu fer til Hrauns. Hafðu samband við íslenska Ólaf. Við Kári svörum saman.",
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
    "Takk fyrir að prófa Kára og senda okkur línu frá Hrauni. Hafðu samband ef eitthvað er.";
  const cleanFacts =
    "Gistihúsið Sýnidæmi\nTveggja manna herbergi kostar 24.900 kr. á nótt.\nInnritun er kl. 15:00 og útritun kl. 11:00.";
  assert.deepEqual(styleCore.checkStyle(cleanText, { rules: bothRules, scope: "product", lang: "auto" }), []);
  assert.deepEqual(
    declCore.checkDeclension(cleanText, {
      names: [
        { name: "Kári", pattern: "veikt-kk-i" },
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

  // Opt-in BÍN toggle must be unchecked by default in HTML.
  assert.match(html, /<input type="checkbox" id="binToggleCheck">/);
  assert.doesNotMatch(html, /id="binToggleCheck"[^>]*checked/);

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
  const readabilityBundle = fs.readFileSync(path.join(WEB_DIR, "lib", "readability.mjs"), "utf8");
  assert.doesNotMatch(
    readabilityBundle,
    new RegExp("gervi" + "greind", "i"),
    "web/lib/readability.mjs must escape the literal AI boilerplate token while keeping runtime detection intact",
  );
  const { tokenize: webTokenize } = await import("../web/lib/tokenize.mjs");
  const { scoreReadability: webScoreReadability } = await import("../web/lib/readability.mjs");
  const aiBoilerplate = webScoreReadability(
    webTokenize(`Sem gervi${"greind"} get ég ekki svarað þessari spurningu hér í dag.`),
    [],
  );
  assert.ok(
    aiBoilerplate.subscores.aiSlopIndex > 0,
    `expected escaped regex to keep detecting AI boilerplate, got aiSlopIndex=${aiBoilerplate.subscores.aiSlopIndex}`,
  );

  // Verify the shop preset catches objective product-scope jargon by default and ad-speak/plain when opted in.
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, "utf8"));
  const styleCore = await import("../web/lib/style-core.mjs");
  const shopText =
    "Velkomin í Netverslunina Sýnidæmi! Uppgötvaðu nýtt pricing og einfalt onboarding fyrir Hraun.\n" +
    "Allar sendingar frá Hraun eru afgreiddar daglega og þú færð staðfestingu á tölvupóstfangið þitt.";
  const shopDefaultHits = styleCore.checkStyle(shopText, {
    rules: [...bundle.is, ...bundle.en],
    scope: "product",
    lang: "auto",
  });
  const shopDefaultRules = shopDefaultHits.map((h) => h.rule);
  assert.ok(shopDefaultRules.includes("en-pricing"), `expected en-pricing in ${JSON.stringify(shopDefaultRules)}`);
  assert.ok(shopDefaultRules.includes("en-onboarding"), `expected en-onboarding in ${JSON.stringify(shopDefaultRules)}`);
  assert.equal(shopDefaultRules.includes("uppgotvadu"), false);
  assert.equal(shopDefaultRules.includes("tolvupostfang"), false);

  const shopOptInHits = styleCore.checkStyle(shopText, {
    rules: [...bundle.is, ...bundle.presets.plain, ...bundle.presets["no-hype"]],
    scope: "product",
    lang: "auto",
  });
  const shopOptInRules = shopOptInHits.map((h) => h.rule);
  assert.ok(shopOptInRules.includes("uppgotvadu"), `expected uppgotvadu in ${JSON.stringify(shopOptInRules)}`);
  assert.ok(shopOptInRules.includes("tolvupostfang"), `expected tolvupostfang in ${JSON.stringify(shopOptInRules)}`);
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

test("scripts/build-web.mjs minifyJs preserves token separation, ASI block comments, control-header regexes, nested templates and CR-only comments", () => {
  const cases = [
    ["const/**/x=1;export default x;", "const-comment"],
    ["export function f(){return/*\n*/1;}", "asi-return-comment"],
    ["export function g(ok){if(ok)/foo/.test('foo');return ok;}", "if-regex"],
    ["export const s=`a ${`b // ${1/* // */}`}`;", "nested-template-slashes"],
    ["// cr comment\rexport const y=2;", "cr-only-comment"],
  ];
  for (const [src, label] of cases) {
    const out = minifyJs(src);
    assert.doesNotThrow(() => verifyModuleSyntax(out, label), `minifyJs broke ${label}: ${out}`);
  }
  // Verify ASI semantics: return/*\n*/1 MUST still return undefined, NOT 1.
  const asiOut = minifyJs("function f(){return/*\n*/1;} return f();");
  const asiVal = new Function(asiOut)();
  assert.equal(asiVal, undefined, `ASI broken by minifyJs: ${asiOut}`);

  // Verify newline dropping after ; { , preserves ASI and regex literals.
  const semiRegexOut = minifyJs("const a = 1;\nconst ok = {\n  x: 1,\n  r: /foo/\n};\nreturn ok.r.test('foo') && a === 1;");
  assert.equal(new Function(semiRegexOut)(), true, `newline collapse broke JS: ${semiRegexOut}`);
  const asiNoSemi = minifyJs("const a = 1\nconst b = 2\nreturn a + b");
  assert.equal(new Function(asiNoSemi)(), 3, `ASI without semicolons broken: ${asiNoSemi}`);

  // Verify nested template literal preserves // verbatim inside template text.
  const tmplOut = minifyJs("return `a ${`b // ${1/* // */}`}`;");
  assert.equal(new Function(tmplOut)(), "a b // 1");
});

test("web/app.mjs cancels queued BÍN fetches on switch-off/clear/replace and protects pasted HTML/Markdown across analysis, auto-fix and BÍN", () => {
  const harness = `
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const html = fs.readFileSync(path.join(ROOT, "web/index.html"), "utf8");
const bundleText = fs.readFileSync(path.join(ROOT, "web/rules-bundle.json"), "utf8");

class MockClassList {
  constructor() { this.set = new Set(); }
  add(...xs) { for (const x of xs) this.set.add(x); }
  remove(...xs) { for (const x of xs) this.set.delete(x); }
  toggle(x, force) {
    if (force === undefined) { if (this.set.has(x)) this.set.delete(x); else this.set.add(x); }
    else if (force) this.set.add(x); else this.set.delete(x);
  }
  contains(x) { return this.set.has(x); }
}

class MockNode {
  constructor(tag = "div", id = "") {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.textContent = "";
    this.className = "";
    this.dataset = {};
    this.attrs = {};
    this.children = [];
    this.listeners = new Map();
    this.classList = new MockClassList();
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, extra = {}) {
    const evt = { target: this, preventDefault() {}, ...extra };
    for (const fn of this.listeners.get(type) ?? []) fn(evt);
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n && typeof n === "object" && n._isFrag) this.append(...n.children);
      else this.children.push(n);
    }
  }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  closest() { return null; }
  scrollIntoView() {}
  focus() {}
}

const byId = new Map();
for (const m of html.matchAll(/id="([^"]+)"/g)) {
  byId.set(m[1], new MockNode("div", m[1]));
}

globalThis.document = {
  documentElement: new MockNode("html"),
  title: "",
  getElementById(id) {
    if (!byId.has(id)) byId.set(id, new MockNode("div", id));
    return byId.get(id);
  },
  createElement(tag) { return new MockNode(tag); },
  createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
  createDocumentFragment() {
    const frag = { _isFrag: true, children: [], append(...xs) { this.children.push(...xs); } };
    return frag;
  },
};
Object.defineProperty(globalThis, "navigator", {
  value: { clipboard: { writeText: async () => {} } },
  configurable: true,
});

const binRequests = [];
let binDelayMs = 80;
let onFetchStart = null;
function waitForBinStarts(n) {
  return new Promise((resolve) => {
    if (binRequests.length >= n) return resolve();
    onFetchStart = () => {
      if (binRequests.length >= n) {
        onFetchStart = null;
        resolve();
      }
    };
  });
}
globalThis.fetch = async (url, init = {}) => {
  const s = String(url);
  if (s.includes("rules-bundle.json")) {
    return { ok: true, status: 200, json: async () => JSON.parse(bundleText) };
  }
  const word = decodeURIComponent(s.split("/api/ord/")[1] || "");
  const rec = { word, signal: init.signal ?? null, abortedAtStart: Boolean(init.signal?.aborted) };
  binRequests.push(rec);
  if (onFetchStart) onFetchStart();
  await new Promise((r) => setTimeout(r, binDelayMs));
  return { ok: true, status: 200, json: async () => [] };
};

await import("./web/app.mjs");
await new Promise((r) => setTimeout(r, 40));

const editor = byId.get("editorInput");
const binCheck = byId.get("binToggleCheck");
const autoFixBtn = byId.get("autoFixBtn");
const clearBtn = byId.get("clearBtn");

// 1. BÍN cancellation on switch-off at concurrency 2 (exact replay: 4 words, 80ms fetch, off mid-flight).
binRequests.length = 0;
editor.value = "skíðabrekka jökulhlaup hraunbreiða fossgljúfur";
binCheck.checked = true;
binCheck.dispatch("change");
await waitForBinStarts(2);
binCheck.checked = false;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 200));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["skíðabrekka", "jökulhlaup"],
  "queued BÍN words must NOT start after switch-off: " + JSON.stringify(binRequests.map((r) => r.word)),
);
assert.ok(
  binRequests.every((r) => r.signal?.aborted === true),
  "in-flight BÍN fetch signals must be aborted on switch-off",
);

// 2. BÍN cancellation on clear while active.
binRequests.length = 0;
editor.value = "skíðabrekka jökulhlaup hraunbreiða fossgljúfur";
binCheck.checked = true;
binCheck.dispatch("change");
await waitForBinStarts(2);
clearBtn.dispatch("click");
await new Promise((r) => setTimeout(r, 200));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["skíðabrekka", "jökulhlaup"],
  "queued BÍN words must NOT start after clear: " + JSON.stringify(binRequests.map((r) => r.word)),
);
assert.ok(binRequests.every((r) => r.signal?.aborted === true));

// 2b. BÍN cancellation on text replacement while active (even before debounce settles).
binRequests.length = 0;
editor.value = "skíðabrekka jökulhlaup hraunbreiða fossgljúfur";
editor.dispatch("input");
await waitForBinStarts(2);
editor.value = "Góðan daginn.";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 420));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["skíðabrekka", "jökulhlaup"],
  "queued BÍN words must NOT start after text replacement: " + JSON.stringify(binRequests.map((r) => r.word)),
);
assert.ok(binRequests.every((r) => r.signal?.aborted === true));

// Turn BÍN off for markup auto-fix checks, then back on for BÍN markup checks.
binCheck.checked = false;
binCheck.dispatch("change");

// 3. Pasted HTML <script>Þessvegna</script> must stay byte-for-byte unchanged on auto-fix and emit 0 BÍN fetches.
binRequests.length = 0;
editor.value = "<script>Þessvegna</script>";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(editor.value, "<script>Þessvegna</script>", "HTML <script> must not be auto-fixed");

// 4. Visible HTML text fixes while <script> and attributes stay protected (including from BÍN).
binRequests.length = 0;
binDelayMs = 10;
editor.value = '<p>Þessvegna</p><script>skíðabrekka(); Þessvegna;</script><a href="https://example.com/jökulhlaup">Halló</a>';
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  '<p>Þess vegna</p><script>skíðabrekka(); Þessvegna;</script><a href="https://example.com/jökulhlaup">Halló</a>',
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(binRequests.map((r) => r.word), [], "BÍN must not send words inside <script> or HTML attributes");

// 5. Pasted Markdown fenced/inline code stays protected across auto-fix and BÍN, while visible copy fixes.
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "\`\`\`js\\nÞessvegna skíðabrekka\\n\`\`\`\\n\`Þessvegna jökulhlaup\`\\nÞessvegna.";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "\`\`\`js\\nÞessvegna skíðabrekka\\n\`\`\`\\n\`Þessvegna jökulhlaup\`\\nÞess vegna.",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(binRequests.map((r) => r.word), [], "BÍN must not send words inside Markdown code");

// 6. Standalone HTML tag with leading boolean attribute (no other markup present).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<input disabled placeholder='Þessvegna skíðabrekka'>";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<input disabled placeholder='Þessvegna skíðabrekka'>",
  "HTML tag with leading boolean attribute must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words from HTML tag with leading boolean attribute: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 7. Standalone Markdown link with whitespace inside destination (no other markup present).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "[Halló]( /Þessvegna/fossgljúfur )";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "[Halló]( /Þessvegna/fossgljúfur )",
  "Markdown link destination with surrounding spaces must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words from Markdown link destination with spaces: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 8. Standalone incomplete paste <script> without closing tag (no other markup present).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<script>Þessvegna jökulhlaup";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<script>Þessvegna jökulhlaup",
  "Unclosed <script> must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words inside unclosed <script>: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 9. Standalone incomplete paste <style> without closing tag (no other markup present).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = '<style>body { content: "Þessvegna skíðabrekka" }';
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  '<style>body { content: "Þessvegna skíðabrekka" }',
  "Unclosed <style> must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words inside unclosed <style>: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 10. Quoted </script> inside opening attribute with visible surrounding text and distinct unknown words.
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = '<p>Þessvegna norðurljósabjarmi</p><script data-close="</script>">const label=\\'Þessvegna gljúfurkambur\\';</script><p>Þessvegna</p>';
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  '<p>Þess vegna norðurljósabjarmi</p><script data-close="</script>">const label=\\'Þessvegna gljúfurkambur\\';</script><p>Þess vegna</p>',
  "Quoted </script> in opening attribute must keep script body unchanged while fixing visible text",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["norðurljósabjarmi"],
  "BÍN must send only visible unknown word, never words from quoted-</script> script body: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 11. Quoted </style> inside opening attribute with visible surrounding text and distinct unknown words.
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = '<p>Þessvegna dalalæða</p><style data-close="</style>">body{content:\\'Þessvegna hraunslétta\\'}</style><p>Þessvegna</p>';
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  '<p>Þess vegna dalalæða</p><style data-close="</style>">body{content:\\'Þessvegna hraunslétta\\'}</style><p>Þess vegna</p>',
  "Quoted </style> in opening attribute must keep style body unchanged while fixing visible text",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["dalalæða"],
  "BÍN must send only visible unknown word, never words from quoted-</style> style body: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 12. HTML <script/> and <style/> slash openings (standalone and with visible surrounding text).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<script/>Þessvegna sandeyri</script>";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<script/>Þessvegna sandeyri</script>",
  "Standalone <script/> body must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words from <script/> body: " + JSON.stringify(binRequests.map((r) => r.word)),
);

binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<p>Þessvegna fjallganga</p><script/>Þessvegna jökulsprunga</script><style/>Þessvegna meldýr</style><p>Þessvegna</p>";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<p>Þess vegna fjallganga</p><script/>Þessvegna jökulsprunga</script><style/>Þessvegna meldýr</style><p>Þess vegna</p>",
  "Visible text around <script/> and <style/> must fix while script/style bodies stay untouched",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["fjallganga"],
  "BÍN must send only visible unknown word around <script/>/<style/>: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 13. Incomplete attribute-bearing opening tag missing final '>' (standalone and after visible text).
binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<input disabled placeholder='Þessvegna kaldbaksnes'";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<input disabled placeholder='Þessvegna kaldbaksnes'",
  "Standalone incomplete attribute-bearing tag must stay unchanged on auto-fix",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  [],
  "BÍN must not send words from incomplete attribute-bearing tag: " + JSON.stringify(binRequests.map((r) => r.word)),
);

binCheck.checked = false;
binCheck.dispatch("change");
binRequests.length = 0;
editor.value = "<p>Þessvegna heiðarbýli</p><input disabled placeholder='Þessvegna skriðjökull'";
editor.dispatch("input");
await new Promise((r) => setTimeout(r, 150));
autoFixBtn.dispatch("click");
assert.equal(
  editor.value,
  "<p>Þess vegna heiðarbýli</p><input disabled placeholder='Þessvegna skriðjökull'",
  "Visible text before incomplete attribute-bearing tag must fix while incomplete tag stays untouched",
);
binCheck.checked = true;
binCheck.dispatch("change");
await new Promise((r) => setTimeout(r, 360));
assert.deepEqual(
  binRequests.map((r) => r.word),
  ["heiðarbýli"],
  "BÍN must send only visible unknown word before incomplete tag: " + JSON.stringify(binRequests.map((r) => r.word)),
);

// 14. Custom elements with Icelandic letters, underscore and period (HTML + mixed Markdown)
// plus malformed </style> / </script> closing tags with quoted '>' (using fresh uncached words).
for (const [label, input, expectedFixed, expectedBin] of [
  [
    "Icelandic custom element <is-þing>",
    '<is-þing data-note="Þessvegna eldgosasýn">Þessvegna jökulárgljúfur</is-þing>',
    '<is-þing data-note="Þessvegna eldgosasýn">Þess vegna jökulárgljúfur</is-þing>',
    ["jökulárgljúfur"],
  ],
  [
    "Underscore custom element <my-card_v2>",
    '<my-card_v2 data-note="Þessvegna hrauntröð">Þessvegna kaldavatnslind</my-card_v2>',
    '<my-card_v2 data-note="Þessvegna hrauntröð">Þess vegna kaldavatnslind</my-card_v2>',
    ["kaldavatnslind"],
  ],
  [
    "Period custom element <is-card.ui>",
    '<is-card.ui data-note="Þessvegna snjóflóðavarnir">Þessvegna gufustrókur</is-card.ui>',
    '<is-card.ui data-note="Þessvegna snjóflóðavarnir">Þess vegna gufustrókur</is-card.ui>',
    ["gufustrókur"],
  ],
  [
    "Mixed Markdown + Icelandic custom element",
    '\`Þessvegna bæjargil\` <is-þing data-note="Þessvegna vatnsfallsbrún">Þessvegna bláberjalyng</is-þing>',
    '\`Þessvegna bæjargil\` <is-þing data-note="Þessvegna vatnsfallsbrún">Þess vegna bláberjalyng</is-þing>',
    ["bláberjalyng"],
  ],
  [
    "Malformed </style> closing tag with quoted >",
    '<style>body{}</style data-note="> Þessvegna hraunbreiða">Þessvegna fjallstindur',
    '<style>body{}</style data-note="> Þessvegna hraunbreiða">Þess vegna fjallstindur',
    ["fjallstindur"],
  ],
  [
    "Malformed </script> closing tag with quoted >",
    '<script>const x=1;</script data-note="> Þessvegna hlíðarfjall">Þessvegna gljúfurfoss',
    '<script>const x=1;</script data-note="> Þessvegna hlíðarfjall">Þess vegna gljúfurfoss',
    ["gljúfurfoss"],
  ],
  [
    "Prose a<b, before real <script> block",
    'Ef a<b, þá er x jákvætt. <script>const x="Þessvegna hraunhólar";</script>Þessvegna kaldbaksnes',
    'Ef a<b, þá er x jákvætt. <script>const x="Þessvegna hraunhólar";</script>Þess vegna kaldbaksnes',
    ["jákvætt", "kaldbaksnes"],
  ],
  [
    "Plain prose with a<b, and c>d.",
    "Þegar a<b, þá er þetta rétt. Þessvegna er c>d.",
    "Þegar a<b, þá er þetta rétt. Þess vegna er c>d.",
    [],
  ],
  [
    "Prose a<b og before real <script> block (unquoted nested '<')",
    'Ef a<b og <script>const x="Þessvegna hraunhólar";</script>Þessvegna mosahraun',
    'Ef a<b og <script>const x="Þessvegna hraunhólar";</script>Þess vegna mosahraun',
    ["mosahraun"],
  ],
  [
    "NBSP inside </script\\u00a0> does not close <script> early",
    '<script>const x="</script\\u00a0>"; const y="Þessvegna fjallaskjól";</script>Þessvegna skjaldbreið',
    '<script>const x="</script\\u00a0>"; const y="Þessvegna fjallaskjól";</script>Þess vegna skjaldbreið',
    ["skjaldbreið"],
  ],
  [
    "Incomplete custom element with bracketed [title] attribute missing >",
    '<is-þing [title]="Þessvegna bláfjallavatn"',
    '<is-þing [title]="Þessvegna bláfjallavatn"',
    [],
  ],
  [
    "PCEN custom element with middle dot U+00B7 <is-þing·kort>",
    '<is-þing·kort data-note="Þessvegna hraunborgarstígur">Þessvegna grjótgarðshlið</is-þing·kort>',
    '<is-þing·kort data-note="Þessvegna hraunborgarstígur">Þess vegna grjótgarðshlið</is-þing·kort>',
    ["grjótgarðshlið"],
  ],
  [
    "PCEN custom element with trailing dot <is-card.>",
    '<is-card. data-note="Þessvegna sandfoksmelur">Þessvegna jökulhettutindur</is-card.>',
    '<is-card. data-note="Þessvegna sandfoksmelur">Þess vegna jökulhettutindur</is-card.>',
    ["jökulhettutindur"],
  ],
  [
    "PCEN custom element with supplementary emoji <is-🌋>",
    '<is-🌋 data-note="Þessvegna gufuhverabakki">Þessvegna hraunskúti</is-🌋>',
    '<is-🌋 data-note="Þessvegna gufuhverabakki">Þess vegna hraunskúti</is-🌋>',
    ["hraunskúti"],
  ],
  [
    "Plain prose with a<b. and c>d. stays visible",
    "Ef a<b. Þessvegna er c>d.",
    "Ef a<b. Þess vegna er c>d.",
    [],
  ],
  [
    "Plain prose with a<b-1. and c>d. stays visible",
    "Ef a<b-1. Þessvegna er c>d.",
    "Ef a<b-1. Þess vegna er c>d.",
    [],
  ],
  [
    "Plain prose with a<b-c. and c>d. stays visible",
    "Ef a<b-c. Þessvegna er c>d.",
    "Ef a<b-c. Þess vegna er c>d.",
    [],
  ],
  [
    "Explicit HTML wrapping a<b-1. prose keeps attribute hidden and fixes visible text",
    '<p data-note="Þessvegna hraunklettur">Ef a<b-1. Þessvegna er c>d. vesturfjörður</p>',
    '<p data-note="Þessvegna hraunklettur">Ef a<b-1. Þess vegna er c>d. vesturfjörður</p>',
    ["vesturfjörður"],
  ],
  [
    "Inline PCEN trailing-dot element after text keeps attribute hidden",
    'Texti<is-card. data-note="Þessvegna klettaborg">Þessvegna norðurfell</is-card.>',
    'Texti<is-card. data-note="Þessvegna klettaborg">Þess vegna norðurfell</is-card.>',
    ["norðurfell"],
  ],
  [
    "Inline input with uppercase DISABLED and data-note keeps attribute hidden",
    'Texti<input DISABLED data-note="Þessvegna hrauneyjarfoss">Þessvegna sandvíkurnes',
    'Texti<input DISABLED data-note="Þessvegna hrauneyjarfoss">Þess vegna sandvíkurnes',
    ["sandvíkurnes"],
  ],
  [
    "Inline PCEN custom element with uppercase HIDDEN and data-note keeps attribute hidden",
    'Texti<is-þing·kort HIDDEN data-note="Þessvegna lónsöræfi">Þessvegna vopnafjörður</is-þing·kort>',
    'Texti<is-þing·kort HIDDEN data-note="Þessvegna lónsöræfi">Þess vegna vopnafjörður</is-þing·kort>',
    ["vopnafjörður"],
  ],
  [
    "Incomplete input with uppercase DISABLED and data-note stays hidden",
    'Góðan daginn <input DISABLED data-note="Þessvegna hveravellir"',
    'Góðan daginn <input DISABLED data-note="Þessvegna hveravellir"',
    [],
  ],
  [
    "Inline incomplete input after text with uppercase DISABLED and data-note stays hidden",
    'Texti<input DISABLED data-note="Þessvegna mývatnsöræfi"',
    'Texti<input DISABLED data-note="Þessvegna mývatnsöræfi"',
    [],
  ],
  [
    "Inline PCEN trailing-dot element with disabled flag keeps opening tag hidden",
    'Texti<is-card. disabled>Þessvegna lakagígar</is-card.>',
    'Texti<is-card. disabled>Þess vegna lakagígar</is-card.>',
    ["lakagígar"],
  ],
  [
    "Inline PCEN trailing-dot element with uppercase DISABLED flag keeps opening tag hidden",
    'Texti<is-card. DISABLED>Þessvegna drangajökull</is-card.>',
    'Texti<is-card. DISABLED>Þess vegna drangajökull</is-card.>',
    ["drangajökull"],
  ],
  [
    "Inline span with multiple boolean flags hidden inert keeps opening tag hidden",
    'Texti<span hidden inert>Þessvegna skjálfandafljót</span>',
    'Texti<span hidden inert>Þess vegna skjálfandafljót</span>',
    ["skjálfandafljót"],
  ],
  [
    "Inline void input with multiple boolean flags keeps opening tag hidden",
    'Texti<input disabled readonly required>Þessvegna hvalfjarðargöng',
    'Texti<input disabled readonly required>Þess vegna hvalfjarðargöng',
    ["hvalfjarðargöng"],
  ],
  [
    "Inline span with multiple custom flags resolved by close tag keeps opening tag hidden",
    'Texti<span foo bar>Þessvegna dynjandisfoss</span>',
    'Texti<span foo bar>Þess vegna dynjandisfoss</span>',
    ["dynjandisfoss"],
  ],
  [
    "Prose a<b og c>d. before balanced <b> stays visible while <b> tags stay hidden",
    'Ef a<b og c>d. <b>Þessvegna kirkjufellsfoss</b>',
    'Ef a<b og c>d. <b>Þess vegna kirkjufellsfoss</b>',
    ["kirkjufellsfoss"],
  ],
  [
    "Inline void input with unquoted type/value and numeric data-1 stays hidden from BÍN",
    "Texti<input type=hidden data-1 value=reykjanesviti>Þessvegna snæfellsjökull",
    "Texti<input type=hidden data-1 value=reykjanesviti>Þess vegna snæfellsjökull",
    ["snæfellsjökull"],
  ],
  [
    "Inline incomplete void input with unquoted type/value and numeric data-123 stays hidden from BÍN",
    "Texti<input type=hidden data-123 value=eldgjárgígur",
    "Texti<input type=hidden data-123 value=eldgjárgígur",
    [],
  ],
  [
    "Inline void input with formnovalidate and unquoted value stays hidden from BÍN",
    "Texti<input type=submit formnovalidate value=kverkfjöll>Þessvegna hvannadalshnúkur",
    "Texti<input type=submit formnovalidate value=kverkfjöll>Þess vegna hvannadalshnúkur",
    ["hvannadalshnúkur"],
  ],
  [
    "Inline void input with custom bare flag and unquoted value stays hidden from BÍN",
    "Texti<input type=hidden customflag value=reykjanesskagi>Þessvegna herðubreiðarlindir",
    "Texti<input type=hidden customflag value=reykjanesskagi>Þess vegna herðubreiðarlindir",
    ["herðubreiðarlindir"],
  ],
  [
    "Inline incomplete void input with custom flag and custom unquoted key=value stays hidden from BÍN",
    "Texti<input foo bar=landmannalaugar",
    "Texti<input foo bar=landmannalaugar",
    [],
  ],
  [
    "Inline non-void div with custom flag and unquoted id stays hidden from BÍN",
    "Texti<div customflag id=þórsmörk>Þessvegna skógarfoss",
    "Texti<div customflag id=þórsmörk>Þess vegna skógarfoss",
    ["skógarfoss"],
  ],
  [
    "Inline void input with Unicode bare flag sérmerkt and quoted value stays hidden from auto-fix and BÍN",
    'Texti<input type=hidden sérmerkt value="Þessvegna þórsmörkur">Þessvegna varmahlíð',
    'Texti<input type=hidden sérmerkt value="Þessvegna þórsmörkur">Þess vegna varmahlíð',
    ["varmahlíð"],
  ],
  [
    "Inline incomplete void input with Unicode bare flag sérmerkt and quoted value stays hidden from BÍN",
    'Texti<input type=hidden sérmerkt value="Þessvegna skaftafell"',
    'Texti<input type=hidden sérmerkt value="Þessvegna skaftafell"',
    [],
  ],
  [
    "Inline void input with Unicode bare flag sérmerkt and unquoted value stays hidden from BÍN",
    "Texti<input type=hidden sérmerkt value=jökulsárlón>Þessvegna dýrafjörður",
    "Texti<input type=hidden sérmerkt value=jökulsárlón>Þess vegna dýrafjörður",
    ["dýrafjörður"],
  ],
  [
    "Inline incomplete void input with Unicode bare flag sérmerkt and unquoted value stays hidden from BÍN",
    "Texti<input type=hidden sérmerkt value=seyðisfjörður",
    "Texti<input type=hidden sérmerkt value=seyðisfjörður",
    [],
  ],
  [
    "Inline p with bare class and unquoted nonce stays hidden from BÍN",
    "Texti<p class nonce=ísafjarðardjúp>Þessvegna hornstrandir",
    "Texti<p class nonce=ísafjarðardjúp>Þess vegna hornstrandir",
    ["hornstrandir"],
  ],
  [
    "Inline incomplete p with bare class and unquoted nonce stays hidden from BÍN",
    "Texti<p class nonce=kerlingarfjöll",
    "Texti<p class nonce=kerlingarfjöll",
    [],
  ],
  [
    "Inline p with bare class and numeric nonce stays hidden from BÍN",
    "Texti<p class nonce=12345>Þessvegna askjugígur",
    "Texti<p class nonce=12345>Þess vegna askjugígur",
    ["askjugígur"],
  ],
  [
    "Inline p with custom bare flag and non-standard unquoted secret never leaks to BÍN",
    "Texti<p custom secret=hengifossá>Þessvegna dettifossgil",
    "Texti<p custom secret=hengifossá>Þess vegna dettifossgil",
    ["dettifossgil"],
  ],
  [
    "Inline p with bare class and space-padded punctuated title stays hidden from auto-fix and BÍN",
    "Texti<p class title= bláfjöll!>Þessvegna hjörleifshöfði",
    "Texti<p class title= bláfjöll!>Þess vegna hjörleifshöfði",
    ["hjörleifshöfði"],
  ],
  [
    "Inline incomplete p with bare class and space-padded punctuated title at EOF stays hidden from BÍN",
    "Texti<p class title= fjallakofi!",
    "Texti<p class title= fjallakofi!",
    [],
  ],
  [
    "Inline p with bare class and punctuated id containing error word stays immutable and hidden from BÍN",
    "Texti<p class id=Þessvegna!>Þessvegna álftafjörður",
    "Texti<p class id=Þessvegna!>Þess vegna álftafjörður",
    ["álftafjörður"],
  ],
  [
    "Inline unpaired trailing-dot custom element with custom flag and title containing error word stays hidden",
    "Texti<is-card. customflag title=Þessvegna>Þessvegna borgarfjörður",
    "Texti<is-card. customflag title=Þessvegna>Þess vegna borgarfjörður",
    ["borgarfjörður"],
  ],
  [
    "Inline unpaired trailing-dot custom element with custom flag and unquoted title stays hidden from BÍN",
    "Texti<is-card. customflag title=fjallaskjól>Þessvegna hólmsárfoss",
    "Texti<is-card. customflag title=fjallaskjól>Þess vegna hólmsárfoss",
    ["hólmsárfoss"],
  ],
  [
    "Inline trailing-dot x-1. with Unicode flag, quoted title and explicit /> stays hidden from auto-fix and BÍN",
    'Texti<x-1. sérmerkt title="Þessvegna" />Þessvegna tindfjallajökull',
    'Texti<x-1. sérmerkt title="Þessvegna" />Þess vegna tindfjallajökull',
    ["tindfjallajökull"],
  ],
  [
    "Inline trailing-dot x-1. with Unicode flag and quoted title without slash stays hidden from auto-fix and BÍN",
    'Texti<x-1. sérmerkt title="Þessvegna">Þessvegna eyjabakkajökull',
    'Texti<x-1. sérmerkt title="Þessvegna">Þess vegna eyjabakkajökull',
    ["eyjabakkajökull"],
  ],
  [
    "Inline incomplete trailing-dot x-1. with Unicode flag and quoted title at EOF stays hidden from auto-fix and BÍN",
    'Texti<x-1. sérmerkt title="Þessvegna"',
    'Texti<x-1. sérmerkt title="Þessvegna"',
    [],
  ],
  [
    "Inline trailing-dot x-1. with unquoted title before Unicode flag stays hidden from auto-fix and BÍN",
    "Texti<x-1. title=Þessvegna sérmerkt>Þessvegna snæfellsjökulsbrún",
    "Texti<x-1. title=Þessvegna sérmerkt>Þess vegna snæfellsjökulsbrún",
    ["snæfellsjökulsbrún"],
  ],
  [
    "Inline p with unquoted title before Unicode flag stays hidden from auto-fix and BÍN",
    "Texti<p title=Þessvegna sérmerkt>Þessvegna langjökulshryggur",
    "Texti<p title=Þessvegna sérmerkt>Þess vegna langjökulshryggur",
    ["langjökulshryggur"],
  ],
  [
    "Math-left custom element with quoted title before single Unicode flag stays hidden from auto-fix and BÍN",
    'a<x-1. title="Þessvegna" sérmerkt>Þessvegna drangajökulsrönd',
    'a<x-1. title="Þessvegna" sérmerkt>Þess vegna drangajökulsrönd',
    ["drangajökulsrönd"],
  ],
  [
    "Comma-chained second assignment never leaks quoted or spaced value to BÍN",
    'Texti a=1,' + 'tok' + 'en="kverkfjallajökull" b=2;' + 'tok' + 'en = "esjufjallabúð" kirkjufellsbrún',
    'Texti a=1,' + 'tok' + 'en="kverkfjallajökull" b=2;' + 'tok' + 'en = "esjufjallabúð" kirkjufellsbrún',
    ["kirkjufellsbrún"],
  ],
  [
    "Positive control: comma/semicolon-hidden words ARE sent to BÍN when pasted as visible prose",
    "Texti kverkfjallajökull esjufjallabúð",
    "Texti kverkfjallajökull esjufjallabúð",
    ["kverkfjallajökull", "esjufjallabúð"],
  ],
  [
    "Standalone quoted, underscore and unquoted assignments never leak fresh uncached values to BÍN",
    'Texti ' + 'tok' + 'en="kaldakvísl" ' + 'tok' + 'en=bleikja_búrfellstindur ' + 'tok' + 'en=hvítárkambur',
    'Texti ' + 'tok' + 'en="kaldakvísl" ' + 'tok' + 'en=bleikja_búrfellstindur ' + 'tok' + 'en=hvítárkambur',
    [],
  ],
  [
    "Positive control: those exact three hidden assignment words ARE sent to BÍN when pasted as visible prose",
    "Texti kaldakvísl búrfellstindur hvítárkambur",
    "Texti kaldakvísl búrfellstindur hvítárkambur",
    ["kaldakvísl", "búrfellstindur", "hvítárkambur"],
  ],
  [
    "Standalone quoted and underscore assignments keep trailing unknown Icelandic word visible to BÍN",
    'Texti ' + 'tok' + 'en="laxafossá" ' + 'tok' + 'en=bleikja_jökulheimar ' + 'tok' + 'en=skjaldbreiðarfjall dalvíkurbyggð',
    'Texti ' + 'tok' + 'en="laxafossá" ' + 'tok' + 'en=bleikja_jökulheimar ' + 'tok' + 'en=skjaldbreiðarfjall dalvíkurbyggð',
    ["dalvíkurbyggð"],
  ],
  [
    "Standalone assignment with escaped quote never leaks interior word to BÍN",
    'Texti ' + 'tok' + 'en="mýrdalsjökull\\\\" tungnafellsgrjót" stórahraun',
    'Texti ' + 'tok' + 'en="mýrdalsjökull\\\\" tungnafellsgrjót" stórahraun',
    ["stórahraun"],
  ],
  [
    "Standalone assignment with Icelandic quotes never leaks interior word to BÍN",
    'Texti ' + 'tok' + 'en=„hofsjökull þrándartindur“ vatnajökulskambur',
    'Texti ' + 'tok' + 'en=„hofsjökull þrándartindur“ vatnajökulskambur',
    ["vatnajökulskambur"],
  ],
  [
    "Standalone assignment with newline before quoted value never leaks value to BÍN",
    'Texti ' + 'tok' + 'en=\\n"tungnaárkambur" öræfajökull',
    'Texti ' + 'tok' + 'en=\\n"tungnaárkambur" öræfajökull',
    ["öræfajökull"],
  ],
  [
    "Positive control: escaped, Icelandic-quoted and newline-separated hidden words ARE sent when visible",
    "Texti tungnafellsgrjót þrándartindur tungnaárkambur",
    "Texti tungnafellsgrjót þrándartindur tungnaárkambur",
    ["tungnafellsgrjót", "þrándartindur", "tungnaárkambur"],
  ],
  [
    "Auto-mode prose arithmetic a<b-1. Afhverju er ID=1? with Icelandic context stays visible",
    "Ef a<b-1. Afhverju er ID=1? goðafossbrú",
    "Ef a<b-1. Af hverju er ID=1? goðafossbrú",
    ["hverju", "goðafossbrú"],
  ],
  [
    "Auto-mode prose arithmetic a<b og Afhverju er ID=abc? with Icelandic context stays visible",
    "Ef a<b og Afhverju er ID=abc? höfðabrekkugrjót",
    "Ef a<b og Af hverju er ID=abc? höfðabrekkugrjót",
    ["höfðabrekkugrjót"],
  ],
  [
    "Auto-mode prose arithmetic a<b-vara. Afhverju er id=abc og c>d. with Icelandic context stays visible",
    "Ef a<b-vara. Afhverju er id=abc og c>d. heiðarbaksgrjót",
    "Ef a<b-vara. Af hverju er id=abc og c>d. heiðarbaksgrjót",
    ["heiðarbaksgrjót"],
  ],
  [
    "Auto-mode prose arithmetic a<b-1. Afhverju er id=1 og c>d. with Icelandic context stays visible",
    "Ef a<b-1. Afhverju er id=1 og c>d. breiðamerkursandur",
    "Ef a<b-1. Af hverju er id=1 og c>d. breiðamerkursandur",
    ["breiðamerkursandur"],
  ],
  [
    "Auto-mode prose arithmetic a<b og Afhverju er id=1 og c>d. with Icelandic context stays visible",
    "Ef a<b og Afhverju er id=1 og c>d. skeiðarársandur",
    "Ef a<b og Af hverju er id=1 og c>d. skeiðarársandur",
    ["skeiðarársandur"],
  ],
]) {
  binCheck.checked = false;
  binCheck.dispatch("change");
  binRequests.length = 0;
  editor.value = input;
  editor.dispatch("input");
  await new Promise((r) => setTimeout(r, 150));
  autoFixBtn.dispatch("click");
  assert.equal(editor.value, expectedFixed, label + ": auto-fix must preserve hidden markup");
  binCheck.checked = true;
  binCheck.dispatch("change");
  await new Promise((r) => setTimeout(r, 360));
  assert.deepEqual(
    binRequests.map((r) => r.word),
    expectedBin,
    label + ": BÍN must receive only visible unknown words, got " + JSON.stringify(binRequests.map((r) => r.word)),
  );
}

// Test the exact short arithmetic comparison inputs in explicit Icelandic mode (separating masking from auto-detect language heuristics).
const langModeToggle = byId.get("langModeToggle");
const setLangMode = (mode) => {
  const btn = { dataset: { langMode: mode }, closest: () => btn };
  langModeToggle.dispatch("click", { target: btn });
};
setLangMode("is");
for (const [label, input, expectedFixed] of [
  [
    "Exact arithmetic comparison a<b-1. Afhverju er ID=1? fixed in Icelandic mode",
    "Ef a<b-1. Afhverju er ID=1?",
    "Ef a<b-1. Af hverju er ID=1?",
  ],
  [
    "Exact arithmetic comparison a<b og Afhverju er ID=abc? fixed in Icelandic mode",
    "Ef a<b og Afhverju er ID=abc?",
    "Ef a<b og Af hverju er ID=abc?",
  ],
  [
    "Exact arithmetic comparison a<b-vara. Afhverju er id=abc og c>d. fixed in Icelandic mode",
    "Ef a<b-vara. Afhverju er id=abc og c>d.",
    "Ef a<b-vara. Af hverju er id=abc og c>d.",
  ],
  [
    "Exact arithmetic comparison a<b-1. Afhverju er id=1 og c>d. fixed in Icelandic mode",
    "Ef a<b-1. Afhverju er id=1 og c>d.",
    "Ef a<b-1. Af hverju er id=1 og c>d.",
  ],
  [
    "Exact arithmetic comparison a<b og Afhverju er id=1 og c>d. fixed in Icelandic mode",
    "Ef a<b og Afhverju er id=1 og c>d.",
    "Ef a<b og Af hverju er id=1 og c>d.",
  ],
]) {
  binCheck.checked = false;
  binCheck.dispatch("change");
  editor.value = input;
  editor.dispatch("input");
  await new Promise((r) => setTimeout(r, 150));
  autoFixBtn.dispatch("click");
  assert.equal(editor.value, expectedFixed, label + ": auto-fix must fix Afhverju in exact prose comparison");
}
setLangMode("auto");

// Verify combined overallScore reflects style/declension/number findings (Gistihús preset with errors must score < 100),
// opt-in tone presets (plain, no-hype) leave overallScore unchanged, and siteCheckerLink switches IS <-> EN cleanly.
const siteLink = byId.get("siteCheckerLink");
assert.ok(html.includes('id="siteCheckerLink"') && html.includes('href="./site-checker.html"'), "web/index.html must link to ./site-checker.html");
const presetsList = byId.get("presetsList");
const tonePresetsGroup = byId.get("tonePresetsGroup");
const toggleTonePreset = (presetName, checked) => {
  const input = { dataset: { tonePreset: presetName }, checked, closest: () => input };
  tonePresetsGroup.dispatch("change", { target: input });
};

for (const presetId of ["guesthouse", "clinic"]) {
  const presetBtn = presetsList.children.find((c) => c.dataset?.presetId === presetId);
  assert.ok(presetBtn, "expected preset button: " + presetId);
  presetBtn.dispatch("click");
  const scoreBefore = byId.get("readabilityScoreVal").textContent;
  const scoreMatch = scoreBefore.match(/^(\\d+)\\s*\\/\\s*100$/);
  assert.ok(scoreMatch, "expected numeric score in readabilityScoreVal for " + presetId + ", got: " + scoreBefore);
  if (presetId === "guesthouse") {
    assert.ok(Number(scoreMatch[1]) < 95, "Gistihús preset with 4 errors must not score 100/100, got: " + scoreBefore);
  }
  toggleTonePreset("plain", true);
  toggleTonePreset("no-hype", true);
  const scoreWithPresets = byId.get("readabilityScoreVal").textContent;
  assert.equal(
    scoreWithPresets,
    scoreBefore,
    presetId + ": enabling opt-in tone presets (plain, no-hype) must leave readabilityScoreVal unchanged",
  );
  toggleTonePreset("plain", false);
  toggleTonePreset("no-hype", false);
}

const uiLangToggle = byId.get("uiLangToggle");
const enBtn = { dataset: { uiLang: "en" }, closest: () => enBtn };
uiLangToggle.dispatch("click", { target: enBtn });
assert.equal(siteLink.textContent, "Site checker");
const isBtn = { dataset: { uiLang: "is" }, closest: () => isBtn };
uiLangToggle.dispatch("click", { target: isBtn });
assert.equal(siteLink.textContent, "Vefskoðari");

console.log("WEB_APP_HARNESS_OK");
`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", harness], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, `web/app.mjs harness failed:\nstdout:\n${child.stdout}\nstderr:\n${child.stderr}`);
  assert.match(child.stdout, /WEB_APP_HARNESS_OK/);
});
