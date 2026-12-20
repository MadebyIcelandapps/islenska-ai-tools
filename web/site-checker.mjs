// Browser controller for the free .is Icelandic website checker.
// Runs 100% locally in the browser using the compiled Engine v2 bundle and site-check.mjs.

import { auditSiteHtml, fetchSiteHtml, validatePublicSiteUrl } from "./lib/site-check.mjs";
import { buildHeadIndex } from "./lib/declension-v2.mjs";
import { buildCountableIndex } from "./lib/numerals.mjs";

const SAMPLES = [
  {
    id: "blaber",
    domain: "gistihusid-blaber.is",
    labelIs: "Gistihús (villur + enskir hnappar)",
    labelEn: "Guesthouse (errors + English buttons)",
    brandNames: [{ name: "Bláber", forms: { nf: "Bláber", þf: "Bláber", þgf: "Bláberi", ef: "Blábers" } }],
    html: `<!doctype html>
<html lang="en">
<head>
  <title>Gistihúsið Bláber | Bókunar kerfi og herbergi</title>
  <meta name="description" content="Mig finnst gott að taka á móti gestum. Við bjóðum tvo nætur í miðbænum.">
</head>
<body>
  <nav><a href="#rooms">Herbergi</a><a href="#book">Book now</a><button>Contact us</button></nav>
  <h1>Velkomin hjá Bláber</h1>
  <p>Mig finnst þetta besta staðsetningin á svæðinu. Smelltu á tenglinum til að sjá opnunar tími móttökunnar.</p>
  <p>Þú getur bókað tvo nætur í gegnum bókunar kerfi okkar fyrir 24.900 kr. á nótt. Bókunin er gild. Það gildir í eina viku.</p>
</body>
</html>`,
  },
  {
    id: "loa",
    domain: "vefverslun-loa.is",
    labelIs: "Vefverslun (skipt orð + körfuhnappar)",
    labelEn: "Online shop (split compounds + cart UI)",
    brandNames: [{ name: "Lóa", forms: { nf: "Lóa", þf: "Lóu", þgf: "Lóu", ef: "Lóu" } }],
    html: `<!doctype html>
<html lang="en">
<head>
  <title>Vefverslunin Lóa | Net verslun</title>
  <meta name="description" content="Pantaðu vörur í net verslun hjá Lóa með hraðri sendingu.">
</head>
<body>
  <nav><a href="#shop">Shop now</a><button>Add to cart</button><a href="#checkout">Checkout</a></nav>
  <h1>Nýjar vörur í net verslun</h1>
  <p>Hjá Lóa færðu handgerðar ullarvörur. Opnunar tími verslunar er frá 10:00 til 17:00 virka daga.</p>
  <p>Við sendum pöntunina innan tvo daga og hægt er að greiða með greiðslu kort.</p>
</body>
</html>`,
  },
  {
    id: "nordurleid",
    domain: "ferdir-nordurleid.is",
    labelIs: "Ferðaþjónusta (beygingar og málfræði)",
    labelEn: "Tours (declension & syntax)",
    brandNames: [{ name: "Norðurleið", forms: { nf: "Norðurleið", þf: "Norðurleið", þgf: "Norðurleið", ef: "Norðurleiðar" } }],
    html: `<!doctype html>
<html lang="is">
<head>
  <title>Ferðafélagið Norðurleið</title>
  <meta name="description" content="Dagsferðir um Norðurland í litlum hópum.">
</head>
<body>
  <nav><a href="#tours">Ferðir</a><a href="#more">Learn more</a></nav>
  <h1>Norðurljósaferðir frá Akureyri</h1>
  <p>Mig langar að bjóða þér í ferð. Smelltu á tenglinum til að skoða brottfarartíma og bóka þrjú sæti.</p>
  <p>Hópurinn hittist hjá rútunni 15 mínútum fyrir brottför og ferðin kostar 14.900 kr.</p>
</body>
</html>`,
  },
  {
    id: "lind",
    domain: "heilsugaeslan-lind.is",
    labelIs: "Hrein síða (100/100 skýrt mál)",
    labelEn: "Clean site (100/100 plain Icelandic)",
    brandNames: [],
    html: `<!doctype html>
<html lang="is">
<head>
  <title>Heilsugæslan Lind</title>
  <meta name="description" content="Opnunartími, tímabókanir og upplýsingar fyrir skjólstæðinga.">
</head>
<body>
  <nav><a href="#timar">Tímabókanir</a><button>Bóka tíma</button></nav>
  <h1>Opnunartími og þjónusta</h1>
  <p>Vilt þú bóka tíma hjá heimilislækni eða hjúkrunarfræðingi? Móttakan er opin virka daga frá 08:00 til 16:00.</p>
  <p>Komugjald fyrir fullorðna er 700 kr. og börn yngri en 18 ára greiða ekkert komugjald.</p>
</body>
</html>`,
  },
];

const COPY = {
  is: {
    pageTitle: "Íslenska Vefskoðari: Skoðaðu íslenskuna á .is vefnum þínum",
    brandName: "Íslenska Vefskoðari",
    localBadge: "Keyrir í vafra · 0 gögn send út",
    textToolLink: "Textaskoðari",
    ariaLangToggle: "Tungumál viðmóts",
    ariaInputCard: "Inntak vefskoðara",
    ariaSectionFilters: "Hlutar síðu",
    ariaViewToggle: "Sýn",
    heroTitle: "Skoðaðu íslenskuna á vefsíðunni þinni",
    heroLead: "Finnur málfræðivillur, sundurskrifuð samsett orð, beygingarvillur, óþýdda enska hnappa og lesanleika beint í vafranum þínum.",
    tabSamples: "Dæmi af .is síðum",
    tabPaste: "Líma HTML eða texta",
    tabUrl: "Skoða .is slóð",
    samplesHint: "Veldu dæmi til að sjá hvernig skoðarinn metur titil, fyrirsagnir, hnappa og meginmál.",
    pasteDomainLabel: "Lén eða heiti síðu (valfrjálst)",
    pasteDomainPlaceholder: "t.d. fyrirtaeki.is",
    pasteBrandLabel: "Vörumerki til beygingar (valfrjálst)",
    pasteBrandPlaceholder: "t.d. Bláber:sterkt-hk-0",
    pasteHtmlLabel: "Frumkóði (HTML) eða texti af vefsíðu",
    pasteHtmlPlaceholder: "Límdu HTML (View Source) eða afritaðan texta af vefsíðunni hér...",
    urlPlaceholder: "fyrirtaeki.is",
    urlInputLabel: "Vefslóð (.is)",
    runPasteBtn: "Skoða síðu",
    clearPasteBtn: "Hreinsa",
    fetchUrlBtn: "Sækja og skoða",
    urlHint: "Vafrar leyfa aðeins beinan lestur á síðum sem opna fyrir CORS. Ef vefur lokar fyrir lestur í vafra geturðu keyrt skipunina hér fyrir neðan eða límt HTML beint inn.",
    presetsTitle: "Valkvæðir stílflokkar (slökkt sjálfgefið):",
    presetPlain: "Einfalt mál",
    presetCasual: "Styttar spurningar (Viltu)",
    presetNoHype: "Án auglýsingatals",
    statErrors: "Villur",
    statWarnings: "Viðvaranir",
    statWords: "Orð",
    statLix: "Ísl. LIX",
    copyFixed: "Afrita lagfærðan texta",
    copyJson: "Afrita skýrslu (JSON)",
    copyCli: "Afrita skipun",
    switchPaste: "Líma HTML",
    copied: "Afritað!",
    pageChecksHeading: "Grunnskoðun síðu",
    uiLeftoversHeading: "Óþýddir enskir hnappar og tenglar",
    viewFindings: "Athugasemdir",
    viewCompare: "Fyrir / eftir",
    allSections: "Allir hlutar",
    emptyFindings: "Engar hlutlægar íslenskuvillur fundust í þessum hluta.",
    beforeLabel: "Á vefnum núna",
    afterLabel: "Lagfærð íslenska",
    sevError: "Villa",
    sevWarning: "Viðvörun",
    catGrammar: "Málfræði",
    catStyle: "Stíll",
    catDeclension: "Beyging",
    catUi: "Viðmót",
    catOther: "Annað",
    footerNote: "Opinn MIT hugbúnaður. Allur lestur á vefsíðutexta fer fram staðbundið í vafranum án þess að texti fari til þriðja aðila.",
    corsFallback: (host) =>
      `Vafri mátti ekki lesa ${host} beint vegna öryggisstillinga vefsins (CORS). Keyrðu þessa skipun staðbundið eða límdu HTML síðunnar hér inn:`,
    verdictSub: (err, warn) =>
      err === 0 && warn === 0
        ? "Engar athugasemdir á sjálfgefnum reglum."
        : `${err} villur og ${warn} viðvaranir fundust á síðunni.`,
  },
  en: {
    pageTitle: "Icelandic Site Checker: Audit Icelandic copy on your .is website",
    brandName: "Icelandic Site Checker",
    localBadge: "100% in browser · 0 data sent",
    textToolLink: "Text checker",
    ariaLangToggle: "Interface language",
    ariaInputCard: "Site checker input",
    ariaSectionFilters: "Page sections",
    ariaViewToggle: "View mode",
    heroTitle: "Check the Icelandic on your website",
    heroLead: "Finds grammar mistakes, split compounds, declension errors, untranslated English buttons and readability right in your browser.",
    tabSamples: "Sample .is sites",
    tabPaste: "Paste HTML or text",
    tabUrl: "Check .is URL",
    samplesHint: "Pick a sample site to see how the checker audits title, headings, buttons and body copy.",
    pasteDomainLabel: "Domain or page name (optional)",
    pasteDomainPlaceholder: "e.g. company.is",
    pasteBrandLabel: "Brand name to decline (optional)",
    pasteBrandPlaceholder: "e.g. Bláber:sterkt-hk-0",
    pasteHtmlLabel: "Page HTML (View Source) or copied text",
    pasteHtmlPlaceholder: "Paste page HTML (View Source) or copied website text here...",
    urlPlaceholder: "company.is",
    urlInputLabel: "Website URL (.is)",
    runPasteBtn: "Audit page",
    clearPasteBtn: "Clear",
    fetchUrlBtn: "Fetch & audit",
    urlHint: "Browsers only allow direct reads on sites that enable CORS. If a site blocks browser reads, run the local CLI command below or paste the page HTML.",
    presetsTitle: "Optional tone presets (OFF by default):",
    presetPlain: "Plain Icelandic",
    presetCasual: "Casual contractions (Viltu)",
    presetNoHype: "No sales hype",
    statErrors: "Errors",
    statWarnings: "Warnings",
    statWords: "Words",
    statLix: "IS LIX",
    copyFixed: "Copy fixed copy",
    copyJson: "Copy report (JSON)",
    copyCli: "Copy command",
    switchPaste: "Paste HTML",
    copied: "Copied!",
    pageChecksHeading: "Page checks",
    uiLeftoversHeading: "Untranslated English buttons & links",
    viewFindings: "Findings",
    viewCompare: "Before / after",
    allSections: "All sections",
    emptyFindings: "No objective Icelandic errors found in this section.",
    beforeLabel: "Current page copy",
    afterLabel: "Fixed Icelandic",
    sevError: "Error",
    sevWarning: "Warning",
    catGrammar: "Grammar",
    catStyle: "Style",
    catDeclension: "Declension",
    catUi: "UI",
    catOther: "Other",
    footerNote: "Open MIT tool. Page text is checked locally in your browser without sending your copy to a third party.",
    corsFallback: (host) =>
      `Browser could not read ${host} directly due to site CORS settings. Run this local CLI command or paste the page HTML directly:`,
    verdictSub: (err, warn) =>
      err === 0 && warn === 0
        ? "Zero issues under default objective rules."
        : `${err} errors and ${warn} warnings found on this page.`,
  },
};

const state = {
  uiLang: "is",
  mode: "samples",
  activeSampleId: SAMPLES[0].id,
  activeSection: "all",
  activeView: "findings",
  presets: new Set(),
  bundle: null,
  resources: null,
  currentInput: { url: SAMPLES[0].domain, html: SAMPLES[0].html, brandNames: SAMPLES[0].brandNames },
  lastReport: null,
};

const $ = (id) => document.getElementById(id);

function showError(msg) {
  const el = $("scError");
  if (!msg) {
    el.textContent = "";
    el.classList.add("is-hidden");
    return;
  }
  el.textContent = msg;
  el.classList.remove("is-hidden");
}

const IS_CASE_TO_EN = {
  nefnifall: "nominative",
  þolfall: "accusative",
  þágufall: "dative",
  eignarfall: "genitive",
};

export function formatFindingMessage(diag, uiLang) {
  if (uiLang === "is") return diag.messageIs || diag.message;
  if (diag.ruleId && diag.ruleId.startsWith("declension/")) {
    const m = String(diag.message || "").match(
      /^"([^"]+)":\s*"([^"]+)"\s+stýrir\s+([^,]+),\s*svo\s+("(?:[^"]+)"(?:\s+eða\s+"(?:[^"]+)")*)(?:\s*\(athugaðu:\s*(.+)\))?$/,
    );
    if (m) {
      const [, phrase, gov, casesIs, expectedRaw, warnNote] = m;
      const casesEn = casesIs
        .split(/\s+eða\s+/)
        .map((c) => IS_CASE_TO_EN[c.trim()] || c.trim())
        .join(" or ");
      const expectedEn = expectedRaw.replace(/"\s+eða\s+"/g, '" or "');
      const note = warnNote ? ` (note: ${warnNote})` : "";
      return `"${phrase}": "${gov}" governs the ${casesEn} case, so use ${expectedEn}${note}.`;
    }
    if (diag.suggest) {
      const forms = String(diag.suggest)
        .split(/\s*\/\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      const expectedEn = forms.length ? `"${forms.join('" or "')}"` : `"${diag.suggest}"`;
      return `"${diag.match}" is not a valid inflected form here. Use ${expectedEn}.`;
    }
  }
  return diag.message;
}

function parseBrandInput(raw) {
  const txt = String(raw || "").trim();
  if (!txt) return [];
  const out = [];
  for (const line of txt.split(/[\n;]+/)) {
    const clean = line.trim();
    if (!clean) continue;
    const colon = clean.indexOf(":");
    if (colon === -1) {
      throw new Error(
        state.uiLang === "en"
          ? `Brand "${clean}" needs a pattern (e.g. ${clean}:sterkt-hk-0) or 4 forms (nf,þf,þgf,ef).`
          : `Vörumerkið „${clean}“ þarf beygingarmynstur (t.d. ${clean}:sterkt-hk-0) eða fjögur föll (nf,þf,þgf,ef).`,
      );
    }
    const name = clean.slice(0, colon).trim();
    const rhs = clean.slice(colon + 1).trim();
    if (!name || !rhs) {
      throw new Error(
        state.uiLang === "en"
          ? `Incomplete brand spec "${clean}". Use Name:pattern (e.g. Bláber:sterkt-hk-0) or Name:nf,þf,þgf,ef.`
          : `Ófullgerð beygingarforskrift „${clean}“. Notaðu Nafn:mynstur (t.d. Bláber:sterkt-hk-0) eða Nafn:nf,þf,þgf,ef.`,
      );
    }
    const parts = rhs.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 4) out.push({ name, forms: { nf: parts[0], þf: parts[1], þgf: parts[2], ef: parts[3] } });
    else out.push({ name, pattern: rhs });
  }
  return out;
}

function runAudit() {
  if (!state.resources) return;
  showError("");
  try {
    const report = auditSiteHtml(state.currentInput.html, {
      url: state.currentInput.url,
      resources: state.resources,
      brandNames: state.currentInput.brandNames || [],
      presets: Array.from(state.presets),
      profile: "web-copy",
    });
    state.lastReport = report;
    renderReport();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

function applyCopy() {
  const t = COPY[state.uiLang];
  document.documentElement.lang = state.uiLang;
  document.title = t.pageTitle;
  $("brandName").textContent = t.brandName;
  $("localBadge").textContent = t.localBadge;
  $("textToolLink").textContent = t.textToolLink;
  $("uiLangToggle").setAttribute("aria-label", t.ariaLangToggle);
  $("inputCard").setAttribute("aria-label", t.ariaInputCard);
  $("sectionFilters").setAttribute("aria-label", t.ariaSectionFilters);
  $("viewToggle").setAttribute("aria-label", t.ariaViewToggle);
  $("heroTitle").textContent = t.heroTitle;
  $("heroLead").textContent = t.heroLead;
  $("tabSamples").textContent = t.tabSamples;
  $("tabPaste").textContent = t.tabPaste;
  $("tabUrl").textContent = t.tabUrl;
  $("samplesHint").textContent = t.samplesHint;
  $("pasteDomainLabel").textContent = t.pasteDomainLabel;
  $("pasteDomainInput").placeholder = t.pasteDomainPlaceholder;
  $("pasteBrandLabel").textContent = t.pasteBrandLabel;
  $("pasteBrandInput").placeholder = t.pasteBrandPlaceholder;
  $("pasteHtmlLabel").textContent = t.pasteHtmlLabel;
  $("pasteHtmlInput").placeholder = t.pasteHtmlPlaceholder;
  $("urlInputLabel").textContent = t.urlInputLabel;
  $("urlInput").placeholder = t.urlPlaceholder;
  $("runPasteBtn").textContent = t.runPasteBtn;
  $("clearPasteBtn").textContent = t.clearPasteBtn;
  $("fetchUrlBtn").textContent = t.fetchUrlBtn;
  $("urlHint").textContent = t.urlHint;
  $("presetsTitle").textContent = t.presetsTitle;
  $("scPresetPlainLabel").textContent = t.presetPlain;
  $("scPresetCasualLabel").textContent = t.presetCasual;
  $("scPresetNoHypeLabel").textContent = t.presetNoHype;
  $("statErrorsLabel").textContent = t.statErrors;
  $("statWarningsLabel").textContent = t.statWarnings;
  $("statWordsLabel").textContent = t.statWords;
  $("statLixLabel").textContent = t.statLix;
  $("copyFixedBtn").textContent = t.copyFixed;
  $("copyJsonBtn").textContent = t.copyJson;
  $("copyCliBtn").textContent = t.copyCli;
  $("switchPasteBtn").textContent = t.switchPaste;
  $("pageChecksHeading").textContent = t.pageChecksHeading;
  $("uiLeftoversHeading").textContent = t.uiLeftoversHeading;
  $("viewFindingsBtn").textContent = t.viewFindings;
  $("viewCompareBtn").textContent = t.viewCompare;
  $("footerNote").textContent = t.footerNote;
  renderSamples();
  if (state.lastReport) renderReport();
}

function renderSamples() {
  const grid = $("sampleGrid");
  grid.replaceChildren();
  for (const s of SAMPLES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sc-sample-btn" + (state.activeSampleId === s.id ? " is-active" : "");
    btn.dataset.sampleId = s.id;
    const dom = document.createElement("span");
    dom.className = "sc-sample-domain";
    dom.textContent = s.domain;
    const meta = document.createElement("span");
    meta.className = "sc-sample-meta";
    meta.textContent = state.uiLang === "en" ? s.labelEn : s.labelIs;
    btn.append(dom, meta);
    btn.addEventListener("click", () => {
      state.activeSampleId = s.id;
      state.activeSection = "all";
      state.currentInput = { url: s.domain, html: s.html, brandNames: s.brandNames };
      renderSamples();
      runAudit();
    });
    grid.append(btn);
  }
}

function renderReport() {
  const r = state.lastReport;
  const t = COPY[state.uiLang];
  if (!r) return;

  $("resultDomain").textContent = r.url || (state.uiLang === "en" ? "Pasted page" : "Límd síða");
  $("resultTitle").textContent = r.title || (state.uiLang === "en" ? "(no <title>)" : "(enginn titill)");

  // Score gauge
  const circumference = 2 * Math.PI * 50;
  const fill = $("gaugeFill");
  const offset = circumference * (1 - r.score / 100);
  fill.setAttribute("stroke-dasharray", circumference.toFixed(2));
  fill.setAttribute("stroke-dashoffset", offset.toFixed(2));
  fill.style.stroke = r.score >= 85 ? "var(--ok)" : r.score >= 60 ? "var(--warn)" : "var(--err)";
  $("scoreNum").textContent = String(r.score);

  const vPill = $("verdictPill");
  vPill.className = `sc-verdict-pill is-${r.verdict.code}`;
  vPill.textContent = state.uiLang === "en" ? r.verdict.en : r.verdict.is;
  $("verdictSub").textContent = t.verdictSub(r.stats.errors, r.stats.warnings);

  $("statErrors").textContent = String(r.stats.errors);
  $("statWarnings").textContent = String(r.stats.warnings);
  $("statWords").textContent = String(r.stats.words);
  const lixVal = r.readability?.readabilityLix?.icelandicAdjusted;
  $("statLix").textContent = Number.isFinite(lixVal) ? lixVal.toFixed(1) : "-";

  // Page checks
  const checksUl = $("pageChecksList");
  checksUl.replaceChildren();
  for (const ch of r.pageChecks) {
    const li = document.createElement("li");
    li.className = `sc-check-item is-${ch.severity}`;
    const mark = document.createElement("strong");
    mark.textContent = ch.ok ? "OK" : ch.severity === "error" ? "!" : "?";
    const text = document.createElement("span");
    text.textContent = state.uiLang === "en" ? ch.labelEn : ch.labelIs;
    li.append(mark, text);
    checksUl.append(li);
  }

  // Category chips
  const cats = $("catChips");
  cats.replaceChildren();
  const catEntries = [
    [t.catGrammar, r.byCategory.grammar],
    [t.catStyle, r.byCategory.style],
    [t.catDeclension, r.byCategory.declension],
    [t.catUi, r.byCategory.ui],
  ];
  if (r.byCategory.other > 0) {
    catEntries.push([t.catOther, r.byCategory.other]);
  }
  for (const [label, count] of catEntries) {
    const chip = document.createElement("span");
    chip.className = "sc-cat-chip";
    chip.textContent = `${label}: ${count}`;
    cats.append(chip);
  }

  // UI leftovers card
  const uiCard = $("uiLeftoversCard");
  if (r.uiLeftovers.length > 0) {
    uiCard.classList.remove("is-hidden");
    $("uiLeftoversCount").textContent = String(r.uiLeftovers.length);
    const uiList = $("uiLeftoversList");
    uiList.replaceChildren();
    for (const hit of r.uiLeftovers) {
      const chip = document.createElement("div");
      chip.className = "sc-ui-chip";
      const bad = document.createElement("span");
      bad.className = "sc-ui-bad";
      bad.textContent = hit.match;
      const arrow = document.createElement("span");
      arrow.className = "sc-ui-arrow";
      arrow.textContent = "->";
      const good = document.createElement("span");
      good.className = "sc-ui-good";
      good.textContent = hit.replacement;
      chip.append(bad, arrow, good);
      uiList.append(chip);
    }
  } else {
    uiCard.classList.add("is-hidden");
  }

  // Section filter pills
  const filterRow = $("sectionFilters");
  filterRow.replaceChildren();
  const totalDiag = r.sections.reduce((acc, s) => acc + s.diagnostics.length, 0);
  const pills = [{ id: "all", label: `${t.allSections} (${totalDiag})` }];
  for (const s of r.sections) {
    pills.push({
      id: s.id,
      label: `${state.uiLang === "en" ? s.labelEn : s.labelIs} (${s.diagnostics.length})`,
    });
  }
  for (const p of pills) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sc-filter-pill" + (state.activeSection === p.id ? " is-active" : "");
    btn.textContent = p.label;
    btn.addEventListener("click", () => {
      state.activeSection = p.id;
      renderReport();
    });
    filterRow.append(btn);
  }

  // Findings list & compare view
  const activeSections =
    state.activeSection === "all" ? r.sections : r.sections.filter((s) => s.id === state.activeSection);

  const findingsEl = $("findingsList");
  const compareEl = $("compareView");
  findingsEl.classList.toggle("is-hidden", state.activeView !== "findings");
  compareEl.classList.toggle("is-hidden", state.activeView !== "compare");

  findingsEl.replaceChildren();
  const allFindings = [];
  for (const sec of activeSections) {
    for (const d of sec.diagnostics) {
      allFindings.push({ section: sec, diag: d });
    }
  }
  if (!allFindings.length) {
    const empty = document.createElement("div");
    empty.className = "sc-empty-state";
    empty.textContent = t.emptyFindings;
    findingsEl.append(empty);
  } else {
    for (const { section, diag } of allFindings) {
      const card = document.createElement("article");
      card.className = "sc-finding";

      const top = document.createElement("div");
      top.className = "sc-finding-top";
      const badges = document.createElement("div");
      badges.className = "sc-finding-badges";

      const sev = document.createElement("span");
      sev.className = `sc-pill-sev is-${diag.severity}`;
      sev.textContent = diag.severity === "error" ? t.sevError : t.sevWarning;

      const secBadge = document.createElement("span");
      secBadge.className = "sc-pill-sec";
      secBadge.textContent = state.uiLang === "en" ? section.labelEn : section.labelIs;

      badges.append(sev, secBadge);
      const ruleId = document.createElement("span");
      ruleId.className = "sc-rule-id";
      ruleId.textContent = diag.ruleId;
      top.append(badges, ruleId);

      const diff = document.createElement("div");
      diff.className = "sc-diff-line";
      const mChip = document.createElement("span");
      mChip.className = "sc-match-chip";
      mChip.textContent = diag.match;
      diff.append(mChip);
      if (diag.replacement) {
        const arr = document.createElement("span");
        arr.className = "sc-ui-arrow";
        arr.textContent = "->";
        const fChip = document.createElement("span");
        fChip.className = "sc-fix-chip";
        fChip.textContent = diag.replacement;
        diff.append(arr, fChip);
      }

      const msg = document.createElement("p");
      msg.className = "sc-finding-msg";
      msg.textContent = formatFindingMessage(diag, state.uiLang);

      card.append(top, diff, msg);
      findingsEl.append(card);
    }
  }

  compareEl.replaceChildren();
  for (const sec of activeSections) {
    const block = document.createElement("div");
    block.className = "sc-compare-block";
    const head = document.createElement("div");
    head.className = "sc-compare-head";
    head.textContent = state.uiLang === "en" ? sec.labelEn : sec.labelIs;
    const cols = document.createElement("div");
    cols.className = "sc-compare-cols";

    const before = document.createElement("div");
    before.className = "sc-compare-col";
    const bTag = document.createElement("span");
    bTag.className = "sc-compare-tag";
    bTag.textContent = t.beforeLabel;
    before.append(bTag, document.createTextNode(sec.text));

    const after = document.createElement("div");
    after.className = "sc-compare-col";
    const aTag = document.createElement("span");
    aTag.className = "sc-compare-tag";
    aTag.textContent = t.afterLabel;
    after.append(aTag, document.createTextNode(sec.fixedText));

    cols.append(before, after);
    block.append(head, cols);
    compareEl.append(block);
  }
}

function setMode(mode) {
  state.mode = mode;
  for (const btn of document.querySelectorAll("#modeTabs .sc-tab")) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  }
  $("panelSamples").classList.toggle("is-hidden", mode !== "samples");
  $("panelPaste").classList.toggle("is-hidden", mode !== "paste");
  $("panelUrl").classList.toggle("is-hidden", mode !== "url");
}

function wireEvents() {
  for (const btn of document.querySelectorAll("#uiLangToggle .sc-seg")) {
    btn.addEventListener("click", () => {
      state.uiLang = btn.dataset.lang;
      for (const b of document.querySelectorAll("#uiLangToggle .sc-seg")) {
        const active = b.dataset.lang === state.uiLang;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      }
      applyCopy();
    });
  }

  for (const btn of document.querySelectorAll("#modeTabs .sc-tab")) {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  }

  for (const btn of document.querySelectorAll("#viewToggle .sc-seg")) {
    btn.addEventListener("click", () => {
      state.activeView = btn.dataset.view;
      for (const b of document.querySelectorAll("#viewToggle .sc-seg")) {
        const active = b.dataset.view === state.activeView;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      }
      renderReport();
    });
  }

  for (const box of document.querySelectorAll(".sc-presets-checks input[type=checkbox]")) {
    box.checked = false;
    box.addEventListener("change", () => {
      if (box.checked) state.presets.add(box.dataset.preset);
      else state.presets.delete(box.dataset.preset);
      runAudit();
    });
  }

  $("runPasteBtn").addEventListener("click", () => {
    const html = $("pasteHtmlInput").value.trim();
    if (!html) {
      showError(state.uiLang === "en" ? "Paste HTML or page text first." : "Límdu fyrst inn HTML eða texta af vefsíðu.");
      return;
    }
    let brandNames;
    try {
      brandNames = parseBrandInput($("pasteBrandInput").value);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      return;
    }
    state.activeSampleId = null;
    state.activeSection = "all";
    state.currentInput = {
      url: $("pasteDomainInput").value.trim(),
      html,
      brandNames,
    };
    renderSamples();
    runAudit();
  });

  $("clearPasteBtn").addEventListener("click", () => {
    $("pasteHtmlInput").value = "";
    $("pasteDomainInput").value = "";
    $("pasteBrandInput").value = "";
    showError("");
  });

  $("fetchUrlBtn").addEventListener("click", async () => {
    const rawUrl = $("urlInput").value.trim();
    const box = $("cliFallbackBox");
    box.classList.add("is-hidden");
    showError("");
    let info;
    try {
      info = validatePublicSiteUrl(rawUrl);
    } catch (err) {
      showError(err.message);
      return;
    }
    try {
      const res = await fetchSiteHtml(info.href, { timeoutMs: 8000 });
      state.activeSampleId = null;
      state.activeSection = "all";
      state.currentInput = { url: res.hostname, html: res.html, brandNames: [] };
      renderSamples();
      runAudit();
    } catch {
      const t = COPY[state.uiLang];
      const safeShellUrl = "'" + info.href.replace(/'/g, "'\\''") + "'";
      $("cliFallbackText").textContent = t.corsFallback(info.hostname);
      $("cliCommandCode").textContent = `islenska site-check ${safeShellUrl}`;
      box.classList.remove("is-hidden");
    }
  });

  $("copyCliBtn").addEventListener("click", async () => {
    const cmd = $("cliCommandCode").textContent;
    if (navigator.clipboard && cmd) {
      await navigator.clipboard.writeText(cmd);
      const btn = $("copyCliBtn");
      const prev = btn.textContent;
      btn.textContent = COPY[state.uiLang].copied;
      setTimeout(() => { btn.textContent = prev; }, 1400);
    }
  });

  $("switchPasteBtn").addEventListener("click", () => {
    $("pasteDomainInput").value = $("urlInput").value.trim();
    setMode("paste");
    $("pasteHtmlInput").focus();
  });

  $("copyFixedBtn").addEventListener("click", async () => {
    if (!state.lastReport || !navigator.clipboard) return;
    const text = state.lastReport.sections.map((s) => s.fixedText).join("\n\n");
    await navigator.clipboard.writeText(text);
    const btn = $("copyFixedBtn");
    btn.textContent = COPY[state.uiLang].copied;
    setTimeout(() => { btn.textContent = COPY[state.uiLang].copyFixed; }, 1400);
  });

  $("copyJsonBtn").addEventListener("click", async () => {
    if (!state.lastReport || !navigator.clipboard) return;
    await navigator.clipboard.writeText(JSON.stringify(state.lastReport, null, 2));
    const btn = $("copyJsonBtn");
    btn.textContent = COPY[state.uiLang].copied;
    setTimeout(() => { btn.textContent = COPY[state.uiLang].copyJson; }, 1400);
  });
}

async function init() {
  wireEvents();
  try {
    const res = await fetch("./rules-bundle.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bundle = await res.json();
    state.bundle = bundle;
    const headIndex = buildHeadIndex(bundle.compoundHeads);
    const countableIndex = buildCountableIndex(bundle.countableNouns, headIndex);
    state.resources = {
      isRules: bundle.is,
      presetRulesMap: bundle.presets,
      governors: bundle.governors,
      modifiers: bundle.modifiers,
      headIndex,
      countableIndex,
      syntaxFrames: bundle.syntaxFrames,
      splitData: bundle.splitCompounds,
    };
    applyCopy();
    runAudit();
  } catch (err) {
    showError(`Gat ekki hlaðið reglupakka: ${err.message}`);
  }
}

if (typeof document !== "undefined") {
  init();
}
