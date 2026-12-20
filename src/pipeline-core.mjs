// Module 7: Pure browser-safe Engine v2 unified pipeline (zero node:* imports).
// Synchronous offline analyzeCore() + optional async opt-in analyzeWithBridgesCore().

import { tokenize } from "./tokenize.mjs";
import { checkStyle, rewriteStyle } from "./style-core.mjs";
import { checkDeclension } from "./declension-core.mjs";
import { resolveCompoundHead } from "./declension-v2.mjs";
import { checkSyntax } from "./syntax.mjs";
import { checkNumerals } from "./numerals.mjs";
import { checkCohesion } from "./cohesion.mjs";
import { scoreReadability } from "./readability.mjs";
import { detectLanguage, foreignSentences } from "./language.mjs";
import { untracedNumbers, validateLocaleNumbers } from "./numbers.mjs";
import { resolveProfile } from "./profiles.mjs";

const SEVERITY_RANK = { error: 3, warning: 2, warn: 2, info: 1 };
// Structural Module 3 oblique-subject checks supersede these narrow v1 style regexes on overlapping spans.
const SUPERSEDED_OBLIQUE_STYLE_IDS = new Set(["mer-langar", "mer-vantar", "mer-dreymdi", "mer-hlakkar"]);
const PARAGRAPH_BREAK_RE = /\r?\n[ \t]*\r?\n/;

// Common closed-class Icelandic words known offline without needing external BÍN lookup.
const CLOSED_CLASS_IS = new Set([
  "þess", "þann", "þeirri", "þeirrar", "þessara", "hinn", "hina", "hinu", "hinum", "hins", "hinna", "hinar", "hinir",
  "þetta", "þessi", "þessar", "þessir", "þessu", "þessum", "þessari", "þessa", "þeir", "þær", "þau", "þeim",
  "þeirra", "okkur", "okkar", "ykkur", "ykkar", "hann", "hana", "honum", "hans", "henni", "hennar", "þinn",
  "þín", "þitt", "þína", "þínu", "þínum", "þinni", "minn", "mín", "mitt", "mína", "mínu", "mínum", "minni",
  "sinn", "sín", "sitt", "sína", "sínu", "sínum", "sinni", "hver", "hvað", "hvar", "hvenær", "hvernig", "hvor",
  "ekki", "aldrei", "alltaf", "aftur", "bara", "líka", "mjög", "strax", "núna", "ennþá", "þegar", "þótt",
  "vegna", "milli", "innan", "utan", "fyrir", "eftir", "undir", "yfir", "gegnum", "kringum", "samkvæmt",
  "nálægt", "ásamt", "handa", "meðal", "móti", "gegn", "einn", "eina", "eitt", "einum", "einni", "einu",
  "eins", "einnar", "tveir", "tvær", "tvö", "tvo", "tveimur", "tveim", "tveggja", "þrír", "þrjár", "þrjú",
  "þrjá", "þremur", "þrem", "þriggja", "fjórir", "fjórar", "fjögur", "fjóra", "fjórum", "fjögurra",
  "fimm", "sex", "sjö", "átta", "níu", "tíu", "ellefu", "tólf", "tuttugu", "þrjátíu", "fjörutíu", "fimmtíu",
  "sextíu", "sjötíu", "áttatíu", "níutíu", "hundrað", "þúsund", "báðir", "báðar", "bæði", "báða", "báðum",
  "beggja", "hafa", "hefur", "höfum", "hafið", "hafði", "höfðu", "hafi", "vera", "erum", "eruð", "voru",
  "vorum", "verið", "verða", "verður", "varð", "urðu", "geta", "getur", "getum", "getið", "gat", "gátu",
  "gæti", "vilja", "vilt", "viltu", "viljum", "viljið", "vildi", "vildu", "mega", "mátt", "megum", "mátti",
  "skulu", "skal", "skalt", "skulum", "skyldi", "þurfa", "þarf", "þarft", "þurfum", "þurfið", "þurfti",
  "koma", "kemur", "komum", "komið", "komu", "fara", "ferð", "förum", "farið", "fóru", "gera", "gerir",
  "gerum", "gerið", "gerði", "gerðu", "gert", "segja", "segir", "segjum", "sagði", "sögðu", "sagt",
  "vita", "veit", "veist", "vitum", "vitið", "vissi", "taka", "tekur", "tökum", "takið", "tóku", "tekið",
  "gefa", "gefur", "gefum", "gaf", "gáfu", "gefið", "sjáum", "sáum", "séð", "bóka", "bókar", "bókum",
  "bókið", "bókaði", "bókuðum", "bókað", "senda", "sendir", "sendum", "sendið", "sendi", "sent", "opna",
  "opnar", "opnum", "opnið", "opnaði", "opnað", "loka", "lokar", "lokum", "lokið", "lokaði", "lokað",
  "svara", "svarar", "svörum", "svarið", "svaraði", "svarað", "kosta", "kostar", "kostuðu", "kostaði",
  "gilda", "gildir", "gilti", "halda", "heldur", "höldum", "hélt", "haldið", "áfram", "heim", "heima",
  "íslensku", "íslenska", "ensku", "enska", "takk", "halló", "bless", "kveðja", "góðan", "góða", "góðu",
  "gott", "flott", "frábært", "endilega", "afsakið", "miður", "ókeypis", "innifalið", "innifalin", "innifalinn",
]);

/**
 * Build a fast local known-word predicate from offline Engine v2 resources so opt-in
 * BÍN lookups only send genuinely unknown words over the network.
 */
export function createKnownWordChecker(resources = {}) {
  const known = new Set(CLOSED_CLASS_IS);
  const addTokens = (val) => {
    if (typeof val !== "string") return;
    for (const m of val.toLowerCase().matchAll(/\p{L}+/gu)) known.add(m[0]);
  };
  for (const g of resources.governors ?? []) addTokens(g?.word);
  for (const m of resources.modifiers ?? []) addTokens(m);
  const frames = resources.syntaxFrames ?? {};
  for (const v of frames.obliqueVerbs ?? []) {
    addTokens(v.lemma);
    for (const f of v.forms ?? []) addTokens(f);
  }
  for (const key of [
    "auxiliaries", "adverbs", "fixedAccPreps", "fixedDatPreps",
    "goalVerbs", "stativeVerbs", "motionParticiples", "activityMotionVerbs",
    "idiomAllowlist", "v2FiniteVerbs",
  ]) {
    for (const item of frames[key] ?? []) addTokens(item);
  }
  const headIndex = resources.headIndex ?? null;
  const countableIndex = resources.countableIndex ?? null;
  return (word) => {
    if (typeof word !== "string" || word.length < 4) return true;
    const lower = word.toLowerCase();
    if (known.has(lower)) return true;
    if (countableIndex?.bySurface?.has(lower) || countableIndex?.pluraliaTantum?.has(lower)) return true;
    if (headIndex) {
      if (headIndex.exactMap?.has(lower) || headIndex.stopList?.has(lower)) return true;
      if (resolveCompoundHead(word, headIndex)) return true;
    }
    return false;
  };
}

const knownWordCheckerCache = new WeakMap();

function getKnownWordChecker(resources) {
  if (!resources || typeof resources !== "object") return createKnownWordChecker({});
  let checker = knownWordCheckerCache.get(resources);
  if (!checker) {
    checker = createKnownWordChecker(resources);
    knownWordCheckerCache.set(resources, checker);
  }
  return checker;
}

function spanCrossesMaskedOrBoundary(doc, start, end) {
  if (!doc) return false;
  if (start < 0 || end <= start || end > doc.text.length) return true;
  for (const m of doc.maskedSpans ?? []) {
    if (m.start < end && m.end > start) return true;
  }
  const orig = doc.text.slice(start, end);
  if (doc.maskedText.slice(start, end) !== orig) return true;
  if (PARAGRAPH_BREAK_RE.test(orig)) return true;
  return false;
}

function spanHitsHardMasked(doc, start, end) {
  if (!doc) return false;
  for (const m of doc.maskedSpans ?? []) {
    if (m.isHardBoundary && m.start < end && m.end > start) return true;
  }
  return false;
}

function offsetFromLineCol(lineStarts, line, col, maxLen) {
  const base = lineStarts[line - 1] ?? 0;
  return Math.max(0, Math.min(maxLen, base + Math.max(0, col - 1)));
}

function styleCategory(group) {
  if (group === "mistranslation") return "style-mistranslation";
  if (group === "coinage") return "style-coinage";
  if (group === "calque") return "style-calque";
  if (group === "stiff") return "style-stiff";
  if (group === "grammar") return "style-grammar";
  if (group === "jargon") return "style-jargon";
  if (group === "ad-speak") return "style-ad-speak";
  return "style-custom";
}

function applyNonOverlappingFixes(text, diagnostics, doc = null) {
  const fixable = diagnostics
    .filter(
      (d) =>
        d.safeToAutoFix &&
        typeof d.replacement === "string" &&
        d.end > d.start &&
        !(doc && spanCrossesMaskedOrBoundary(doc, d.start, d.end)),
    )
    .sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const chosen = [];
  for (const d of fixable) {
    if (chosen.some((c) => d.start < c.end && d.end > c.start)) continue;
    chosen.push(d);
  }
  let out = text;
  for (const d of chosen.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, d.start) + d.replacement + out.slice(d.end);
  }
  return out;
}

function deduplicateDiagnostics(raw, doc = null) {
  const syntaxObliqueSpans = raw
    .filter((d) => d.module === "syntax" && d.category === "oblique-subject")
    .map((d) => [d.start, d.end]);

  const byKey = new Map();
  for (const d of raw) {
    // Drop narrow v1 style regex duplicate when structural Module 3 oblique check covers the span.
    if (
      d.module === "style" &&
      SUPERSEDED_OBLIQUE_STYLE_IDS.has(d.ruleId) &&
      syntaxObliqueSpans.some(([s, e]) => d.start < e && d.end > s)
    ) {
      continue;
    }
    const key = `${d.ruleId}\0${d.start}\0${d.end}`;
    const prev = byKey.get(key);
    if (
      !prev ||
      (SEVERITY_RANK[d.severity] ?? 0) > (SEVERITY_RANK[prev.severity] ?? 0) ||
      d.confidence > prev.confidence
    ) {
      byKey.set(key, d);
    }
  }

  const list = [...byKey.values()].sort(
    (a, b) => a.start - b.start || (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0) || a.end - b.end,
  );

  // Enforce span safety (never auto-fix across masked spans, inline tags or paragraph breaks)
  // and prevent conflicting safeToAutoFix overlaps.
  const fixedSpans = [];
  for (const d of list) {
    if (!d.safeToAutoFix) continue;
    if (doc && spanCrossesMaskedOrBoundary(doc, d.start, d.end)) {
      d.replacement = null;
      d.safeToAutoFix = false;
      continue;
    }
    if (fixedSpans.some(([s, e]) => d.start < e && d.end > s)) {
      d.safeToAutoFix = false;
    } else {
      fixedSpans.push([d.start, d.end]);
    }
  }
  return list;
}

/**
 * Synchronous, zero-I/O Engine v2 analysis over preloaded resources.
 */
export function analyzeCore(text, options = {}, resources = {}) {
  const safeText = typeof text === "string" ? text : "";
  const profile = resolveProfile(options.profile ?? "objective");
  const modFlags = { ...profile.modules, ...(options.enabledModules ?? {}) };
  const doc = tokenize(safeText, {
    format: options.format ?? "auto",
    fileName: options.fileName,
    maskEmailQuotes: options.maskEmailQuotes ?? profile.maskEmailQuotes,
  });
  const effectiveFileName =
    options.fileName ?? (doc.format === "html" ? "input.html" : doc.format === "markdown" ? "input.md" : undefined);

  const disabled = new Set(options.disabledRules ?? []);
  const glossary = options.glossary ?? null;
  const names = [...(options.names ?? []), ...(glossary?.names ?? [])];
  const allowedCompounds = new Set([
    ...(options.allowedCompounds ?? []),
    ...(glossary?.allowedCompounds ?? []),
  ]);

  const activePresetNames = new Set([...profile.defaultPresets, ...(options.presets ?? [])]);
  const baseRules = options.rules ?? resources.isRules ?? [];
  const presetRules = [];
  for (const pName of activePresetNames) {
    const list = resources.presetRulesMap?.[pName] ?? [];
    for (const r of list) presetRules.push({ ...r, preset: pName, severity: "warning" });
  }
  const extraRules = options.extraRules ?? [];
  const allStyleRules = [...baseRules, ...presetRules, ...extraRules].filter((r) => !disabled.has(r.id));
  const ruleById = new Map(allStyleRules.map((r) => [r.id, r]));

  const rawDiagnostics = [];

  // 1. Style core (Layer 1 objective defaults + any explicitly opted-in Layer 2 presets / custom rules)
  if (modFlags.style && allStyleRules.length > 0) {
    const scope = options.scope ?? profile.styleScope;
    const styleLang = options.lang ?? "auto";
    const styleHits = checkStyle(safeText, {
      rules: allStyleRules,
      scope,
      fileName: effectiveFileName,
      lang: styleLang === "all" ? undefined : styleLang,
      maskedText: doc.maskedText,
    });
    for (const h of styleHits) {
      const rule = ruleById.get(h.rule);
      const start = offsetFromLineCol(doc.lineStarts, h.line, h.column, safeText.length);
      const end = Math.min(safeText.length, start + h.match.length);
      if (spanHitsHardMasked(doc, start, end)) continue;
      const endPos = doc.offsetToLineCol(Math.max(start, end - 1));
      const isPreset = Boolean(rule?.preset);
      const severity = isPreset ? "warning" : h.severity;
      const confidence = severity === "error" ? 0.95 : 0.85;
      let replacement = null;
      if (
        !isPreset &&
        severity === "error" &&
        rule?.replace &&
        !spanCrossesMaskedOrBoundary(doc, start, end)
      ) {
        const origSlice = safeText.slice(start, end);
        const rewritten = rewriteStyle(origSlice, { rules: [rule], scope });
        if (rewritten !== origSlice) replacement = rewritten;
      }
      rawDiagnostics.push({
        id: `${h.rule}:${start}:${end}`,
        ruleId: h.rule,
        module: "style",
        category: styleCategory(rule?.group),
        severity,
        confidence,
        start,
        end,
        line: h.line,
        col: h.column,
        endLine: endPos.line,
        endCol: endPos.col + 1,
        match: safeText.slice(start, end),
        message: h.why,
        suggest: h.suggest,
        replacement,
        safeToAutoFix: severity === "error" && replacement !== null && confidence >= 0.9,
        source: "core",
        ...(isPreset ? { metadata: { preset: rule.preset } } : {}),
      });
    }
  }

  // 2. Declension for configured brand/proper names
  if (modFlags.declension && names.length > 0) {
    const declHits = checkDeclension(safeText, {
      names,
      governors: resources.governors ?? [],
      modifiers: resources.modifiers ?? [],
      fileName: effectiveFileName,
      maskedText: doc.maskedText,
    });
    for (const h of declHits) {
      const start = h.index;
      const end = start + h.found.length;
      if (spanHitsHardMasked(doc, start, end)) continue;
      const endPos = doc.offsetToLineCol(Math.max(start, end - 1));
      const replacement = h.level === "error" && h.expected.length === 1 ? h.expected[0] : null;
      const ruleId = h.governor ? "declension/governed-case" : "declension/wrong-form";
      if (disabled.has(ruleId)) continue;
      rawDiagnostics.push({
        id: `${ruleId}:${start}:${end}`,
        ruleId,
        module: "declension",
        category: "declension",
        severity: h.level,
        confidence: h.level === "error" ? 0.97 : 0.82,
        start,
        end,
        line: h.line,
        col: h.column,
        endLine: endPos.line,
        endCol: endPos.col + 1,
        match: h.found,
        message: h.message,
        messageIs: h.message,
        suggest: h.expected.join(" / "),
        replacement,
        safeToAutoFix: h.level === "error" && replacement !== null,
        source: "core",
      });
    }
  }

  // 3. Module 3: Syntax (oblique subjects, dual-case prepositions, fixed frames, V2)
  if (modFlags.syntax) {
    const syntaxHits = checkSyntax(doc, {
      headIndex: resources.headIndex ?? null,
      frames: resources.syntaxFrames ?? {},
      names,
      ...profile.syntaxOptions,
    });
    for (const d of syntaxHits) {
      if (!disabled.has(d.ruleId)) rawDiagnostics.push(d);
    }
  }

  // 4. Module 4: Numerals (1-4, compound 21-94, báðir)
  if (modFlags.numerals) {
    const numHits = checkNumerals(doc, {
      countableIndex: resources.countableIndex ?? null,
      headIndex: resources.headIndex ?? null,
      governors: resources.governors ?? [],
      modifiers: resources.modifiers ?? [],
      names,
    });
    for (const d of numHits) {
      if (!disabled.has(d.ruleId)) rawDiagnostics.push(d);
    }
  }

  // 5. Module 5: Cohesion (split compounds & paragraph pronoun gender consistency)
  if (modFlags.splitCompounds || modFlags.pronounCohesion) {
    const cohHits = checkCohesion(doc, {
      headIndex: resources.headIndex ?? null,
      splitData: resources.splitData ?? null,
      names,
      allowedCompounds,
      checkSplitCompounds: Boolean(modFlags.splitCompounds),
      checkPronounConsistency: Boolean(modFlags.pronounCohesion),
    });
    for (const d of cohHits) {
      if (!disabled.has(d.ruleId)) rawDiagnostics.push(d);
    }
  }

  // 6. Numbers locale validation & optional facts grounding
  const docLang = detectLanguage(doc.maskedText.replace(/\u0000/g, " "));
  if (modFlags.numbersLocale) {
    const effLang = options.expectLang ?? (docLang.lang === "unknown" ? "is" : docLang.lang);
    const localeHits = validateLocaleNumbers(safeText, { lang: effLang, fileName: effectiveFileName });
    for (const d of localeHits) {
      if (!disabled.has(d.ruleId) && !spanHitsHardMasked(doc, d.start, d.end)) rawDiagnostics.push(d);
    }
  }
  if (Array.isArray(options.facts) && options.facts.length > 0) {
    const unt = untracedNumbers(doc.maskedText.replace(/\u0000/g, " "), options.facts);
    for (const n of unt) {
      const start = n.index;
      const end = start + n.raw.length;
      const pos = doc.offsetToLineCol(start);
      const endPos = doc.offsetToLineCol(Math.max(start, end - 1));
      rawDiagnostics.push({
        id: `numbers/untraced:${start}:${end}`,
        ruleId: "numbers/untraced",
        module: "numbers",
        category: "numbers",
        severity: "error",
        confidence: 0.95,
        start,
        end,
        line: pos.line,
        col: pos.col,
        endLine: endPos.line,
        endCol: endPos.col + 1,
        match: n.raw,
        message: `Number "${n.raw}" (value: ${n.value}) does not appear in source facts.`,
        messageIs: `Talan „${n.raw}“ finnst ekki í staðreyndum.`,
        suggest: "Check source facts",
        replacement: null,
        safeToAutoFix: false,
        source: "core",
      });
    }
  }

  // 7. Optional language expectation check (carry exact offsets from segmentation, preserving duplicates & HTML)
  if (options.expectLang) {
    const maskedForLang = doc.maskedText.replace(/\u0000/g, " ");
    const foreign = foreignSentences(maskedForLang, options.expectLang);
    for (const f of foreign) {
      const start = typeof f.start === "number" ? f.start : Math.max(0, maskedForLang.indexOf(f.sentence));
      const end = typeof f.end === "number" ? f.end : Math.min(safeText.length, start + f.sentence.length);
      const pos = doc.offsetToLineCol(start);
      const endPos = doc.offsetToLineCol(Math.max(start, end - 1));
      rawDiagnostics.push({
        id: `language/foreign-sentence:${start}:${end}`,
        ruleId: "language/foreign-sentence",
        module: "language",
        category: "language",
        severity: "error",
        confidence: 0.92,
        start,
        end,
        line: pos.line,
        col: pos.col,
        endLine: endPos.line,
        endCol: endPos.col + 1,
        match: safeText.slice(start, end),
        message: `Sentence reads as ${f.lang} inside expected ${options.expectLang} text.`,
        messageIs: `Setning virðist vera á ${f.lang} í texta á ${options.expectLang}.`,
        suggest: null,
        replacement: null,
        safeToAutoFix: false,
        source: "core",
      });
    }
  }

  const diagnostics = deduplicateDiagnostics(rawDiagnostics, doc);
  const scores = scoreReadability(doc, diagnostics, { profile: profile.name, allowedCompounds });

  let errors = 0;
  let warnings = 0;
  let infos = 0;
  let fixable = 0;
  for (const d of diagnostics) {
    if (d.severity === "error") errors++;
    else if (d.severity === "info") infos++;
    else warnings++;
    if (d.safeToAutoFix) fixable++;
  }

  return {
    text: safeText,
    profile: profile.name,
    language: docLang,
    tokens: doc,
    diagnostics,
    scores,
    summary: { errors, warnings, infos, fixable },
    applySafeFixes: () => applyNonOverlappingFixes(safeText, diagnostics, doc),
  };
}

/**
 * Run synchronous analyzeCore() first, then execute optional bridges in parallel
 * with hard per-bridge deadlines and strict external-data gating.
 */
export async function analyzeWithBridgesCore(
  text,
  options = {},
  resources = {},
  bridges = [],
  { timeoutMs = 6000, allowExternalData = false, signal = null } = {},
) {
  const coreResult = analyzeCore(text, options, resources);
  const bridgeContext = { knownLookup: getKnownWordChecker(resources) };
  const bridgeStatus = [];
  const extraDiagnostics = [];
  const enrichments = [];

  const tasks = bridges.map(async (bridge) => {
    const t0 = Date.now();
    if (bridge.sendsDataExternally && allowExternalData !== true) {
      return {
        status: {
          name: bridge.name,
          ok: false,
          skipped: true,
          latencyMs: 0,
          diagnosticCount: 0,
          error: "External bridge skipped (pass allowExternalData: true to enable).",
        },
        diagnostics: [],
        enrichments: [],
      };
    }
    if (signal?.aborted) {
      return {
        status: {
          name: bridge.name,
          ok: false,
          aborted: true,
          latencyMs: 0,
          diagnosticCount: 0,
          error:
            typeof signal.reason === "string"
              ? signal.reason
              : signal.reason?.message || `Bridge "${bridge.name}" aborted`,
        },
        diagnostics: [],
        enrichments: [],
      };
    }
    const controller = new AbortController();
    let timer = null;
    let onExternalAbort = null;
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`Bridge "${bridge.name}" timed out after ${timeoutMs}ms`);
          timeoutErr.name = "TimeoutError";
          controller.abort(timeoutErr);
          reject(timeoutErr);
        }, timeoutMs);
        if (signal) {
          onExternalAbort = () => {
            let abortErr;
            if (signal.reason instanceof Error) {
              abortErr = signal.reason;
            } else {
              abortErr = new Error(
                typeof signal.reason === "string" ? signal.reason : `Bridge "${bridge.name}" aborted`,
              );
              abortErr.name = "AbortError";
            }
            controller.abort(abortErr);
            reject(abortErr);
          };
          if (signal.aborted) onExternalAbort();
          else signal.addEventListener("abort", onExternalAbort, { once: true });
        }
      });
      const bridgePromise = Promise.resolve().then(() =>
        bridge.run(coreResult.tokens, coreResult, controller.signal, bridgeContext),
      );
      // Prevent late rejection from turning into unhandledRejection if deadline/abort settles Promise.race first.
      bridgePromise.catch(() => {});
      const res = await Promise.race([bridgePromise, deadline]);
      const diags = Array.isArray(res?.diagnostics) ? res.diagnostics : [];
      const enr = Array.isArray(res?.enrichments) ? res.enrichments : [];
      const ok = res?.ok !== false;
      return {
        status: {
          name: bridge.name,
          ok,
          ...(res?.skipped ? { skipped: true } : {}),
          ...(res?.aborted ? { aborted: true } : {}),
          latencyMs: Date.now() - t0,
          diagnosticCount: diags.length,
          ...(res?.stats ? { stats: res.stats } : {}),
          ...(!ok && res?.error ? { error: String(res.error) } : {}),
        },
        diagnostics: diags,
        enrichments: enr,
      };
    } catch (err) {
      return {
        status: {
          name: bridge.name,
          ok: false,
          ...(signal?.aborted || err?.name === "AbortError" ? { aborted: true } : {}),
          latencyMs: Date.now() - t0,
          diagnosticCount: 0,
          error: err?.message || String(err),
        },
        diagnostics: [],
        enrichments: [],
      };
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (signal && onExternalAbort) signal.removeEventListener("abort", onExternalAbort);
    }
  });

  const settled = await Promise.allSettled(tasks);
  for (const s of settled) {
    if (s.status === "fulfilled") {
      bridgeStatus.push(s.value.status);
      extraDiagnostics.push(...s.value.diagnostics);
      enrichments.push(...s.value.enrichments);
    }
  }

  const merged = deduplicateDiagnostics([...coreResult.diagnostics, ...extraDiagnostics], coreResult.tokens);
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  let fixable = 0;
  for (const d of merged) {
    if (d.severity === "error") errors++;
    else if (d.severity === "info") infos++;
    else warnings++;
    if (d.safeToAutoFix) fixable++;
  }

  return {
    ...coreResult,
    diagnostics: merged,
    enrichments,
    bridgeStatus,
    summary: { errors, warnings, infos, fixable },
    applySafeFixes: () => applyNonOverlappingFixes(coreResult.text, merged, coreResult.tokens),
  };
}
