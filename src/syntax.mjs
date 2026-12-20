// Module 3: Dual-case prepositions (tvífallsforsetningar), oblique-subject verbs
// (aukafallsfrumlög), duration bíða and V2 word-order checks. Zero node:* imports.

import { keepCase } from "./text.mjs";
import { tokenize } from "./tokenize.mjs";
import { analyzeNoun } from "./declension-v2.mjs";

const PRONOUNS = {
  // lower -> { person, case, forms: { nf, þf, þgf } }
  ég: { key: "1sg", case: "nf", nf: "ég", þf: "mig", þgf: "mér" },
  mig: { key: "1sg", case: "þf", nf: "ég", þf: "mig", þgf: "mér" },
  mér: { key: "1sg", case: "þgf", nf: "ég", þf: "mig", þgf: "mér" },
  þú: { key: "2sg", case: "nf", nf: "þú", þf: "þig", þgf: "þér" },
  þig: { key: "2sg", case: "þf", nf: "þú", þf: "þig", þgf: "þér" },
  þér: { key: "2sg", case: "þgf", nf: "þú", þf: "þig", þgf: "þér" },
  honum: { key: "3sgm", case: "þgf", nf: "hann", þf: "hann", þgf: "honum" },
  hún: { key: "3sgf", case: "nf", nf: "hún", þf: "hana", þgf: "henni" },
  hana: { key: "3sgf", case: "þf", nf: "hún", þf: "hana", þgf: "henni" },
  henni: { key: "3sgf", case: "þgf", nf: "hún", þf: "hana", þgf: "henni" },
  við: { key: "1pl", case: "nf", nf: "við", þf: "okkur", þgf: "okkur" },
  þið: { key: "2pl", case: "nf", nf: "þið", þf: "ykkur", þgf: "ykkur" },
  okkur: { key: "1pl", case: "obl", nf: "við", þf: "okkur", þgf: "okkur" },
  ykkur: { key: "2pl", case: "obl", nf: "þið", þf: "ykkur", þgf: "ykkur" },
};

const NOM_SUBJECT_ONLY = new Set(["ég", "þú", "hann", "hún", "við", "þið", "þeir", "þær", "þau"]);
const CLAUSE_BREAK_WORDS = new Set(["og", "en", "eða", "sem", "þegar", "ef", "því", "þó", "að"]);
// Words that govern prepositional "að" (+ dative), so "að" after them is a preposition, not a clause break.
const PRE_AD_PREP_WORDS = new Set([
  "leita", "leitar", "leitum", "leituðu", "leitaðu", "leitað",
  "átt", "aðgangur", "aðgang", "áskrifandi",
]);
const CLAUSE_PREP_WORDS = new Set([
  "í", "á", "undir", "yfir", "við", "hjá", "frá", "til", "með", "fyrir", "eftir",
  "um", "af", "úr", "án", "vegna", "milli", "gegnum", "kringum", "að",
]);
// Time/duration nouns take accusative for habitual/duration time even with stative verbs ("er á kvöldin", "er í viku").
const TEMPORAL_NOUN_LEMMAS = new Set([
  "dagur", "nótt", "kvöld", "morgunn", "vika", "mánuður", "ár", "helgi",
  "vetur", "sumar", "vor", "haust", "tími", "stund", "klukkutími",
  "mínúta", "sekúnda", "tímabil", "túr",
]);
const WELLBEING_ADVERBS = new Set(["vel", "illa", "betur", "verr", "ágætlega", "frábærlega", "hörmulega", "lítið", "mjög"]);
const OPINION_COMPLEMENTS = new Set(["það", "þetta", "að", "hann", "hún", "þeir", "þær", "þau", "verðið", "þjónustan", "ferðin", "herbergið", "gott", "slæmt", "hátt", "lágt", "dýrt", "ódýrt", "frábært", "rétt", "rangt"]);
const OBJECT_PRONOUNS = new Set(["mig", "þig", "hann", "hana", "það", "okkur", "ykkur", "þá", "þær", "þau"]);
const HLAKKA_FINITE = {
  "1sg": { hlakkar: "hlakka", hlakkaði: "hlakkaði" },
  "2sg": { hlakkar: "hlakkar", hlakkaði: "hlakkaðir" },
  "1pl": { hlakkar: "hlökkum", hlakkaði: "hlökkuðum" },
};
const DUAL_PREPS = new Set(["í", "á", "undir", "yfir"]);
const TIME_DURATION_UNITS = new Set(["sekúndu", "sekúndur", "mínútu", "mínútur", "klukkutíma", "klukkustund", "klukkustundir", "tíma", "dag", "daga", "viku", "vikur", "mánuð", "mánuði", "ár", "nótt", "nætur"]);
const BIDA_FORMS = new Set(["bíða", "bíð", "bíður", "bíðum", "bíddu", "bíðið", "beið", "beðið"]);

function makeDiag(ruleId, category, severity, confidence, startTok, endTok, text, message, messageIs, suggest, replacement) {
  const safeToAutoFix = severity === "error" && replacement !== null && confidence >= 0.9;
  return {
    id: `${ruleId}:${startTok.start}:${endTok.end}`,
    ruleId,
    module: "syntax",
    category,
    severity,
    confidence,
    start: startTok.start,
    end: endTok.end,
    line: startTok.line,
    col: startTok.col,
    endLine: endTok.endLine,
    endCol: endTok.endCol,
    match: text.slice(startTok.start, endTok.end),
    message,
    messageIs,
    suggest,
    replacement,
    safeToAutoFix,
    source: "core",
  };
}

function splitClauses(sentTokens) {
  const clauses = [];
  let cur = [];
  for (let i = 0; i < sentTokens.length; i++) {
    const t = sentTokens[i];
    if (t.kind === "punct" && (t.raw === "," || t.raw === ";" || t.raw === ":")) {
      if (cur.length) clauses.push(cur);
      cur = [];
      continue;
    }
    if (t.kind === "word" && CLAUSE_BREAK_WORDS.has(t.lower) && cur.length > 0) {
      if (t.lower === "að") {
        // Keep prepositional "að" inside the same clause for frames like "leitum að", "í átt að", "aðgangur að".
        let prevWord = null;
        for (let k = cur.length - 1; k >= 0; k--) {
          if (cur[k].kind === "word" || cur[k].kind === "compound-hyphen") {
            prevWord = cur[k];
            break;
          }
        }
        if (prevWord && PRE_AD_PREP_WORDS.has(prevWord.lower)) {
          cur.push(t);
          continue;
        }
      }
      clauses.push(cur);
      cur = [t];
      continue;
    }
    cur.push(t);
  }
  if (cur.length) clauses.push(cur);
  return clauses;
}

function isWrongPronounCase(pron, spec, afterVerbWords) {
  if (spec.case === "þf") {
    if (pron.case === "þf" || pron.case === "obl") return false;
    if (pron.case === "þgf") return true;
    if (pron.case === "nf") {
      if (!spec.checkNom) return false;
      if (spec.requireAdClause) {
        return afterVerbWords.slice(0, 3).some((w) => w.lower === "að") && !OBJECT_PRONOUNS.has(afterVerbWords[0]?.lower);
      }
      return true;
    }
    return false;
  }
  if (spec.case === "þgf") {
    if (pron.case === "þgf" || pron.case === "obl") return false;
    if (pron.case === "þf") return true;
    if (pron.case === "nf") {
      if (spec.checkNom === false) return false;
      if (spec.checkNom === "opinion") {
        // Guard "Ég finnst ekki á listanum": require opinion complement after verb (skipping adverbs)
        const nonAdv = afterVerbWords.filter((w) => w.lower !== "ekki" && w.lower !== "alltaf" && w.lower !== "mjög");
        return Boolean(nonAdv[0] && OPINION_COMPLEMENTS.has(nonAdv[0].lower));
      }
      if (spec.checkNom === "wellbeing") {
        return afterVerbWords.slice(0, 3).some((w) => WELLBEING_ADVERBS.has(w.lower));
      }
      return Boolean(spec.checkNom);
    }
    return false;
  }
  if (spec.case === "nf") {
    // hlakka til
    return pron.case === "þf" || pron.case === "þgf" || pron.case === "obl";
  }
  return false;
}

function checkObliqueSubjectsInDoc(doc, frames) {
  const verbMap = new Map();
  for (const spec of frames.obliqueVerbs ?? []) {
    for (const f of spec.forms) verbMap.set(f.toLowerCase(), spec);
  }
  const auxSet = new Set(frames.auxiliaries ?? []);
  const advSet = new Set(frames.adverbs ?? []);
  const out = [];

  for (const sent of doc.sentences) {
    if (sent.inQuote || sent.lang === "en" || sent.lang === "da") continue;
    const sentToks = doc.tokens.slice(sent.tokenStart, sent.tokenEnd);
    const sentWords = sentToks.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");
    const clauses = splitClauses(sentToks);

    for (const clause of clauses) {
      const words = clause.filter((t) => t.kind === "word" || t.kind === "compound-hyphen");
      if (words.length < 2) continue;

      // Strip leading clause connector (og/en/eða/að/þegar/ef/því/þó)
      let startIdx = 0;
      if (CLAUSE_BREAK_WORDS.has(words[0].lower)) startIdx = 1;
      const cw = words.slice(startIdx);
      if (cw.length < 2) continue;

      let matched = null;

      // Pattern 1 (SVO): [Pronoun] [0..1 Aux] [0..3 Adverbs] [Target Verb]
      const p0 = PRONOUNS[cw[0].lower];
      if (p0) {
        let j = 1;
        let hasAux = false;
        if (j < cw.length && auxSet.has(cw[j].lower)) {
          hasAux = true;
          j++;
        }
        let advCount = 0;
        while (j < cw.length && advCount < 3 && advSet.has(cw[j].lower)) {
          j++;
          advCount++;
        }
        if (j < cw.length && verbMap.has(cw[j].lower)) {
          matched = {
            pronTok: cw[0],
            pron: p0,
            verbTok: cw[j],
            spec: verbMap.get(cw[j].lower),
            hasAux,
            afterVerbWords: cw.slice(j + 1),
          };
        }
      }

      // Pattern 2 (V2 inverted / question): [0..3 fronted non-subject words] [Target Verb or Aux] [Pronoun] [0..3 Adv] [Supine?]
      if (!matched) {
        for (let vIdx = 0; vIdx < Math.min(4, cw.length - 1); vIdx++) {
          const cand = cw[vIdx];
          // Reject if an earlier nominative pronoun subject already stands before the finite verb ("Hún sagði mér...")
          if (cw.slice(0, vIdx).some((w) => NOM_SUBJECT_ONLY.has(w.lower))) break;

          const nextPron = PRONOUNS[cw[vIdx + 1]?.lower];
          if (!nextPron) continue;

          if (verbMap.has(cand.lower)) {
            matched = {
              pronTok: cw[vIdx + 1],
              pron: nextPron,
              verbTok: cand,
              spec: verbMap.get(cand.lower),
              hasAux: false,
              afterVerbWords: cw.slice(vIdx + 2),
            };
            break;
          }
          if (auxSet.has(cand.lower)) {
            let k = vIdx + 2;
            let advCount = 0;
            while (k < cw.length && advCount < 3 && advSet.has(cw[k].lower)) {
              k++;
              advCount++;
            }
            if (k < cw.length && verbMap.has(cw[k].lower)) {
              matched = {
                pronTok: cw[vIdx + 1],
                pron: nextPron,
                verbTok: cw[k],
                spec: verbMap.get(cw[k].lower),
                hasAux: true,
                afterVerbWords: cw.slice(k + 1),
              };
              break;
            }
          }
        }
      }

      if (!matched) continue;
      const { pronTok, pron, verbTok, spec, hasAux, afterVerbWords } = matched;

      // Mandatory particle guard ("bjóða við" vs "Hann býður þér kaffi")
      if (spec.requireParticle) {
        const hasParticle = afterVerbWords.slice(0, 3).some((w) => w.lower === spec.requireParticle);
        if (!hasParticle) continue;
      }
      // Mandatory að-clause guard for impersonal "minna" (protects "Þú minnir mig á fundinn")
      // Check sentence-level words right after verbTok since splitClauses breaks on "að".
      if (spec.requireAdClause) {
        const sentVerbIdx = sentWords.findIndex((w) => w.id === verbTok.id);
        const sentAfter = sentVerbIdx >= 0 ? sentWords.slice(sentVerbIdx + 1, sentVerbIdx + 4) : afterVerbWords;
        const hasAd = sentAfter.some((w) => w.lower === "að");
        if (!hasAd || OBJECT_PRONOUNS.has(sentAfter[0]?.lower)) continue;
      }
      if (!isWrongPronounCase(pron, spec, afterVerbWords)) continue;

      // Special rewrite for "mér hlakkar til" -> "ég hlakka til" (only adjacent SVO without aux or inline markup)
      if (spec.lemma === "hlakka til") {
        const verbFix = !hasAux && HLAKKA_FINITE[pron.key]?.[verbTok.lower];
        const fixedPron = keepCase(pronTok.raw, pron.nf);
        const gap = pronTok.id + 1 === verbTok.id ? doc.text.slice(pronTok.end, verbTok.start) : "";
        if (verbFix && pronTok.id + 1 === verbTok.id && /^[ \t]+$/.test(gap)) {
          const repl = `${fixedPron}${gap}${verbFix}`;
          out.push(
            makeDiag(
              "syntax/oblique-subject/hlakka",
              "oblique-subject",
              "error",
              0.96,
              pronTok,
              verbTok,
              doc.text,
              `"hlakka til" takes a nominative subject ("${repl}").`,
              `„hlakka til“ tekur nefnifallsfrumlag: „${repl}“.`,
              repl,
              repl,
            ),
          );
        } else {
          out.push(
            makeDiag(
              "syntax/oblique-subject/hlakka",
              "oblique-subject",
              "error",
              0.92,
              pronTok,
              pronTok,
              doc.text,
              `"hlakka til" takes a nominative subject ("${fixedPron}").`,
              `„hlakka til“ tekur nefnifallsfrumlag: „${fixedPron}“.`,
              fixedPron,
              null,
            ),
          );
        }
        continue;
      }

      const target = keepCase(pronTok.raw, pron[spec.case]);
      const caseNameEn = spec.case === "þf" ? "accusative" : "dative";
      const caseNameIs = spec.case === "þf" ? "þolfallsfrumlag" : "þágufallsfrumlag";
      out.push(
        makeDiag(
          `syntax/oblique-subject/${spec.lemma.replace(/\s+/g, "-")}`,
          "oblique-subject",
          "error",
          0.96,
          pronTok,
          pronTok,
          doc.text,
          `"${spec.lemma}" takes an ${caseNameEn} subject in standard Icelandic ("${target}", not "${pronTok.raw}").`,
          `Sögnin „${spec.lemma}“ tekur ${caseNameIs} („${target}“, ekki „${pronTok.raw}“).`,
          target,
          target,
        ),
      );
    }
  }
  return out;
}

function inflectTargetCase(analysis, targetCase, headIndex) {
  if (!analysis || !headIndex) return null;
  const paradigm = headIndex.byLemma.get(analysis.head.toLowerCase());
  if (!paradigm) return null;
  const quad =
    analysis.number === "pl"
      ? analysis.definite
        ? paradigm.plDef
        : paradigm.plIndef
      : analysis.definite
        ? paradigm.sgDef
        : paradigm.sgIndef;
  if (!quad || !quad[targetCase]) return null;
  return keepCase(analysis.surface, (analysis.prefix || "") + quad[targetCase]);
}

function checkPrepositionsAndV2(doc, { headIndex, frames, names, checkFixedPreps, checkDualCasePreps, checkV2Order }) {
  const fixedAcc = new Set(frames.fixedAccPreps ?? []);
  const fixedDat = new Set(frames.fixedDatPreps ?? []);
  const goalVerbs = new Set(frames.goalVerbs ?? []);
  const stativeVerbs = new Set(frames.stativeVerbs ?? []);
  const motionParticiples = new Set(frames.motionParticiples ?? []);
  const activityVerbs = new Set(frames.activityMotionVerbs ?? []);
  const idioms = new Set(frames.idiomAllowlist ?? []);
  const frontedTime = frames.frontedTimePhrases ?? [];
  const v2Verbs = new Set(frames.v2FiniteVerbs ?? []);
  const out = [];

  for (const sent of doc.sentences) {
    if (sent.lang === "en" || sent.lang === "da") continue;
    const toks = doc.tokens.slice(sent.tokenStart, sent.tokenEnd);
    const words = toks.filter((t) => t.kind === "word" || t.kind === "compound-hyphen" || t.kind === "number" || t.kind === "abbrev");

    // A. Fronted time phrase V2 main-clause warning ("Í dag ég fór ...")
    if (checkV2Order && !sent.inQuote && words.length >= 4) {
      for (const phrase of frontedTime) {
        const len = phrase.length;
        if (words.length >= len + 2 && phrase.every((p, idx) => words[idx].lower === p)) {
          const subj = words[len];
          const verb = words[len + 1];
          if (NOM_SUBJECT_ONLY.has(subj.lower) && v2Verbs.has(verb.lower)) {
            const suggest = `${words.slice(0, len).map((w) => w.raw).join(" ")} ${verb.raw} ${subj.lower}`;
            out.push(
              makeDiag(
                "syntax/v2-order",
                "preposition-case",
                "warning",
                0.85,
                words[0],
                verb,
                doc.text,
                `Icelandic main clauses put the finite verb in second position (V2): "${suggest}".`,
                `Í aðalsetningu kemur persónubeygð sögn í öðru sæti: „${suggest}“.`,
                suggest,
                null,
              ),
            );
            break;
          }
        }
      }
    }

    // B. Preposition and duration frames within clauses
    const clauses = splitClauses(toks);
    for (const clause of clauses) {
      const cw = clause.filter((t) => t.kind === "word" || t.kind === "compound-hyphen" || t.kind === "number" || t.kind === "abbrev");
      if (cw.length < 2) continue;

      // Scan clause verb semantics once and remember the governing verb position
      let clauseGoal = false;
      let clauseStative = false;
      let clauseActivity = false;
      let clauseVerbLower = "";
      let clauseVerbIdx = -1;
      for (let i = 0; i < cw.length; i++) {
        const w = cw[i].lower;
        if (activityVerbs.has(w)) {
          clauseActivity = true;
          clauseVerbLower = w;
          clauseVerbIdx = i;
          break;
        }
        if (goalVerbs.has(w)) {
          clauseGoal = true;
          clauseVerbLower = w;
          if (clauseVerbIdx === -1) clauseVerbIdx = i;
        }
        if (stativeVerbs.has(w)) {
          // Copula-participle guard: "er kominn í húsið", "er farin í kerfið" -> goal, NOT stative!
          const hasMotionPart = cw.slice(i + 1, i + 4).some((t) => motionParticiples.has(t.lower));
          if (hasMotionPart) {
            clauseGoal = true;
            if (clauseVerbIdx === -1) clauseVerbIdx = i;
          } else {
            clauseStative = true;
            if (!clauseVerbLower) clauseVerbLower = w;
            if (clauseVerbIdx === -1) clauseVerbIdx = i;
          }
        }
      }

      let seenPostVerbPrep = false;
      for (let i = 0; i < cw.length; i++) {
        const w = cw[i];

        // 1. Duration after bíða: "Bíddu fyrir 5 mínútur" -> "í" (preserve "fyrir kl. 5", "fyrir 5 mínútum")
        if (checkFixedPreps && BIDA_FORMS.has(w.lower) && cw[i + 1]?.lower === "fyrir" && cw[i + 2] && cw[i + 3]) {
          const fyrirTok = cw[i + 1];
          const qtyTok = cw[i + 2];
          const unitTok = cw[i + 3];
          if (
            qtyTok.lower !== "kl." &&
            qtyTok.lower !== "klukkan" &&
            TIME_DURATION_UNITS.has(unitTok.lower) &&
            !unitTok.lower.endsWith("um")
          ) {
            out.push(
              makeDiag(
                "syntax/duration-bida",
                "preposition-case",
                "error",
                0.95,
                fyrirTok,
                fyrirTok,
                doc.text,
                `Duration after "${w.raw}" takes "í", not "fyrir" ("${w.raw} í ${qtyTok.raw} ${unitTok.raw}").`,
                `Lengd biðar tekur forsetninguna „í“, ekki „fyrir“ („${w.raw} í ${qtyTok.raw} ${unitTok.raw}“).`,
                "í",
                keepCase(fyrirTok.raw, "í"),
              ),
            );
            continue;
          }
        }

        // 2. Wrong preposition "áskrifandi til" -> "áskrifandi að"
        if (checkFixedPreps && w.lower === "áskrifandi" && cw[i + 1]?.lower === "til") {
          const tilTok = cw[i + 1];
          out.push(
            makeDiag(
              "syntax/fixed-prep/askrifandi-til",
              "preposition-case",
              "error",
              0.96,
              w,
              tilTok,
              doc.text,
              `"áskrifandi" governs "að" (+ dative), not "til" ("áskrifandi að ...").`,
              `„áskrifandi“ tekur forsetninguna „að“ (+ þágufall), ekki „til“.`,
              "áskrifandi að (+ þgf.)",
              null, // complement noun also shifts from genitive to dative, so never blind auto-replace
            ),
          );
          continue;
        }

        // 3. Tier 1 fixed multi-word prepositions (check 3-word and 2-word frames)
        if (checkFixedPreps && headIndex) {
          let frameLen = 0;
          let requiredCase = null;
          const tri = i + 2 < cw.length ? `${cw[i].lower} ${cw[i + 1].lower} ${cw[i + 2].lower}` : "";
          const bi = i + 1 < cw.length ? `${cw[i].lower} ${cw[i + 1].lower}` : "";
          if (fixedAcc.has(tri)) {
            frameLen = 3;
            requiredCase = "þf";
          } else if (fixedDat.has(tri)) {
            frameLen = 3;
            requiredCase = "þgf";
          } else if (fixedAcc.has(bi)) {
            frameLen = 2;
            requiredCase = "þf";
          } else if (fixedDat.has(bi)) {
            frameLen = 2;
            requiredCase = "þgf";
          }

          if (requiredCase && i + frameLen < cw.length) {
            const nounTok = cw[i + frameLen];
            if (nounTok.kind === "word" || nounTok.kind === "compound-hyphen") {
              const analyses = analyzeNoun(nounTok.raw, { headIndex, names });
              if (analyses.length > 0) {
                const alreadyValid = analyses.some((a) => a.cases.includes(requiredCase));
                const wrongCase = requiredCase === "þf" ? "þgf" : "þf";
                const clearlyWrong = analyses.every((a) => a.cases.includes(wrongCase) && !a.cases.includes(requiredCase));
                if (!alreadyValid && clearlyWrong) {
                  const target = inflectTargetCase(analyses[0], requiredCase, headIndex);
                  const frameText = cw.slice(i, i + frameLen).map((t) => t.raw).join(" ");
                  if (target) {
                    out.push(
                      makeDiag(
                        "syntax/fixed-prep",
                        "preposition-case",
                        "error",
                        0.95,
                        nounTok,
                        nounTok,
                        doc.text,
                        `"${frameText}" governs ${requiredCase === "þf" ? "accusative" : "dative"} ("${frameText} ${target}").`,
                        `„${frameText}“ stýrir ${requiredCase === "þf" ? "þolfalli" : "þágufalli"} („${frameText} ${target}“).`,
                        target,
                        target,
                      ),
                    );
                  }
                }
              }
            }
            if (clauseVerbIdx >= 0 && i >= clauseVerbIdx) seenPostVerbPrep = true;
            i += frameLen; // skip past the fixed multi-word frame so dual-case doesn't double-check its interior
            continue;
          }
        }

        // 4. Tier 2 dual-case prepositions (í, á, undir, yfir) governed by clear goal vs stative verb
        if (checkDualCasePreps && headIndex && DUAL_PREPS.has(w.lower) && i + 1 < cw.length) {
          const isPostVerb = clauseVerbIdx >= 0 && i > clauseVerbIdx;
          const alreadyHadPrep = seenPostVerbPrep;
          if (isPostVerb) seenPostVerbPrep = true;
          if (clauseActivity) continue; // abstain on hlaupa/ganga/keyra/synda/fljúga
          // Abstain on fronted PPs, chained secondary PPs ("setti bókina á borðið [í herberginu]",
          // "er í húsinu [á kvöldin]"), or distant attachments where attachment is ambiguous.
          if (!isPostVerb || alreadyHadPrep || i - clauseVerbIdx > 4) continue;
          const nounTok = cw[i + 1];
          if (nounTok.kind !== "word" && nounTok.kind !== "compound-hyphen") continue;

          // Idiom allowlist
          const biIdiom = `${w.lower} ${nounTok.lower}`;
          if (idioms.has(biIdiom)) continue;

          // Bare "í símanum" / "í símann" without explicit svara/tala verb stays unflagged (Track 2 Q02)
          if (w.lower === "í" && (nounTok.lower === "símanum" || nounTok.lower === "símann")) {
            if (!["svara", "svaraðu", "svarið", "svarar", "svörum", "svaraði", "tala", "talar", "tölum", "talaði", "talaðu"].includes(clauseVerbLower)) {
              continue;
            }
          }

          let requiredCase = null;
          if (clauseGoal && !clauseStative) requiredCase = "þf";
          else if (clauseStative && !clauseGoal) requiredCase = "þgf";
          if (!requiredCase) continue;

          const analyses = analyzeNoun(nounTok.raw, { headIndex, names });
          if (!analyses.length) continue;
          // Temporal nouns ("á kvöldin", "í viku", "á morgnana") take accusative for duration/habitual time.
          if (analyses.some((a) => TEMPORAL_NOUN_LEMMAS.has(a.head.toLowerCase()) || TEMPORAL_NOUN_LEMMAS.has(a.lemma.toLowerCase()))) {
            continue;
          }
          const alreadyValid = analyses.some((a) => a.cases.includes(requiredCase));
          const opposite = requiredCase === "þf" ? "þgf" : "þf";
          const strictlyOpposite = analyses.every((a) => a.cases.includes(opposite) && !a.cases.includes(requiredCase));
          if (alreadyValid || !strictlyOpposite) continue;

          const target = inflectTargetCase(analyses[0], requiredCase, headIndex);
          if (!target) continue;
          out.push(
            makeDiag(
              "syntax/dual-case-prep",
              "preposition-case",
              "error",
              0.93,
              nounTok,
              nounTok,
              doc.text,
              `"${w.raw} ${nounTok.raw}" should be ${requiredCase === "þf" ? "accusative (goal)" : "dative (location)"}: "${w.raw} ${target}".`,
              `Forsetningin „${w.raw}“ tekur hér ${requiredCase === "þf" ? "þolfall (hreyfing/stefna)" : "þágufall (staður)"}: „${w.raw} ${target}“.`,
              target,
              target,
            ),
          );
          continue;
        }

        if (clauseVerbIdx >= 0 && i > clauseVerbIdx && CLAUSE_PREP_WORDS.has(w.lower)) {
          seenPostVerbPrep = true;
        }
      }
    }
  }
  return out;
}

/**
 * Run Module 3 syntax checks (oblique-subject verbs, fixed/dual-case prepositions,
 * duration bíða and fronted-time V2 order).
 */
export function checkSyntax(
  docOrText,
  {
    headIndex = null,
    frames = {},
    names = [],
    checkDualCasePreps = true,
    checkObliqueSubjects = true,
    checkFixedPreps = true,
    checkV2Order = true,
  } = {},
) {
  const doc = typeof docOrText === "string" ? tokenize(docOrText) : docOrText;
  const out = [];
  if (checkObliqueSubjects) {
    out.push(...checkObliqueSubjectsInDoc(doc, frames));
  }
  if (checkFixedPreps || checkDualCasePreps || checkV2Order) {
    out.push(
      ...checkPrepositionsAndV2(doc, {
        headIndex,
        frames,
        names,
        checkFixedPreps,
        checkDualCasePreps,
        checkV2Order,
      }),
    );
  }
  return out.sort((a, b) => a.start - b.start);
}
