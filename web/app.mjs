import { lineCol } from "./lib/text.mjs";
import { checkStyle, rewriteStyle } from "./lib/style-core.mjs";
import { CASE_NAMES, PATTERNS, checkDeclension, fixDeclension, formsOf } from "./lib/declension-core.mjs";
import { detectLanguage, foreignSentences } from "./lib/language.mjs";
import { untracedNumbers } from "./lib/numbers.mjs";

const I18N = {
  is: {
    pageTitle: "Íslenska: Stíll, nafnabeyging og tölur",
    browserPill: "100% í vafra",
    ruleCount: (n) => `${n} reglur`,
    presetsLabel: "Sýnidæmi",
    editorTitle: "Texti til skoðunar",
    editorPlaceholder: "Skrifaðu eða settu inn íslenskan texta hér...",
    textStats: (words, chars) => `${words} orð · ${chars} stafir`,
    clear: "Hreinsa",
    previewTitle: "Lituð forsýning",
    legendError: "Villa",
    legendWarning: "Viðvörun",
    previewHint: "Smelltu á litað orð til að fara á athugasemd.",
    previewEmpty: "Enginn texti enn. Veldu sýnidæmi eða skrifaðu hér að ofan.",
    optionsTitle: "Stillingar og staðreyndir",
    scopeLabel: "Umfang",
    scopeAll: "Allur texti",
    scopeProduct: "Markaðstexti",
    langModeLabel: "Tungumál",
    langAuto: "Sjálfvirkt",
    langIs: "Íslenska",
    langEn: "Enska",
    langAll: "Allt",
    namesLabel: "Nafnabeyging",
    namesHint: "Sérnöfn og vörumerki sem eru athuguð",
    namesEmpty: "Engin nöfn skráð. Bættu við nafni hér að neðan.",
    namePlaceholder: "Nafn, t.d. Vaki",
    customFormsOption: "Sérsniðnar myndir (nf,þf,þgf,ef)",
    customFormsPlaceholder: "nf,þf,þgf,ef (t.d. Maður,Mann,Manni,Manns)",
    customFormsTag: "sérsniðið",
    addNameBtn: "Bæta við",
    removeNameAria: (name) => `Fjarlægja ${name}`,
    customFormsError: "Sláðu inn 4 beygingarmyndir aðskildar með kommu: nf,þf,þgf,ef.",
    nameRequiredError: "Sláðu inn nafn áður en þú bætir því við.",
    factsLabel: "Staðreyndir (valkvætt)",
    factsPlaceholder: "Settu inn verð, opnunartíma eða dagsetningar til að rekja tölur...",
    factsHint: "Rekur tölur, klukku (kl. 15.00), tímabil (08.30-09.00) og dagsetningar (3. desember / 03.12.).",
    summaryNames: (n) => (n === 1 ? "1 nafn" : `${n} nöfn`),
    summaryFactsOn: "Staðreyndir virkar",
    metricLangLabel: "Tungumál",
    metricErrorsLabel: "Villur",
    metricWarningsLabel: "Viðvaranir",
    metricNumbersLabel: "Óstuddar tölur",
    autoFixBtn: "Lagfæra sjálfkrafa",
    copyBtn: "Afrita texta",
    copiedBtn: "Afritað",
    copyFailedBtn: "Afritun mistókst",
    undoBtn: "Afturkalla",
    fixRemoved: "fjarlægt",
    footerText: "Keyrir að fullu í vafranum. Enginn texti er sendur á netþjón.",
    ariaUiLang: "Tungumál viðmóts",
    ariaPresets: "Sýnidæmi",
    ariaPaneLeft: "Inntak og stillingar",
    ariaPaneRight: "Niðurstöður",
    ariaPatternSelect: "Beygingarmynstur",
    patternSuffixError: (name, suffix) => `„${name}“ þarf að enda á ${suffix} fyrir þetta mynstur.`,
    patternInvalidError: (name) => `„${name}“ passar ekki við valið beygingarmynstur.`,
    fixSummary: (total, styleCount, declCount) => {
      const parts = [];
      if (styleCount > 0) parts.push(`${styleCount} stíll`);
      if (declCount > 0) parts.push(`${declCount} beyging`);
      const noun = total === 1 ? "lagfæring gerð" : "lagfæringar gerðar";
      return parts.length ? `${total} ${noun} (${parts.join(", ")})` : `${total} ${noun}`;
    },
    fixMore: (n) => `+${n} fleiri`,
    filters: {
      all: "Allt",
      style: "Stíll",
      declension: "Beyging",
      language: "Tungumál",
      numbers: "Tölur",
    },
    severity: {
      error: "Villa",
      warning: "Viðvörun",
    },
    categories: {
      style: "Stíll",
      declension: "Beyging",
      language: "Tungumál",
      numbers: "Tölur",
    },
    languages: {
      is: "Íslenska",
      en: "Enska",
      da: "Danska",
      unknown: "Óþekkt",
    },
    languagesDative: {
      is: "íslensku",
      en: "ensku",
      da: "dönsku",
    },
    languagesInText: {
      is: "íslenskum texta",
      en: "enskum texta",
      da: "dönskum texta",
    },
    suggestLabel: "Tillaga:",
    lineColTitle: (line, col) => `Lína ${line}, dálkur ${col}`,
    wrongFormCode: "röng mynd",
    langMixCode: "tungumál",
    untracedCode: "óstudd tala",
    langMixWhy: (foundLang, expectedLang) =>
      `Setningin virðist vera á ${I18N.is.languagesDative[foundLang] ?? foundLang} í ${I18N.is.languagesInText[expectedLang] ?? expectedLang}.`,
    langMixSuggest: (expectedLang) =>
      `Skrifaðu á ${I18N.is.languagesDative[expectedLang] ?? expectedLang}`,
    untracedWhy: (raw, value) =>
      `Talan „${raw}“ (gildi: ${value}) finnst ekki í staðreyndunum.`,
    untracedSuggest: "Athugaðu staðreyndir eða leiðréttu töluna",
    emptyNoTextTitle: "Tilbúið til skoðunar",
    emptyNoTextSub: "Veldu sýnidæmi hér að ofan eða skrifaðu texta til vinstri.",
    emptyPassTitle: "Engar athugasemdir",
    emptyPassSub: "Textinn stóðst allar virkar athuganir.",
    emptyFilterTitle: "Engar athugasemdir í þessum flokki",
    emptyFilterSub: "Veldu „Allt“ til að sjá aðrar athugasemdir.",
    loadError:
      "Gat ekki sótt rules-bundle.json. Opnaðu síðuna gegnum staðbundinn vefþjón (ekki beint sem skrá) og keyrðu node scripts/build-web.mjs ef skráin vantar.",
  },
  en: {
    pageTitle: "Íslenska: Style, Declension and Numbers",
    browserPill: "100% in browser",
    ruleCount: (n) => `${n} rules`,
    presetsLabel: "Examples",
    editorTitle: "Text to check",
    editorPlaceholder: "Write or paste Icelandic or English text here...",
    textStats: (words, chars) => `${words} words · ${chars} chars`,
    clear: "Clear",
    previewTitle: "Highlighted preview",
    legendError: "Error",
    legendWarning: "Warning",
    previewHint: "Click any highlighted span to jump to its finding.",
    previewEmpty: "No text yet. Pick an example above or start typing.",
    optionsTitle: "Options and source facts",
    scopeLabel: "Scope",
    scopeAll: "All copy",
    scopeProduct: "Product copy",
    langModeLabel: "Language",
    langAuto: "Auto",
    langIs: "Icelandic",
    langEn: "English",
    langAll: "All",
    namesLabel: "Name declension",
    namesHint: "Brands and proper names checked for case",
    namesEmpty: "No names configured. Add a name below.",
    namePlaceholder: "Name, e.g. Vaki",
    customFormsOption: "Custom forms (nf,þf,þgf,ef)",
    customFormsPlaceholder: "nf,þf,þgf,ef (e.g. Maður,Mann,Manni,Manns)",
    customFormsTag: "custom",
    addNameBtn: "Add",
    removeNameAria: (name) => `Remove ${name}`,
    customFormsError: "Enter 4 comma-separated forms: nf,þf,þgf,ef.",
    nameRequiredError: "Enter a name before adding.",
    factsLabel: "Source facts (optional)",
    factsPlaceholder: "Paste prices, opening hours or dates to trace numbers...",
    factsHint: "Traces numbers, dot clocks (kl. 15.00), ranges (08.30-09.00) and dates (3. desember / 03.12.).",
    summaryNames: (n) => (n === 1 ? "1 name" : `${n} names`),
    summaryFactsOn: "Facts active",
    metricLangLabel: "Language",
    metricErrorsLabel: "Errors",
    metricWarningsLabel: "Warnings",
    metricNumbersLabel: "Untraced",
    autoFixBtn: "Auto-fix",
    copyBtn: "Copy text",
    copiedBtn: "Copied",
    copyFailedBtn: "Copy failed",
    undoBtn: "Undo",
    fixRemoved: "removed",
    footerText: "Runs fully in your browser. No text is sent to a server.",
    ariaUiLang: "Interface language",
    ariaPresets: "Example presets",
    ariaPaneLeft: "Input and options",
    ariaPaneRight: "Results",
    ariaPatternSelect: "Declension pattern",
    patternSuffixError: (name, suffix) => `"${name}" must end in ${suffix} for this pattern.`,
    patternInvalidError: (name) => `"${name}" does not match the selected declension pattern.`,
    fixSummary: (total, styleCount, declCount) => {
      const parts = [];
      if (styleCount > 0) parts.push(`${styleCount} style`);
      if (declCount > 0) parts.push(`${declCount} declension`);
      const noun = total === 1 ? "fix applied" : "fixes applied";
      return parts.length ? `${total} ${noun} (${parts.join(", ")})` : `${total} ${noun}`;
    },
    fixMore: (n) => `+${n} more`,
    filters: {
      all: "All",
      style: "Style",
      declension: "Declension",
      language: "Language",
      numbers: "Numbers",
    },
    severity: {
      error: "Error",
      warning: "Warning",
    },
    categories: {
      style: "Style",
      declension: "Declension",
      language: "Language",
      numbers: "Numbers",
    },
    languages: {
      is: "Icelandic",
      en: "English",
      da: "Danish",
      unknown: "Unknown",
    },
    suggestLabel: "Try:",
    lineColTitle: (line, col) => `Line ${line}, column ${col}`,
    wrongFormCode: "wrong form",
    langMixCode: "language-mix",
    untracedCode: "untraced-number",
    langMixWhy: (foundLang, expectedLang) =>
      `Sentence reads as ${I18N.en.languages[foundLang] ?? foundLang} inside ${I18N.en.languages[expectedLang] ?? expectedLang} text.`,
    langMixSuggest: (expectedLang) =>
      `Write in ${I18N.en.languages[expectedLang] ?? expectedLang}`,
    untracedWhy: (raw, value) =>
      `Number "${raw}" (value: ${value}) does not appear in the source facts.`,
    untracedSuggest: "Check the source facts or update the number",
    emptyNoTextTitle: "Ready to check",
    emptyNoTextSub: "Pick an example preset above or type text on the left.",
    emptyPassTitle: "All checks passed",
    emptyPassSub: "Your text passed every active check.",
    emptyFilterTitle: "No findings in this category",
    emptyFilterSub: "Select All to inspect findings in other categories.",
    loadError:
      "Could not load rules-bundle.json. Serve this folder over HTTP (not file://) and run node scripts/build-web.mjs if the bundle is missing.",
  },
};

const CASE_NAMES_EN = {
  nf: "nominative",
  þf: "accusative",
  þgf: "dative",
  ef: "genitive",
};

const PRESETS = [
  {
    id: "guesthouse",
    label: { is: "Gistihús", en: "Guesthouse" },
    scope: "all",
    langMode: "auto",
    names: [{ name: "Vaki", pattern: "veikt-kk-i" }],
    facts: [
      "Gistihúsið Sýnidæmi",
      "Tveggja manna herbergi kostar 24.900 kr. á nótt.",
      "Innritun er kl. 15:00 og útritun kl. 11:00.",
      "Morgunmatur er innifalinn og bílastæði eru ókeypis.",
    ].join("\n"),
    text: [
      "Góðan daginn! Hjá Gistihúsinu Sýnidæmi kostar herbergið 29.900 kr. án vsk. \u2014 innritun er kl. 15.00.",
      "Takk fyrir að prófa Vaki. Sendu okkur rafpóst ef þú vilt bóka og hafðu góðan dag!",
    ].join("\n"),
  },
  {
    id: "tours",
    label: { is: "Ferðir", en: "Tours" },
    scope: "all",
    langMode: "auto",
    names: [{ name: "Saga", pattern: "veikt-kvk-a" }],
    facts: [
      "Norðurferðir Sýnidæmi",
      "Jöklaferðin Saga er daglega kl. 08:30 til 14:00, næsta brottför 3. desember 2026.",
      "Verð er 18.900 kr. á mann og akstur frá hótelinu er innifalinn.",
    ].join("\n"),
    text: [
      "Jöklaferðin með Saga er kl. 08.30-14.00 þann 03.12.2026 hjá Norðurferðum Sýnidæmi.",
      "Dagsferðirnar innifela akstur og verð per manneskju er 18.900 kr., en aukabúnaður kostar 2.500 kr.",
      "Vilt þú bóka sæti? Ferðinni er aflýst sökum veðurs ef þarf.",
    ].join("\n"),
  },
  {
    id: "shop",
    label: { is: "Vefverslun", en: "Shop" },
    scope: "product",
    langMode: "auto",
    names: [{ name: "Hraun", pattern: "sterkt-hk-0" }],
    facts: "",
    text: [
      "Velkomin í Netverslunina Sýnidæmi! Skrunaðu niður til að skoða nýtt pricing og einfalt onboarding fyrir Hraun.",
      "Allar sendingar frá Hraun eru afgreiddar daglega og þú færð staðfestingu á tölvupóstfangið þitt.",
    ].join("\n"),
  },
  {
    id: "clinic",
    label: { is: "Heilsugæsla", en: "Clinic" },
    scope: "all",
    langMode: "auto",
    names: [{ name: "Heilsa", pattern: "veikt-kvk-a" }],
    facts: [
      "Heilsugæslan Sýnidæmi",
      "Móttaka er opin virka daga kl. 08:00 til 16:00.",
    ].join("\n"),
    text: [
      "Tímabókun hjá nýju Heilsa er opin alla virka daga kl. 08.00-16.00 hjá Heilsugæslunni Sýnidæmi.",
      "Vinsamlegast hafðu samband ef þú þarft endurnýjun á lyfseðli og við svörum eins fljótt og auðið er.",
      "Please call reception directly if you need urgent medical help.",
      "Virðingarfyllst, starfsfólkið.",
    ].join("\n"),
  },
  {
    id: "declension",
    label: { is: "Nafnabeyging", en: "Declension" },
    scope: "all",
    langMode: "auto",
    names: [
      { name: "Vaki", pattern: "veikt-kk-i" },
      { name: "Saga", pattern: "veikt-kvk-a" },
      { name: "Hraun", pattern: "sterkt-hk-0" },
      { name: "Ólafur", pattern: "sterkt-kk-ur" },
    ],
    facts: "",
    text: [
      "Kveðja frá nýja Vaki og takk fyrir að prófa Vöku.",
      "Ferðin með Saga hefst við Hraun en við förum síðar til Hrauni.",
      "Hafðu samband við íslenska Ólafur og spyrðu um Ólafi á morgun.",
      "Við Vaki svörum spurningum saman.",
    ].join("\n"),
  },
  {
    id: "clean",
    label: { is: "Hreinn texti", en: "Clean text" },
    scope: "product",
    langMode: "auto",
    names: [
      { name: "Vaki", pattern: "veikt-kk-i" },
      { name: "Hraun", pattern: "sterkt-hk-0" },
    ],
    facts: [
      "Gistihúsið Sýnidæmi",
      "Tveggja manna herbergi kostar 24.900 kr. á nótt.",
      "Innritun er kl. 15:00 og útritun kl. 11:00.",
    ].join("\n"),
    text: [
      "Góðan daginn. Tveggja manna herbergi hjá Gistihúsinu Sýnidæmi kostar 24.900 kr. á nótt.",
      "Innritun er kl. 15.00 og útritun kl. 11.00.",
      "Takk fyrir að prófa Vaka og senda okkur línu frá Hrauni. Hafðu samband ef eitthvað er.",
    ].join("\n"),
  },
];

const CATEGORY_ORDER = ["all", "style", "declension", "language", "numbers"];
const SEVERITY_ORDER = { error: 0, warning: 1 };
const CAT_SORT = { style: 0, declension: 1, language: 2, numbers: 3 };

const state = {
  bundle: null,
  uiLang: "is",
  scope: "all",
  langMode: "auto",
  activeFilter: "all",
  activePresetId: null,
  selectedFindingId: null,
  names: [{ name: "Vaki", pattern: "veikt-kk-i" }],
  findings: [],
  detected: { lang: "unknown", score: { is: 0, da: 0, en: 0 } },
  untracedCount: null,
  autoFixPreview: null,
  lastFix: null,
  copyTimer: null,
  debounceTimer: null,
};

const dom = {
  browserPillText: document.getElementById("browserPillText"),
  ruleCountPill: document.getElementById("ruleCountPill"),
  uiLangToggle: document.getElementById("uiLangToggle"),
  presetsSection: document.getElementById("presetsSection"),
  paneLeft: document.getElementById("paneLeft"),
  paneRight: document.getElementById("paneRight"),
  footerText: document.getElementById("footerText"),
  loadError: document.getElementById("loadError"),
  presetsLabel: document.getElementById("presetsLabel"),
  presetsList: document.getElementById("presetsList"),
  editorTitle: document.getElementById("editorTitle"),
  textStats: document.getElementById("textStats"),
  clearBtn: document.getElementById("clearBtn"),
  editorInput: document.getElementById("editorInput"),
  previewTitle: document.getElementById("previewTitle"),
  legendError: document.getElementById("legendError"),
  legendWarning: document.getElementById("legendWarning"),
  highlightedPreview: document.getElementById("highlightedPreview"),
  previewHint: document.getElementById("previewHint"),
  optionsTitle: document.getElementById("optionsTitle"),
  optionsSummaryMeta: document.getElementById("optionsSummaryMeta"),
  scopeLabel: document.getElementById("scopeLabel"),
  scopeToggle: document.getElementById("scopeToggle"),
  scopeAllBtn: document.getElementById("scopeAllBtn"),
  scopeProductBtn: document.getElementById("scopeProductBtn"),
  langModeLabel: document.getElementById("langModeLabel"),
  langModeToggle: document.getElementById("langModeToggle"),
  langAutoBtn: document.getElementById("langAutoBtn"),
  langIsBtn: document.getElementById("langIsBtn"),
  langEnBtn: document.getElementById("langEnBtn"),
  langAllBtn: document.getElementById("langAllBtn"),
  namesLabel: document.getElementById("namesLabel"),
  namesHint: document.getElementById("namesHint"),
  namesChips: document.getElementById("namesChips"),
  addNameForm: document.getElementById("addNameForm"),
  nameInput: document.getElementById("nameInput"),
  patternSelect: document.getElementById("patternSelect"),
  addNameBtn: document.getElementById("addNameBtn"),
  customFormsRow: document.getElementById("customFormsRow"),
  customFormsInput: document.getElementById("customFormsInput"),
  nameFormFeedback: document.getElementById("nameFormFeedback"),
  factsLabel: document.getElementById("factsLabel"),
  clearFactsBtn: document.getElementById("clearFactsBtn"),
  factsInput: document.getElementById("factsInput"),
  factsHint: document.getElementById("factsHint"),
  metricLangLabel: document.getElementById("metricLangLabel"),
  metricLang: document.getElementById("metricLang"),
  metricErrorsCard: document.getElementById("metricErrorsCard"),
  metricErrorsLabel: document.getElementById("metricErrorsLabel"),
  metricErrors: document.getElementById("metricErrors"),
  metricWarningsCard: document.getElementById("metricWarningsCard"),
  metricWarningsLabel: document.getElementById("metricWarningsLabel"),
  metricWarnings: document.getElementById("metricWarnings"),
  metricNumbersCard: document.getElementById("metricNumbersCard"),
  metricNumbersLabel: document.getElementById("metricNumbersLabel"),
  metricNumbers: document.getElementById("metricNumbers"),
  autoFixBtn: document.getElementById("autoFixBtn"),
  copyBtn: document.getElementById("copyBtn"),
  copyBtnText: document.getElementById("copyBtnText"),
  fixBanner: document.getElementById("fixBanner"),
  fixBannerTitle: document.getElementById("fixBannerTitle"),
  undoFixBtn: document.getElementById("undoFixBtn"),
  fixDiffList: document.getElementById("fixDiffList"),
  filterBar: document.getElementById("filterBar"),
  findingsList: document.getElementById("findingsList"),
};

function t() {
  return I18N[state.uiLang];
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") {
      node.className = value;
    } else if (key === "dataset") {
      for (const [dk, dv] of Object.entries(value)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children) {
    if (child === undefined || child === null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function offsetFromLineCol(lineStarts, line, column, maxLen) {
  const base = lineStarts[line - 1] ?? 0;
  return Math.max(0, Math.min(maxLen, base + Math.max(0, column - 1)));
}

function activeStyleConfig() {
  if (!state.bundle) return { rules: [], scope: state.scope };
  if (state.langMode === "is") return { rules: state.bundle.is, scope: state.scope };
  if (state.langMode === "en") return { rules: state.bundle.en, scope: state.scope };
  if (state.langMode === "all") return { rules: [...state.bundle.is, ...state.bundle.en], scope: state.scope };
  return { rules: [...state.bundle.is, ...state.bundle.en], scope: state.scope, lang: "auto" };
}

function activeDeclensionConfig() {
  if (!state.bundle) return null;
  if (state.langMode === "en" || state.names.length === 0) return null;
  return {
    names: state.names,
    governors: state.bundle.governors,
    modifiers: state.bundle.modifiers,
  };
}

function diffTokenSlice(a, b) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;

  const midA = a.slice(pre, a.length - suf);
  const midB = b.slice(pre, b.length - suf);
  const m = midA.length;
  const n = midB.length;
  if (m === 0 && n === 0) return [];
  if (m * n > 250000) return null;

  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const changes = [];
  let i = 0;
  let j = 0;
  let delBuf = [];
  let insBuf = [];

  const flush = () => {
    if (delBuf.length || insBuf.length) {
      const from = delBuf.join("").trim();
      const to = insBuf.join("").trim();
      if (from || to) changes.push({ from, to });
      delBuf = [];
      insBuf = [];
    }
  };

  while (i < m && j < n) {
    if (midA[i] === midB[j]) {
      const isJoinSpace =
        /^[ \t]+$/.test(midA[i]) &&
        (delBuf.length > 0 || insBuf.length > 0) &&
        i + 1 < m &&
        j + 1 < n &&
        midA[i + 1] !== midB[j + 1];
      if (isJoinSpace) {
        delBuf.push(midA[i]);
        insBuf.push(midB[j]);
      } else {
        flush();
      }
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      delBuf.push(midA[i++]);
    } else {
      insBuf.push(midB[j++]);
    }
  }
  while (i < m) delBuf.push(midA[i++]);
  while (j < n) insBuf.push(midB[j++]);
  flush();
  return changes;
}

function diffReplacements(before, after) {
  if (before === after) return [];
  const tokRe = /[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu;
  const a = before.match(tokRe) ?? [];
  const b = after.match(tokRe) ?? [];
  const direct = diffTokenSlice(a, b);
  if (direct !== null) return direct;

  // Fallback for very long multi-line texts: diff matching lines individually.
  const linesA = before.split("\n");
  const linesB = after.split("\n");
  if (linesA.length === linesB.length) {
    const out = [];
    for (let k = 0; k < linesA.length; k++) {
      if (linesA[k] === linesB[k]) continue;
      const la = linesA[k].match(tokRe) ?? [];
      const lb = linesB[k].match(tokRe) ?? [];
      const lineDiff = diffTokenSlice(la, lb);
      if (lineDiff) out.push(...lineDiff);
      else out.push({ from: linesA[k].trim().slice(0, 40), to: linesB[k].trim().slice(0, 40) });
    }
    return out;
  }
  return [];
}

function computeAutoFix(text) {
  if (!state.bundle || !text) {
    return { fixedText: text, changed: false, styleChanges: [], declChanges: [] };
  }
  const styleOpts = activeStyleConfig();
  const afterStyle = rewriteStyle(text, styleOpts);
  const styleChanges = diffReplacements(text, afterStyle);

  const declOpts = activeDeclensionConfig();
  let afterDecl = afterStyle;
  let declChanges = [];
  if (declOpts) {
    const fixableDecl = checkDeclension(afterStyle, declOpts).filter(
      (h) => h.level === "error" && h.expected.length === 1,
    );
    afterDecl = fixDeclension(afterStyle, declOpts);
    declChanges = fixableDecl.map((h) => ({ from: h.found, to: h.expected[0] }));
  }

  return {
    fixedText: afterDecl,
    changed: afterDecl !== text,
    styleChanges,
    declChanges,
  };
}

function formatDeclensionWhy(hit) {
  if (state.uiLang === "is") return hit.message;
  if (!hit.governor) {
    return `"${hit.found}" is not a valid inflected form here. Use "${hit.expected.join('" or "')}".`;
  }
  const phrase = hit.modifier ? `${hit.governor} ${hit.modifier} ${hit.found}` : `${hit.governor} ${hit.found}`;
  const casesText = hit.cases.map((c) => CASE_NAMES_EN[c] ?? CASE_NAMES[c] ?? c).join(" or ");
  let note = "";
  if (hit.level === "warning") {
    const m = hit.message.match(/\(athugaðu:\s*(.+)\)$/);
    if (m) note = ` (note: ${m[1]})`;
  }
  return `"${phrase}": "${hit.governor}" governs the ${casesText}, so use "${hit.expected.join('" or "')}"${note}.`;
}

function runAnalysis() {
  const text = dom.editorInput.value;
  const facts = dom.factsInput.value;
  updateTextStats(text);

  if (!state.bundle) {
    state.findings = [];
    state.detected = { lang: "unknown", score: { is: 0, da: 0, en: 0 } };
    state.untracedCount = null;
    state.autoFixPreview = null;
    renderAllResults();
    return;
  }

  const trimmed = text.trim();
  const detected = trimmed ? detectLanguage(text) : { lang: "unknown", score: { is: 0, da: 0, en: 0 } };
  state.detected = detected;

  const findings = [];
  const lineStarts = buildLineStarts(text);

  if (trimmed) {
    // 1. Style checks
    const styleOpts = activeStyleConfig();
    const styleHits = checkStyle(text, styleOpts);
    for (const h of styleHits) {
      const start = offsetFromLineCol(lineStarts, h.line, h.column, text.length);
      const end = Math.min(text.length, start + h.match.length);
      findings.push({
        category: "style",
        severity: h.severity === "warning" || h.severity === "warn" ? "warning" : "error",
        code: h.rule,
        line: h.line,
        column: h.column,
        start,
        end,
        match: h.match,
        why: h.why,
        suggest: h.suggest || "",
      });
    }

    // 2. Declension checks
    const declOpts = activeDeclensionConfig();
    if (declOpts) {
      const declHits = checkDeclension(text, declOpts);
      for (const h of declHits) {
        const start = h.index;
        const end = Math.min(text.length, start + h.found.length);
        const code = h.governor
          ? h.modifier
            ? `${h.governor} ${h.modifier}`
            : h.governor
          : t().wrongFormCode;
        findings.push({
          category: "declension",
          severity: h.level === "warning" ? "warning" : "error",
          code,
          line: h.line,
          column: h.column,
          start,
          end,
          match: h.found,
          why: formatDeclensionWhy(h),
          suggest: h.expected.join(" / "),
          rawDeclHit: h,
        });
      }
    }

    // 3. Foreign sentence checks
    let expectedLang = null;
    if (state.langMode === "is") expectedLang = "is";
    else if (state.langMode === "en") expectedLang = "en";
    else if (state.langMode === "auto" && detected.lang !== "unknown") expectedLang = detected.lang;

    if (expectedLang) {
      const foreign = foreignSentences(text, expectedLang);
      let cursor = 0;
      for (const f of foreign) {
        let idx = text.indexOf(f.sentence, cursor);
        if (idx === -1) idx = text.indexOf(f.sentence);
        if (idx === -1) continue;
        cursor = idx + f.sentence.length;
        const pos = lineCol(text, idx);
        findings.push({
          category: "language",
          severity: "warning",
          code: t().langMixCode,
          line: pos.line,
          column: pos.column,
          start: idx,
          end: Math.min(text.length, idx + f.sentence.length),
          match: f.sentence,
          why: t().langMixWhy(f.lang, expectedLang),
          suggest: t().langMixSuggest(expectedLang),
          rawForeign: { lang: f.lang, expectedLang },
        });
      }
    }

    // 4. Number / clock / date tracing against optional facts
    if (facts.trim().length > 0) {
      const untraced = untracedNumbers(text, [facts]);
      state.untracedCount = untraced.length;
      for (const u of untraced) {
        const pos = lineCol(text, u.index);
        findings.push({
          category: "numbers",
          severity: "error",
          code: t().untracedCode,
          line: pos.line,
          column: pos.column,
          start: u.index,
          end: Math.min(text.length, u.index + u.raw.length),
          match: u.raw,
          why: t().untracedWhy(u.raw, u.value),
          suggest: t().untracedSuggest,
          rawNumber: u,
        });
      }
    } else {
      state.untracedCount = null;
    }
  } else {
    state.untracedCount = facts.trim().length > 0 ? 0 : null;
  }

  findings.sort(
    (a, b) =>
      a.start - b.start ||
      a.end - b.end ||
      (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) ||
      (CAT_SORT[a.category] ?? 9) - (CAT_SORT[b.category] ?? 9),
  );

  findings.forEach((f, idx) => {
    f.id = `f-${idx}`;
  });

  state.findings = findings;
  if (!findings.some((f) => f.id === state.selectedFindingId)) {
    state.selectedFindingId = null;
  }
  state.autoFixPreview = computeAutoFix(text);

  renderAllResults();
}

function updateTextStats(text) {
  const words = text.trim() ? (text.trim().match(/\S+/g) ?? []).length : 0;
  dom.textStats.textContent = t().textStats(words, text.length);
}

function visibleFindings() {
  if (state.activeFilter === "all") return state.findings;
  return state.findings.filter((f) => f.category === state.activeFilter);
}

function renderHighlightedPreview() {
  const text = dom.editorInput.value;
  dom.highlightedPreview.replaceChildren();

  if (!text) {
    dom.highlightedPreview.append(el("span", { className: "preview-empty" }, t().previewEmpty));
    return;
  }

  const list = visibleFindings().filter((f) => f.start >= 0 && f.end > f.start && f.end <= text.length);
  if (list.length === 0) {
    dom.highlightedPreview.append(document.createTextNode(text));
    return;
  }

  const pointSet = new Set([0, text.length]);
  for (const f of list) {
    pointSet.add(f.start);
    pointSet.add(f.end);
  }
  const points = [...pointSet].sort((a, b) => a - b);
  const frag = document.createDocumentFragment();

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;
    const chunk = text.slice(a, b);
    const covering = list.filter((f) => f.start <= a && f.end >= b);

    if (covering.length === 0) {
      frag.append(document.createTextNode(chunk));
      continue;
    }

    // Prefer the narrowest (most specific) finding when spans overlap, then errors over warnings.
    covering.sort(
      (x, y) =>
        x.end - x.start - (y.end - y.start) ||
        (SEVERITY_ORDER[x.severity] ?? 9) - (SEVERITY_ORDER[y.severity] ?? 9) ||
        x.start - y.start,
    );
    const primary = covering[0];
    const hasError = covering.some((f) => f.severity === "error");
    const isSelected = state.selectedFindingId !== null && covering.some((f) => f.id === state.selectedFindingId);

    const mark = el(
      "mark",
      {
        className: `hl ${hasError ? "hl-error" : "hl-warning"}${isSelected ? " hl-active" : ""}`,
        tabindex: "0",
        role: "button",
        title: `${t().severity[primary.severity]}: ${primary.why}`,
        "aria-label": `${t().severity[primary.severity]} (${primary.code}): ${chunk}`,
        dataset: {
          findingId: primary.id,
          findingIds: covering.map((f) => f.id).join(","),
        },
        onClick: () => selectFinding(primary.id, { scrollCard: true, scrollPreview: false }),
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectFinding(primary.id, { scrollCard: true, scrollPreview: false });
          }
        },
      },
      chunk,
    );
    frag.append(mark);
  }

  dom.highlightedPreview.append(frag);
}

function renderSummaryStrip() {
  const hasText = dom.editorInput.value.trim().length > 0;
  const errors = state.findings.filter((f) => f.severity === "error").length;
  const warnings = state.findings.filter((f) => f.severity === "warning").length;

  dom.metricLang.textContent = hasText ? t().languages[state.detected.lang] ?? t().languages.unknown : "-";
  dom.metricErrors.textContent = String(errors);
  dom.metricWarnings.textContent = String(warnings);
  dom.metricNumbers.textContent = state.untracedCount === null ? "-" : String(state.untracedCount);

  dom.metricErrorsCard.className = "metric-card" + (errors > 0 ? " is-error" : hasText && warnings === 0 ? " is-clean" : "");
  dom.metricWarningsCard.className = "metric-card" + (warnings > 0 ? " is-warning" : "");
  dom.metricNumbersCard.className =
    "metric-card" +
    (state.untracedCount === null
      ? ""
      : state.untracedCount > 0
        ? " is-error"
        : hasText
          ? " is-clean"
          : "");
}

function renderActionBar() {
  const preview = state.autoFixPreview;
  const fixCount = preview ? preview.styleChanges.length + preview.declChanges.length : 0;
  const canFix = Boolean(preview && preview.changed);

  dom.autoFixBtn.disabled = !canFix;
  const children = [el("span", {}, t().autoFixBtn)];
  if (canFix && fixCount > 0) {
    children.push(el("span", { className: "btn-badge" }, String(fixCount)));
  }
  dom.autoFixBtn.replaceChildren(...children);
  dom.copyBtn.disabled = dom.editorInput.value.length === 0;
}

function renderFixBanner() {
  const last = state.lastFix;
  if (!last) {
    dom.fixBanner.classList.add("is-hidden");
    dom.fixDiffList.replaceChildren();
    return;
  }
  const allChanges = [...last.styleChanges, ...last.declChanges];
  const total = Math.max(1, allChanges.length);
  dom.fixBannerTitle.textContent = t().fixSummary(total, last.styleChanges.length, last.declChanges.length);
  dom.undoFixBtn.textContent = t().undoBtn;
  dom.fixDiffList.replaceChildren();

  const shown = allChanges.slice(0, 6);
  for (const ch of shown) {
    if (ch.from && !ch.to) {
      dom.fixDiffList.append(
        el(
          "span",
          { className: "fix-diff-pill" },
          el("span", { className: "fix-diff-from" }, ch.from),
          el("span", { className: "fix-diff-removed" }, t().fixRemoved),
        ),
      );
    } else if (!ch.from && ch.to) {
      dom.fixDiffList.append(
        el(
          "span",
          { className: "fix-diff-pill" },
          el("span", { className: "fix-diff-to" }, `+${ch.to}`),
        ),
      );
    } else {
      dom.fixDiffList.append(
        el(
          "span",
          { className: "fix-diff-pill" },
          el("span", { className: "fix-diff-from" }, ch.from),
          el("span", { className: "fix-diff-arrow", "aria-hidden": "true" }, "->"),
          el("span", { className: "fix-diff-to" }, ch.to),
        ),
      );
    }
  }
  if (allChanges.length > shown.length) {
    dom.fixDiffList.append(
      el("span", { className: "fix-diff-pill" }, t().fixMore(allChanges.length - shown.length)),
    );
  }
  dom.fixBanner.classList.remove("is-hidden");
}

function renderFilterBar() {
  const counts = {
    all: state.findings.length,
    style: 0,
    declension: 0,
    language: 0,
    numbers: 0,
  };
  for (const f of state.findings) {
    if (counts[f.category] !== undefined) counts[f.category]++;
  }

  dom.filterBar.replaceChildren();
  for (const cat of CATEGORY_ORDER) {
    const active = state.activeFilter === cat;
    dom.filterBar.append(
      el(
        "button",
        {
          type: "button",
          role: "tab",
          className: `filter-pill${active ? " is-active" : ""}`,
          "aria-selected": active ? "true" : "false",
          dataset: { filter: cat },
          onClick: () => {
            state.activeFilter = cat;
            renderFilterBar();
            renderHighlightedPreview();
            renderFindingsList();
          },
        },
        el("span", {}, t().filters[cat]),
        el("span", { className: "filter-count" }, String(counts[cat])),
      ),
    );
  }
}

function renderFindingsList() {
  dom.findingsList.replaceChildren();
  const hasText = dom.editorInput.value.trim().length > 0;
  const list = visibleFindings();

  if (!hasText) {
    dom.findingsList.append(
      el(
        "div",
        { className: "empty-state" },
        el("span", { className: "empty-icon", "aria-hidden": "true" }, "i"),
        el("p", { className: "empty-title" }, t().emptyNoTextTitle),
        el("p", { className: "empty-sub" }, t().emptyNoTextSub),
      ),
    );
    return;
  }

  if (state.findings.length === 0) {
    dom.findingsList.append(
      el(
        "div",
        { className: "empty-state is-pass" },
        el("span", { className: "empty-icon", "aria-hidden": "true" }, "\u2713"),
        el("p", { className: "empty-title" }, t().emptyPassTitle),
        el("p", { className: "empty-sub" }, t().emptyPassSub),
      ),
    );
    return;
  }

  if (list.length === 0) {
    dom.findingsList.append(
      el(
        "div",
        { className: "empty-state" },
        el("span", { className: "empty-icon", "aria-hidden": "true" }, "0"),
        el("p", { className: "empty-title" }, t().emptyFilterTitle),
        el("p", { className: "empty-sub" }, t().emptyFilterSub),
      ),
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const f of list) {
    const isSelected = state.selectedFindingId === f.id;
    const card = el(
      "article",
      {
        className: `finding-card is-${f.severity}${isSelected ? " is-selected" : ""}`,
        tabindex: "0",
        dataset: { findingId: f.id },
        onClick: () => selectFinding(f.id, { scrollCard: false, scrollPreview: true }),
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectFinding(f.id, { scrollCard: false, scrollPreview: true });
          }
        },
      },
      el(
        "div",
        { className: "finding-top" },
        el(
          "div",
          { className: "finding-badges" },
          el("span", { className: `sev-pill sev-${f.severity}` }, t().severity[f.severity]),
          el("span", { className: "cat-pill" }, t().categories[f.category]),
          el("span", { className: "rule-id" }, f.code),
        ),
        el("span", { className: "finding-pos", title: t().lineColTitle(f.line, f.column) }, `${f.line}:${f.column}`),
      ),
      el("code", { className: "finding-snippet" }, f.match),
      el("p", { className: "finding-why" }, f.why),
      f.suggest
        ? el(
            "div",
            { className: "finding-suggest" },
            el("span", { className: "finding-suggest-label" }, t().suggestLabel),
            el("span", { className: "finding-suggest-value" }, f.suggest),
          )
        : null,
    );
    frag.append(card);
  }
  dom.findingsList.append(frag);
}

function selectFinding(findingId, { scrollCard = false, scrollPreview = false } = {}) {
  state.selectedFindingId = findingId;
  let filterReset = false;
  if (state.activeFilter !== "all" && !visibleFindings().some((f) => f.id === findingId)) {
    state.activeFilter = "all";
    filterReset = true;
    renderFilterBar();
    renderHighlightedPreview();
    renderFindingsList();
  }

  if (!filterReset) {
    for (const card of dom.findingsList.querySelectorAll("[data-finding-id]")) {
      card.classList.toggle("is-selected", card.dataset.findingId === findingId);
    }
    for (const mark of dom.highlightedPreview.querySelectorAll("mark[data-finding-ids]")) {
      const ids = (mark.dataset.findingIds || "").split(",");
      mark.classList.toggle("hl-active", ids.includes(findingId));
    }
  }

  if (scrollCard) {
    const card = dom.findingsList.querySelector(`[data-finding-id="${findingId}"]`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      card.focus({ preventScroll: true });
    }
  }
  if (scrollPreview) {
    const marks = dom.highlightedPreview.querySelectorAll("mark[data-finding-ids]");
    for (const m of marks) {
      const ids = (m.dataset.findingIds || "").split(",");
      if (ids.includes(findingId)) {
        m.scrollIntoView({ behavior: "smooth", block: "nearest" });
        break;
      }
    }
  }
}

function renderOptionsSummaryMeta() {
  dom.optionsSummaryMeta.replaceChildren();
  const scopeText = state.scope === "product" ? t().scopeProduct : t().scopeAll;
  dom.optionsSummaryMeta.append(
    el("span", { className: "summary-chip" }, scopeText),
    el("span", { className: "summary-chip" }, t().summaryNames(state.names.length)),
  );
  if (dom.factsInput.value.trim().length > 0) {
    dom.optionsSummaryMeta.append(el("span", { className: "summary-chip" }, t().summaryFactsOn));
  }
}

function renderAllResults() {
  renderSummaryStrip();
  renderActionBar();
  renderFixBanner();
  renderFilterBar();
  renderHighlightedPreview();
  renderFindingsList();
  renderOptionsSummaryMeta();
}

function renderPresets() {
  dom.presetsList.replaceChildren();
  for (const preset of PRESETS) {
    const active = state.activePresetId === preset.id;
    dom.presetsList.append(
      el(
        "button",
        {
          type: "button",
          className: `preset-btn${active ? " is-active" : ""}`,
          "aria-pressed": active ? "true" : "false",
          dataset: { presetId: preset.id },
          onClick: () => applyPreset(preset.id),
        },
        preset.label[state.uiLang],
      ),
    );
  }
}

function renderNamesChips() {
  dom.namesChips.replaceChildren();
  if (state.names.length === 0) {
    dom.namesChips.append(el("span", { className: "chips-empty" }, t().namesEmpty));
    return;
  }
  for (let idx = 0; idx < state.names.length; idx++) {
    const entry = state.names[idx];
    let formsLabel = "";
    try {
      const f = formsOf(entry);
      formsLabel = `${f.nf}, ${f.þf}, ${f.þgf}, ${f.ef}`;
    } catch {
      formsLabel = entry.name;
    }
    const tag = entry.forms ? t().customFormsTag : entry.pattern;
    dom.namesChips.append(
      el(
        "span",
        { className: "name-chip", title: formsLabel },
        el("span", { className: "name-chip-main" }, entry.name),
        el("span", { className: "name-chip-pattern" }, `(${tag})`),
        el(
          "button",
          {
            type: "button",
            className: "name-chip-remove",
            "aria-label": t().removeNameAria(entry.name),
            onClick: () => {
              state.names.splice(idx, 1);
              state.activePresetId = null;
              renderPresets();
              renderNamesChips();
              runAnalysis();
            },
          },
          "\u00d7",
        ),
      ),
    );
  }
}

function populatePatternSelect() {
  const prev = dom.patternSelect.value || "veikt-kk-i";
  dom.patternSelect.replaceChildren();
  for (const [key, meta] of Object.entries(PATTERNS)) {
    const label = state.uiLang === "is" ? `${meta.label} (${key})` : `${meta.description} (${key})`;
    dom.patternSelect.append(el("option", { value: key }, label));
  }
  dom.patternSelect.append(el("option", { value: "custom" }, t().customFormsOption));
  dom.patternSelect.value = prev;
  updateCustomFormsVisibility();
}

function updateCustomFormsVisibility() {
  const isCustom = dom.patternSelect.value === "custom";
  dom.customFormsRow.classList.toggle("is-hidden", !isCustom);
  updateNameFormPreview();
}

function parseNameEntryFromForm() {
  const rawName = dom.nameInput.value.trim();
  const pattern = dom.patternSelect.value;

  if (pattern === "custom") {
    const parts = dom.customFormsInput.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length !== 4) {
      return { ok: false, error: t().customFormsError };
    }
    const forms = { nf: parts[0], þf: parts[1], þgf: parts[2], ef: parts[3] };
    const name = rawName || forms.nf;
    const computed = formsOf({ name, forms });
    return { ok: true, entry: { name, forms: computed }, computed };
  }

  if (!rawName) {
    return { ok: false, error: t().nameRequiredError };
  }
  try {
    const computed = formsOf({ name: rawName, pattern });
    return { ok: true, entry: { name: rawName, pattern }, computed };
  } catch (err) {
    if (state.uiLang === "is") {
      const suffixMatch = String(err.message || "").match(/must end in ([^.]+)/i);
      if (suffixMatch) {
        return { ok: false, error: t().patternSuffixError(rawName, suffixMatch[1]) };
      }
      return { ok: false, error: t().patternInvalidError(rawName) };
    }
    return { ok: false, error: err.message };
  }
}

function updateNameFormPreview() {
  const rawName = dom.nameInput.value.trim();
  const rawCustom = dom.customFormsInput.value.trim();
  const isCustom = dom.patternSelect.value === "custom";

  if ((!isCustom && !rawName) || (isCustom && !rawCustom)) {
    dom.nameFormFeedback.textContent = "";
    dom.nameFormFeedback.className = "form-feedback";
    return;
  }

  const parsed = parseNameEntryFromForm();
  if (parsed.ok) {
    const f = parsed.computed;
    dom.nameFormFeedback.textContent = `nf: ${f.nf} · þf: ${f.þf} · þgf: ${f.þgf} · ef: ${f.ef}`;
    dom.nameFormFeedback.className = "form-feedback is-ok";
  } else {
    dom.nameFormFeedback.textContent = parsed.error;
    dom.nameFormFeedback.className = "form-feedback is-error";
  }
}

function syncToggleGroup(container, attrName, activeVal) {
  for (const btn of container.querySelectorAll("button")) {
    const isActive = btn.dataset[attrName] === activeVal;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
  }
}

function applyPreset(presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  state.activePresetId = preset.id;
  state.scope = preset.scope;
  state.langMode = preset.langMode;
  state.activeFilter = "all";
  state.selectedFindingId = null;
  state.lastFix = null;
  state.names = preset.names.map((n) => (n.forms ? { name: n.name, forms: { ...n.forms } } : { ...n }));

  dom.editorInput.value = preset.text;
  dom.factsInput.value = preset.facts;

  syncToggleGroup(dom.scopeToggle, "scope", state.scope);
  syncToggleGroup(dom.langModeToggle, "langMode", state.langMode);
  renderPresets();
  renderNamesChips();
  runAnalysis();
}

function applyUiLanguage(lang) {
  state.uiLang = lang === "en" ? "en" : "is";
  document.documentElement.lang = state.uiLang;
  document.title = t().pageTitle;

  syncToggleGroup(dom.uiLangToggle, "uiLang", state.uiLang);

  dom.browserPillText.textContent = t().browserPill;
  dom.ruleCountPill.textContent = t().ruleCount(state.bundle ? state.bundle.counts.is : 0);
  dom.presetsLabel.textContent = t().presetsLabel;
  dom.editorTitle.textContent = t().editorTitle;
  dom.editorInput.placeholder = t().editorPlaceholder;
  dom.clearBtn.textContent = t().clear;
  dom.previewTitle.textContent = t().previewTitle;
  dom.legendError.textContent = t().legendError;
  dom.legendWarning.textContent = t().legendWarning;
  dom.previewHint.textContent = t().previewHint;
  dom.optionsTitle.textContent = t().optionsTitle;
  dom.scopeLabel.textContent = t().scopeLabel;
  dom.scopeAllBtn.textContent = t().scopeAll;
  dom.scopeProductBtn.textContent = t().scopeProduct;
  dom.langModeLabel.textContent = t().langModeLabel;
  dom.langAutoBtn.textContent = t().langAuto;
  dom.langIsBtn.textContent = t().langIs;
  dom.langEnBtn.textContent = t().langEn;
  dom.langAllBtn.textContent = t().langAll;
  dom.namesLabel.textContent = t().namesLabel;
  dom.namesHint.textContent = t().namesHint;
  dom.nameInput.placeholder = t().namePlaceholder;
  dom.customFormsInput.placeholder = t().customFormsPlaceholder;
  dom.addNameBtn.textContent = t().addNameBtn;
  dom.factsLabel.textContent = t().factsLabel;
  dom.clearFactsBtn.textContent = t().clear;
  dom.factsInput.placeholder = t().factsPlaceholder;
  dom.factsHint.textContent = t().factsHint;
  dom.metricLangLabel.textContent = t().metricLangLabel;
  dom.metricErrorsLabel.textContent = t().metricErrorsLabel;
  dom.metricWarningsLabel.textContent = t().metricWarningsLabel;
  dom.metricNumbersLabel.textContent = t().metricNumbersLabel;
  dom.copyBtnText.textContent = t().copyBtn;
  dom.undoFixBtn.textContent = t().undoBtn;
  dom.footerText.textContent = t().footerText;
  dom.uiLangToggle.setAttribute("aria-label", t().ariaUiLang);
  dom.presetsSection.setAttribute("aria-label", t().ariaPresets);
  dom.paneLeft.setAttribute("aria-label", t().ariaPaneLeft);
  dom.paneRight.setAttribute("aria-label", t().ariaPaneRight);
  dom.patternSelect.setAttribute("aria-label", t().ariaPatternSelect);

  if (!dom.loadError.classList.contains("is-hidden")) {
    dom.loadError.textContent = t().loadError;
  }

  populatePatternSelect();
  updateNameFormPreview();
  renderPresets();
  renderNamesChips();
  runAnalysis();
}

function scheduleAnalysis() {
  if (state.debounceTimer !== null) clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    state.debounceTimer = null;
    runAnalysis();
  }, 60);
}

function fallbackExecCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.left = "-9999px";
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = Boolean(document.execCommand("copy"));
  } catch {
    ok = false;
  } finally {
    ta.remove();
  }
  return ok;
}

async function copyEditorText() {
  const text = dom.editorInput.value;
  if (!text) return;
  let copied = false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = fallbackExecCopy(text);
    }
  } else {
    copied = fallbackExecCopy(text);
  }
  dom.copyBtnText.textContent = copied ? t().copiedBtn : t().copyFailedBtn;
  if (state.copyTimer !== null) clearTimeout(state.copyTimer);
  state.copyTimer = setTimeout(() => {
    state.copyTimer = null;
    dom.copyBtnText.textContent = t().copyBtn;
  }, 1800);
}

function wireEvents() {
  dom.uiLangToggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-ui-lang]");
    if (!btn) return;
    applyUiLanguage(btn.dataset.uiLang);
  });

  dom.editorInput.addEventListener("input", () => {
    state.activePresetId = null;
    state.lastFix = null;
    renderPresets();
    scheduleAnalysis();
  });

  dom.factsInput.addEventListener("input", () => {
    state.activePresetId = null;
    renderPresets();
    scheduleAnalysis();
  });

  dom.clearBtn.addEventListener("click", () => {
    dom.editorInput.value = "";
    state.activePresetId = null;
    state.selectedFindingId = null;
    state.lastFix = null;
    renderPresets();
    runAnalysis();
    dom.editorInput.focus();
  });

  dom.clearFactsBtn.addEventListener("click", () => {
    dom.factsInput.value = "";
    state.activePresetId = null;
    renderPresets();
    runAnalysis();
  });

  dom.scopeToggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-scope]");
    if (!btn) return;
    state.scope = btn.dataset.scope;
    syncToggleGroup(dom.scopeToggle, "scope", state.scope);
    runAnalysis();
  });

  dom.langModeToggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-lang-mode]");
    if (!btn) return;
    state.langMode = btn.dataset.langMode;
    syncToggleGroup(dom.langModeToggle, "langMode", state.langMode);
    runAnalysis();
  });

  dom.patternSelect.addEventListener("change", updateCustomFormsVisibility);
  dom.nameInput.addEventListener("input", updateNameFormPreview);
  dom.customFormsInput.addEventListener("input", updateNameFormPreview);

  dom.addNameForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const parsed = parseNameEntryFromForm();
    if (!parsed.ok) {
      dom.nameFormFeedback.textContent = parsed.error;
      dom.nameFormFeedback.className = "form-feedback is-error";
      return;
    }
    const lower = parsed.entry.name.toLowerCase();
    const existingIdx = state.names.findIndex((n) => n.name.toLowerCase() === lower);
    if (existingIdx !== -1) {
      state.names[existingIdx] = parsed.entry;
    } else {
      state.names.push(parsed.entry);
    }
    dom.nameInput.value = "";
    dom.customFormsInput.value = "";
    dom.nameFormFeedback.textContent = "";
    dom.nameFormFeedback.className = "form-feedback";
    state.activePresetId = null;
    renderPresets();
    renderNamesChips();
    runAnalysis();
  });

  dom.autoFixBtn.addEventListener("click", () => {
    const before = dom.editorInput.value;
    const result = computeAutoFix(before);
    if (!result.changed) return;
    state.lastFix = {
      previousText: before,
      styleChanges: result.styleChanges,
      declChanges: result.declChanges,
    };
    dom.editorInput.value = result.fixedText;
    state.selectedFindingId = null;
    runAnalysis();
  });

  dom.undoFixBtn.addEventListener("click", () => {
    if (!state.lastFix) return;
    dom.editorInput.value = state.lastFix.previousText;
    state.lastFix = null;
    state.selectedFindingId = null;
    runAnalysis();
  });

  dom.copyBtn.addEventListener("click", () => {
    copyEditorText();
  });
}

async function init() {
  populatePatternSelect();
  renderPresets();
  renderNamesChips();
  wireEvents();

  try {
    const res = await fetch("./rules-bundle.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bundle = await res.json();
    state.bundle = bundle;
    dom.ruleCountPill.textContent = t().ruleCount(bundle.counts.is);
    applyPreset("guesthouse");
  } catch {
    dom.loadError.textContent = t().loadError;
    dom.loadError.classList.remove("is-hidden");
    renderAllResults();
  }
}

init();
