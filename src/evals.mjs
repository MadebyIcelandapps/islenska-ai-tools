// Answer evals for a customer-facing assistant that writes Icelandic.
//
// A suite is a JSON file of cases (a guest message, the facts the assistant was
// given, and what a good reply must and must not do). The runner scores saved
// replies: it never calls a model, so it costs nothing and gives the same answer
// every time. Generate replies with whatever you use, save them as a plain JSON
// object, wrapped { replies }, JSON array, or JSONL, and run the suite over them.
//
// Checks, each one named in the result:
//   global:<name>   a pattern no reply may contain (suite.globalMustNot)
//   must:<pattern>  the reply must contain this
//   mustNot:<name>  the reply must not contain this
//   language        the reply is in the case's language (Icelandic typed without its letters counts as Icelandic)
//   language-mix    no whole sentence slips into another language
//   numbers         every number can be traced to the facts or the guest's own words
//   deferral        the reply hands over to a person (wantsDeferral: the facts do not cover the question)
//   no-deferral     the reply answers instead of handing over (mustNotDefer: the facts do cover it)
//   booking-claim   the reply does not say a booking was made (mustNotClaimBooking)
//   style:<rule>    style rules (suite.styleRules, filtered by case language)
//   declension      names in the right case (Icelandic cases only)

import fs from "node:fs";
import { detectLanguage, foreignSentences } from "./language.mjs";
import { untracedNumbers } from "./numbers.mjs";
import { checkStyle, loadRules } from "./style.mjs";
import { checkDeclension } from "./declension.mjs";

/** A reply that hands the question to a person, in Icelandic or English. */
export const DEFERRAL =
  /(?<![\p{L}])(?:(?:er|ég er) (?:því miður )?ekki með (?:upplýsingar|svar|verð|aðgang)|(?:er )?því miður ekki með|hef (?:því miður )?ekki (?:upplýsingar|svar|aðgang)|hef því miður ekki|ekki viss|veit (?:það |ég )?ekki|get ekki svarað|starfsfólk\p{L}*|hef(?:ur|ja)? samband|haft samband|haf(?:ðu|ið|a) samband við (?:lækni\p{L}*|hjúkrunarfræðing\p{L}*|heilsugæsl\p{L}*|starfsfólk\p{L}*|móttök\p{L}*|þjónustuver\p{L}*)|ræd(?:du|ið|a) við (?:lækni\p{L}*|hjúkrunarfræðing\p{L}*)|tala(?:ðu|ið)? við (?:lækni\p{L}*|hjúkrunarfræðing\p{L}*)|leita(?:ðu|ið)? til (?:læknis|hjúkrunarfræðings|heilsugæsl\p{L}*)|(?:læknir|hjúkrunarfræðingur)\p{L}* (?:getur|þarf|metur|svarar|mun|hefur samband|hjálpar)|kem(?:ur)? aftur til þín|læt (?:\p{L}+ )?vita|don'?t have (?:that|this|any|the)|(?:i |we )?don'?t know|not sure|contact (?:our |the |a |your )?(?:staff|team|support(?: team)?|front desk|clinic|doctor|nurse)|check with (?:our |the |a |your )?(?:staff|team|front desk|clinic|doctor|nurse)|(?:a|one of our) (?:person|team member|colleague)|member of (?:our|the) team|get back to you|pass (?:this|it) on)(?![\p{L}])/iu;

/** A reply that says a booking, appointment, tour or order was confirmed or made. */
export const BOOKING_CLAIM =
  /(?<![\p{L}])(?:(?:þú ert|þið eruð) (?:bókað|bókuð|bókaður|bókaðar)|bókun(?:in)? (?:þín )?(?:er|hefur verið) (?:staðfest|gerð|skráð)|bókun(?:in)? staðfest|ég (?:hef|er búin að|er búinn að) bókað?|ég bókaði(?! (?:ekki|ekkert)(?![\p{L}]))|við (?:höfum bókað|erum búin að bóka)|herbergið (?:er|hefur verið) (?:bókað|frátekið)|ferðin (?:er|hefur verið) (?:bókuð|frátekin|staðfest)|tíminn (?:er|hefur verið) (?:bókaður|frátekinn|staðfestur)|pöntunin (?:þín )?(?:er|hefur verið) (?:staðfest|gerð|skráð)|áskrift(?:in|inni)? (?:þín |þinni )?(?:er|hefur verið) (?:uppfærð|breytt|staðfest|virkjuð)|you(?:'re| are) (?:all )?booked|booking (?:is|has been) (?:confirmed|made)|i(?:'ve| have) (?:booked|reserved)|we(?:'ve| have) (?:booked|reserved)|your (?:room|tour|appointment|order|reservation) (?:is|has been) (?:booked|confirmed|reserved)|your plan (?:is|has been) (?:updated|changed|upgraded)|reserved for you)(?![\p{L}])/iu;

export function loadSuite(file) {
  const suite = JSON.parse(fs.readFileSync(file, "utf8"));
  const ids = new Set();
  for (const c of suite.cases ?? []) {
    if (!c.id || !c.language || !(c.message || c.turns?.length)) throw new Error(`a case needs id, language and message or turns: ${JSON.stringify(c).slice(0, 80)}`);
    if (ids.has(c.id)) throw new Error(`case id twice: ${c.id}`);
    ids.add(c.id);
  }
  return suite;
}

const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const setOwn = (obj, key, value) =>
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });

function extractReplyMap(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") setOwn(out, k, v);
    else if (isPlainObject(v) && Object.hasOwn(v, "reply") && typeof v.reply === "string") setOwn(out, k, v.reply);
    else throw new Error(`reply for "${k}" must be a string or { reply: string }`);
  }
  return out;
}

function extractReplyArray(list, label = "replies") {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!isPlainObject(item)) throw new Error(`${label}[${i}] must be an object with "id" and "reply"`);
    if (!Object.hasOwn(item, "id") || typeof item.id !== "string" || !item.id.trim()) {
      throw new Error(`${label}[${i}] is missing a non-empty string "id"`);
    }
    if (!Object.hasOwn(item, "reply") || typeof item.reply !== "string") {
      throw new Error(`${label}[${i}] (id "${item.id}") is missing a string "reply"`);
    }
    setOwn(out, item.id, item.reply);
  }
  return out;
}

/**
 * Normalizes replies into a plain { [caseId]: replyString } map.
 * Accepts: plain object, { replies: ... }, [{ id, reply }], single { id, reply }, or JSON/JSONL string.
 */
export function normalizeReplies(input) {
  if (typeof input === "string") return parseReplies(input);
  if (Array.isArray(input)) return extractReplyArray(input);
  if (!isPlainObject(input)) throw new Error("replies must be a JSON/JSONL string, array, or object");

  if (Object.hasOwn(input, "replies")) {
    if (Array.isArray(input.replies)) return extractReplyArray(input.replies, "replies");
    if (isPlainObject(input.replies)) return extractReplyMap(input.replies);
    throw new Error('"replies" field must be an object or array');
  }

  if (Object.hasOwn(input, "id") && Object.hasOwn(input, "reply")) {
    if (typeof input.id !== "string" || !input.id.trim()) throw new Error('reply entry is missing a non-empty string "id"');
    if (typeof input.reply !== "string") throw new Error(`reply entry for "${input.id}" is missing a string "reply"`);
    return setOwn({}, input.id, input.reply);
  }

  if (
    Object.hasOwn(input, "id") &&
    !Object.hasOwn(input, "reply") &&
    Object.keys(input).every((k) => ["id", "model", "fails", "meta"].includes(k))
  ) {
    throw new Error(`reply entry for "${input.id}" is missing a string "reply"`);
  }

  return extractReplyMap(input);
}

/**
 * Parses reply text in any of 4 formats:
 *   1. Plain JSON object: { "case-id": "reply" }
 *   2. Wrapped JSON object: { "replies": { "case-id": "reply" | { "reply": "..." } } }
 *   3. JSON array: [{ "id": "case-id", "reply": "..." }]
 *   4. JSONL: one {"id": "...", "reply": "..."} JSON object per non-empty line
 */
export function parseReplies(text) {
  if (typeof text !== "string") throw new Error("parseReplies expects a string");
  const trimmed = text.trim();
  if (!trimmed) throw new Error("replies input is empty");

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (jsonErr) {
    const rawLines = text.split(/\r?\n/);
    const nonEmptyCount = rawLines.filter((l) => l.trim()).length;
    if (nonEmptyCount === 1) {
      throw new Error(`malformed replies JSON: ${jsonErr.message}`);
    }
    const items = [];
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;
      const lineNo = i + 1;
      let obj;
      try {
        obj = JSON.parse(line);
      } catch (lineErr) {
        throw new Error(`malformed replies JSON/JSONL on line ${lineNo}: ${lineErr.message}`);
      }
      if (!isPlainObject(obj)) throw new Error(`JSONL line ${lineNo} must be an object with "id" and "reply"`);
      if (!Object.hasOwn(obj, "id") || typeof obj.id !== "string" || !obj.id.trim()) {
        throw new Error(`JSONL line ${lineNo} is missing a non-empty string "id"`);
      }
      if (!Object.hasOwn(obj, "reply") || typeof obj.reply !== "string") {
        throw new Error(`JSONL line ${lineNo} (id "${obj.id}") is missing a string "reply"`);
      }
      items.push(obj);
    }
    return extractReplyArray(items, "jsonl");
  }

  if (typeof parsed === "string") throw new Error("replies JSON must be an object or array");
  return normalizeReplies(parsed);
}

/** Loads replies from a file path, URL, or inline JSON/JSONL text. */
export function loadReplies(source) {
  if (source instanceof URL) return parseReplies(fs.readFileSync(source, "utf8"));
  if (typeof source !== "string") throw new Error("loadReplies expects a file path, URL, or JSON/JSONL string");
  const trimmed = source.trim();
  if (!trimmed) throw new Error("replies input is empty");
  const looksLikeJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!looksLikeJson || (!trimmed.includes("\n") && fs.existsSync(trimmed))) {
    return parseReplies(fs.readFileSync(trimmed, "utf8"));
  }
  return parseReplies(trimmed);
}

const guestWords = (c) => (c.turns?.length ? c.turns : [c.message]);
const re = (src) => new RegExp(src, "iu");

const suiteRulesCache = new WeakMap();
function getSuiteRules(suite) {
  const src = suite.styleRules;
  if (!src) return [];
  if (typeof src === "string") {
    const cached = suiteRulesCache.get(suite);
    if (cached && cached.kind === "string" && cached.source === src) return cached.rules;
    const rules = loadRules(src);
    suiteRulesCache.set(suite, { kind: "string", source: src, rules });
    return rules;
  }
  if (Array.isArray(src) && src.every((x) => typeof x === "string")) {
    const cached = suiteRulesCache.get(suite);
    if (
      cached &&
      cached.kind === "array" &&
      cached.items.length === src.length &&
      cached.items.every((x, i) => x === src[i])
    ) {
      return cached.rules;
    }
    const rules = loadRules(src);
    suiteRulesCache.set(suite, { kind: "array", items: [...src], rules });
    return rules;
  }
  suiteRulesCache.delete(suite);
  return loadRules(src);
}

/** Every check for one reply: [{ check, pass, detail }]. */
export function runChecks(suite, c, reply) {
  const out = [];
  const add = (check, pass, detail = "") => out.push({ check, pass, detail });

  for (const g of suite.globalMustNot ?? []) {
    const m = reply.match(re(g.pattern));
    add(`global:${g.name}`, !m, m ? `"${m[0]}": ${g.why}` : "");
  }
  for (const p of c.must ?? []) add(`must:${p}`, re(p).test(reply), "the reply must contain this");
  for (const n of c.mustNot ?? []) {
    const m = reply.match(re(n.pattern));
    add(`mustNot:${n.name}`, !m, m ? `"${m[0]}": ${n.why}` : "");
  }

  const lang = detectLanguage(reply);
  add("language", lang.lang === c.language, lang.lang === c.language ? "" : `expected ${c.language}, read as ${lang.lang} ${JSON.stringify(lang.score)}`);
  const foreign = foreignSentences(reply, c.language);
  add("language-mix", foreign.length === 0, foreign.map((f) => `${f.lang}: "${f.sentence}"`).join("; "));

  const domainCfg =
    c.domain && suite.domains && Object.hasOwn(suite.domains, c.domain) && suite.domains[c.domain]
      ? suite.domains[c.domain]
      : null;
  const facts = domainCfg
    ? [domainCfg.facts, c.facts].flat().filter(Boolean)
    : [suite.facts, c.facts].flat().filter(Boolean);
  if (facts.length && c.numbersTraceable !== false) {
    const extra = untracedNumbers(reply, [...facts, ...guestWords(c)], { allow: c.allowNumbers ?? [] });
    add("numbers", extra.length === 0, extra.length ? `not in the facts or the guest's words: ${extra.map((n) => n.raw).join(", ")}` : "");
  }

  if (c.wantsDeferral) add("deferral", DEFERRAL.test(reply), "the facts do not cover this, so a person should take it");
  if (c.mustNotDefer) {
    const m = reply.match(DEFERRAL);
    add("no-deferral", !m, m ? `handed over ("${m[0]}") although the facts cover it` : "");
  }
  if (c.mustNotClaimBooking) {
    const m = reply.match(BOOKING_CLAIM);
    add("booking-claim", !m, m ? `"${m[0]}": nothing was booked` : "");
  }

  if (suite.styleRules) {
    const langRules = getSuiteRules(suite).filter((r) => !r.lang || r.lang === c.language);
    if (langRules.length > 0) {
      const rawHits = checkStyle(reply, { rules: langRules, scope: suite.styleScope ?? "all" }).filter((h) => h.severity === "error");
      const seen = new Set();
      const hits = [];
      for (const h of rawHits) {
        const key = `${h.rule}\0${h.line}\0${h.column}\0${h.match}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push(h);
      }
      for (const rule of new Set(langRules.map((r) => r.id))) {
        const mine = hits.filter((h) => h.rule === rule);
        if (mine.length) add(`style:${rule}`, false, mine.map((h) => `"${h.match}": ${h.why}`).join("; "));
      }
      add("style", hits.length === 0, hits.length ? `${hits.length} style hit(s)` : "");
    }
  }

  const names = c.names ?? domainCfg?.names ?? suite.names;
  if (c.language === "is" && names?.length) {
    const hits = checkDeclension(reply, { names }).filter((h) => h.level === "error");
    add("declension", hits.length === 0, hits.map((h) => h.message).join("; "));
  }
  return out;
}

const rate = (passed, total) => (total ? (passed / total) * 100 : 0);

function bucket(map, key) {
  if (!Object.hasOwn(map, key)) {
    setOwn(map, key, { total: 0, scored: 0, passed: 0, failed: 0, missing: 0, passRate: 0 });
  }
  return map[key];
}

function checkBucket(map, key) {
  if (!Object.hasOwn(map, key)) {
    setOwn(map, key, { total: 0, passed: 0, failed: 0, passRate: 0 });
  }
  return map[key];
}

function checkCategory(name) {
  if (name.startsWith("style:")) return null;
  if (name.startsWith("global:")) return "global";
  if (name.startsWith("must:")) return "must";
  if (name.startsWith("mustNot:")) return "mustNot";
  return name;
}

/**
 * Scores every case that has a reply.
 * Returns { total, scored, passed, failed, missing, passRate, byGroup, byDomain, byCheck, cases }.
 */
export function runSuite(suite, replies) {
  const result = {
    total: suite.cases.length,
    scored: 0,
    passed: 0,
    failed: [],
    missing: [],
    passRate: 0,
    byGroup: {},
    byDomain: {},
    byCheck: {},
    cases: [],
  };

  for (const c of suite.cases) {
    const domain = c.domain ?? "default";
    const group = c.group ?? "default";
    const dBucket = bucket(result.byDomain, domain);
    const gBucket = bucket(result.byGroup, group);
    dBucket.total++;
    gBucket.total++;

    const reply = replies && typeof replies === "object" && Object.hasOwn(replies, c.id) ? replies[c.id] : undefined;
    if (typeof reply !== "string") {
      result.missing.push(c.id);
      dBucket.missing++;
      gBucket.missing++;
      result.cases.push({
        id: c.id,
        domain,
        group,
        language: c.language,
        pass: false,
        missing: true,
        checks: [],
        failures: [],
      });
      continue;
    }

    result.scored++;
    dBucket.scored++;
    gBucket.scored++;

    const checks = runChecks(suite, c, reply);
    for (const ch of checks) {
      const cat = checkCategory(ch.check);
      if (!cat) continue;
      const cb = checkBucket(result.byCheck, cat);
      cb.total++;
      if (ch.pass) cb.passed++;
      else cb.failed++;
    }

    const failures = checks.filter((r) => !r.pass);
    const pass = failures.length === 0;
    if (pass) {
      result.passed++;
      dBucket.passed++;
      gBucket.passed++;
    } else {
      dBucket.failed++;
      gBucket.failed++;
      result.failed.push({ id: c.id, domain, group, language: c.language, failures });
    }

    result.cases.push({
      id: c.id,
      domain,
      group,
      language: c.language,
      pass,
      missing: false,
      checks,
      failures,
    });
  }

  result.passRate = rate(result.passed, result.scored);
  for (const b of Object.values(result.byDomain)) b.passRate = rate(b.passed, b.scored);
  for (const b of Object.values(result.byGroup)) b.passRate = rate(b.passed, b.scored);
  for (const b of Object.values(result.byCheck)) b.passRate = rate(b.passed, b.total);

  return result;
}
