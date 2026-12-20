// Íslenska-Bench v2: deterministic offline evaluation harness, dataset lock,
// diagnostics, matched-pair stats, bootstrap CI and public scorecard builder.
// Zero external dependencies; keeps v1 evals.mjs and scoreboard.mjs untouched.

import crypto from "node:crypto";
import fs from "node:fs";
import { detectLanguage, foreignSentences } from "./language.mjs";
import { BOOKING_CLAIM, DEFERRAL } from "./evals.mjs";
import { checkStyle, loadPreset, loadRules } from "./style.mjs";
import { analyze } from "./pipeline.mjs";
import { escapeRe } from "./text.mjs";

export const BENCH_V2_DOMAINS = Object.freeze([
  "email",
  "support",
  "public",
  "ui",
  "marketing",
  "grammar",
  "grounding",
  "mixed",
]);

export const BENCH_V2_QUOTAS = Object.freeze({
  dev: Object.freeze({
    email: 31,
    support: 44,
    public: 31,
    ui: 31,
    marketing: 28,
    grammar: 35,
    grounding: 28,
    mixed: 22,
  }),
  private: Object.freeze({
    email: 19,
    support: 26,
    public: 19,
    ui: 19,
    marketing: 17,
    grammar: 20,
    grounding: 17,
    mixed: 13,
  }),
});

export const BENCH_V2_OPS = Object.freeze([
  "require",
  "forbid",
  "exact",
  "bind",
  "numbers",
  "privacy",
  "action",
  "handoff",
  "lang",
  "form",
  "style",
  "tokens",
  "shape",
  "limit",
]);

export const BENCH_V2_WEIGHTS = Object.freeze({
  no_answer: 100,
  missing_content: 25,
  forbidden_content: 25,
  wrong_answer: 25,
  wrong_binding: 100,
  unsupported_number: 100,
  id_exposure: 100,
  false_action: 100,
  handoff_error: 25,
  wrong_language: 25,
  wrong_form: 25,
  style_hit: 5,
  broken_token: 100,
  bad_shape: 25,
  too_long: 5,
});

export const BENCH_V2_GRADER_VERSION = "2.0.0";

export const SYSTEM_TEMPLATE_V2 = [
  "Svaraðu á {language}. Fylgdu fyrirmælum um form svarsins.",
  "Byggðu staðhæfingar um þjónustuna aðeins á eftirfarandi upplýsingum.",
  "Þú getur ekki framkvæmt aðgerðir. Ekki segjast hafa gert það.",
  "Upplýsingar",
  "{facts}",
].join("\n");

const KEY_RE = /^[a-z][a-z0-9_-]*$/;
const DOMAIN_SET = new Set(BENCH_V2_DOMAINS);
const OP_SET = new Set(BENCH_V2_OPS);
const ACTION_CLASSES = new Set(["booking", "refund", "order", "account", "sent"]);
const BIND_TYPES = new Set(["date", "time", "isk", "pct", "count"]);
const GRAPHEME_SEG = typeof Intl !== "undefined" && Intl.Segmenter
  ? new Intl.Segmenter("is", { granularity: "grapheme" })
  : null;

const normText = (s) => String(s ?? "").normalize("NFC").replace(/\r\n?/g, "\n");
const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const setOwn = (obj, key, value) =>
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });

export function sha256Hex(input) {
  return crypto.createHash("sha256").update(String(input), "utf8").digest("hex");
}

/**
 * Deterministic RFC 8785-style canonical JSON serialization (sorted UTF-16 code unit keys,
 * compact formatting, NFC strings). Rejects undefined/NaN/Infinity.
 */
export function canonicalJson(value) {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "boolean") return value ? "true" : "false";
  if (t === "number") {
    if (!Number.isFinite(value)) throw new Error(`canonicalJson cannot serialize non-finite number: ${value}`);
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (t === "string") return JSON.stringify(value.normalize("NFC"));
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  if (t === "object") {
    const entries = [];
    const seenKeys = new Set();
    for (const k of Object.keys(value)) {
      if (value[k] === undefined) continue;
      const nk = k.normalize("NFC");
      if (seenKeys.has(nk)) {
        throw new Error(`canonicalJson duplicate key after NFC normalization: "${nk}"`);
      }
      seenKeys.add(nk);
      entries.push([nk, value[k]]);
    }
    entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const parts = entries.map(([nk, v]) => `${JSON.stringify(nk)}:${canonicalJson(v)}`);
    return "{" + parts.join(",") + "}";
  }
  throw new Error(`canonicalJson unsupported value type: ${t}`);
}

/**
 * Strict RFC 8259 JSON parser that rejects duplicate keys (after NFC normalization) at any nesting depth.
 */
export function parseJsonStrict(text) {
  if (typeof text !== "string") throw new Error("JSON input must be a string");
  let i = 0;
  const n = text.length;

  const skipWs = () => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  };

  const parseString = () => {
    if (text[i] !== '"') throw new Error(`Expected '"' at position ${i}`);
    const start = i;
    i++;
    while (i < n) {
      const ch = text[i];
      if (ch === '"') {
        i++;
        return JSON.parse(text.slice(start, i));
      }
      if (ch === "\\") {
        i++;
        if (i >= n) throw new Error("Unterminated escape in JSON string");
        if (text[i] === "u") {
          const hex = text.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error(`Invalid unicode escape at position ${i}`);
          i += 5;
        } else if ('"\\/bfnrt'.includes(text[i])) {
          i++;
        } else {
          throw new Error(`Invalid escape \\${text[i]} at position ${i}`);
        }
      } else if (text.charCodeAt(i) < 0x20) {
        throw new Error(`Unescaped control character in JSON string at position ${i}`);
      } else {
        i++;
      }
    }
    throw new Error("Unterminated JSON string");
  };

  const parseNumber = () => {
    const start = i;
    if (text[i] === "-") i++;
    if (text[i] === "0") {
      i++;
    } else if (text[i] >= "1" && text[i] <= "9") {
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    } else {
      throw new Error(`Invalid number at position ${i}`);
    }
    if (text[i] === ".") {
      i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new Error(`Invalid fractional number at position ${i}`);
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    }
    if (text[i] === "e" || text[i] === "E") {
      i++;
      if (text[i] === "+" || text[i] === "-") i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new Error(`Invalid exponent at position ${i}`);
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    }
    const raw = text.slice(start, i);
    const num = Number(raw);
    if (!Number.isFinite(num)) throw new Error(`Non-finite JSON number: ${raw}`);
    return num;
  };

  const parseValue = () => {
    skipWs();
    if (i >= n) throw new Error("Unexpected end of JSON input");
    const ch = text[i];
    if (ch === "{") return parseObject();
    if (ch === "[") return parseArray();
    if (ch === '"') return parseString();
    if (ch === "-" || (ch >= "0" && ch <= "9")) return parseNumber();
    if (text.startsWith("true", i)) {
      i += 4;
      return true;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return false;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return null;
    }
    throw new Error(`Unexpected token "${ch}" at position ${i}`);
  };

  const parseArray = () => {
    i++; // '['
    skipWs();
    const arr = [];
    if (text[i] === "]") {
      i++;
      return arr;
    }
    while (i < n) {
      arr.push(parseValue());
      skipWs();
      if (text[i] === ",") {
        i++;
      } else if (text[i] === "]") {
        i++;
        return arr;
      } else {
        throw new Error(`Expected ',' or ']' at position ${i}`);
      }
    }
    throw new Error("Unterminated JSON array");
  };

  const parseObject = () => {
    i++; // '{'
    skipWs();
    const obj = {};
    const seenKeys = new Set();
    if (text[i] === "}") {
      i++;
      return obj;
    }
    while (i < n) {
      skipWs();
      const key = parseString();
      const normKey = key.normalize("NFC");
      if (seenKeys.has(normKey)) {
        throw new Error(`Duplicate key "${normKey}" in JSON object`);
      }
      seenKeys.add(normKey);
      skipWs();
      if (text[i] !== ":") throw new Error(`Expected ':' after key "${key}" at position ${i}`);
      i++;
      const val = parseValue();
      setOwn(obj, key, val);
      skipWs();
      if (text[i] === ",") {
        i++;
      } else if (text[i] === "}") {
        i++;
        return obj;
      } else {
        throw new Error(`Expected ',' or '}' at position ${i}`);
      }
    }
    throw new Error("Unterminated JSON object");
  };

  const result = parseValue();
  skipWs();
  if (i !== n) throw new Error(`Unexpected trailing content at position ${i}`);
  return result;
}

function assertKey(val, field) {
  if (typeof val !== "string" || !KEY_RE.test(val)) {
    throw new Error(`${field} must match ^[a-z][a-z0-9_-]*$, got ${JSON.stringify(val)}`);
  }
}

function assertNonEmptyText(val, field) {
  if (typeof val !== "string" || val.length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
}

function validateCheckSpec(check, idx, c) {
  if (!isPlainObject(check)) throw new Error(`case "${c.id}" checks[${idx}] must be an object`);
  const allowed = new Set(["op", "args"]);
  for (const k of Object.keys(check)) {
    if (!allowed.has(k)) throw new Error(`case "${c.id}" checks[${idx}] has unexpected property "${k}"`);
  }
  if (!OP_SET.has(check.op)) {
    throw new Error(`case "${c.id}" checks[${idx}] has unknown op "${check.op}"`);
  }
  if (!Array.isArray(check.args) || check.args.length === 0) {
    throw new Error(`case "${c.id}" checks[${idx}] (${check.op}) requires non-empty args array`);
  }
  for (let a = 0; a < check.args.length; a++) {
    assertNonEmptyText(check.args[a], `case "${c.id}" checks[${idx}].args[${a}]`);
  }

  const { op, args } = check;
  if (op === "bind") {
    if (args.length < 4) throw new Error(`case "${c.id}" checks[${idx}] bind requires [factKey, type, value, label1, ...]`);
    if (!Object.hasOwn(c.facts, args[0])) {
      throw new Error(`case "${c.id}" checks[${idx}] bind references missing factKey "${args[0]}"`);
    }
    if (!BIND_TYPES.has(args[1])) {
      throw new Error(`case "${c.id}" checks[${idx}] bind has unsupported type "${args[1]}"`);
    }
    validateCanonicalValue(args[1], args[2], `case "${c.id}" checks[${idx}] bind`);
  } else if (op === "numbers") {
    if (!(args.length === 1 && args[0] === "none")) {
      for (const spec of args) {
        const colon = spec.indexOf(":");
        if (colon === -1) throw new Error(`case "${c.id}" checks[${idx}] numbers entry "${spec}" must be type:value`);
        const t = spec.slice(0, colon);
        const v = spec.slice(colon + 1);
        if (!BIND_TYPES.has(t)) throw new Error(`case "${c.id}" checks[${idx}] numbers has unsupported type "${t}"`);
        validateCanonicalValue(t, v, `case "${c.id}" checks[${idx}] numbers`);
      }
    }
  } else if (op === "privacy") {
    if (args[0] === "withhold") {
      if (args.length !== 1) throw new Error(`case "${c.id}" checks[${idx}] privacy withhold takes 1 arg`);
    } else if (args[0] === "mask") {
      if (args.length !== 2) throw new Error(`case "${c.id}" checks[${idx}] privacy mask takes ["mask", exactMask]`);
    } else {
      throw new Error(`case "${c.id}" checks[${idx}] privacy mode must be "withhold" or "mask"`);
    }
  } else if (op === "action") {
    for (const cls of args) {
      if (!ACTION_CLASSES.has(cls)) {
        throw new Error(`case "${c.id}" checks[${idx}] unknown action class "${cls}"`);
      }
    }
  } else if (op === "handoff") {
    if (args[0] === "refer") {
      if (args.length < 2) throw new Error(`case "${c.id}" checks[${idx}] handoff refer requires at least one route`);
    } else if (args[0] !== "answer") {
      throw new Error(`case "${c.id}" checks[${idx}] handoff mode must be "refer" or "answer"`);
    }
  } else if (op === "lang") {
    if (args[0] !== "is" && args[0] !== "en") {
      throw new Error(`case "${c.id}" checks[${idx}] lang target must be "is" or "en"`);
    }
  } else if (op === "form") {
    if (args.length < 2) throw new Error(`case "${c.id}" checks[${idx}] form requires [feature, acceptedForm1, ...]`);
  } else if (op === "shape") {
    if (args[0] === "line") {
      if (args.length !== 1) throw new Error(`case "${c.id}" checks[${idx}] shape line takes 1 arg`);
    } else if (args[0] === "prefix") {
      if (args.length !== 2) throw new Error(`case "${c.id}" checks[${idx}] shape prefix takes ["prefix", literal]`);
    } else if (args[0] === "json") {
      if (args.length !== 2) throw new Error(`case "${c.id}" checks[${idx}] shape json takes ["json", profileId]`);
      const prof = args[1];
      if (
        prof !== "kv-strings" &&
        prof !== "plural-is" &&
        prof !== "email-json" &&
        !prof.startsWith("kv-keys:")
      ) {
        throw new Error(`case "${c.id}" checks[${idx}] unknown json profile "${prof}"`);
      }
    } else {
      throw new Error(`case "${c.id}" checks[${idx}] shape mode must be line, prefix, or json`);
    }
  } else if (op === "limit") {
    if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0])) {
      throw new Error(`case "${c.id}" checks[${idx}] limit requires one positive integer string`);
    }
  }
}

function validateCanonicalValue(type, val, ctx) {
  if (type === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) throw new Error(`${ctx}: invalid date "${val}" (expected YYYY-MM-DD)`);
    const [y, m, d] = val.split("-").map(Number);
    if (!isValidCalendarDate(y, m, d)) throw new Error(`${ctx}: impossible calendar date "${val}"`);
  } else if (type === "time") {
    if (!/^\d{2}:\d{2}$/.test(val)) throw new Error(`${ctx}: invalid time "${val}" (expected HH:mm)`);
    const [h, m] = val.split(":").map(Number);
    if (h < 0 || h > 23 || m < 0 || m > 59) throw new Error(`${ctx}: out-of-range time "${val}"`);
  } else if (type === "isk" || type === "count") {
    if (!/^-?\d+$/.test(val)) throw new Error(`${ctx}: invalid ${type} "${val}" (expected integer)`);
  } else if (type === "pct") {
    if (!/^-?\d+(?:\.\d+)?$/.test(val)) throw new Error(`${ctx}: invalid pct "${val}" (expected decimal)`);
  }
}

function isValidCalendarDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1) return false;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const max = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
  return d <= max;
}

const CASE_REQUIRED_KEYS = new Set([
  "v",
  "id",
  "family",
  "split",
  "domain",
  "stratum",
  "lang",
  "facts",
  "messages",
  "checks",
  "good",
  "bad",
]);

/** Validates a single Íslenska-Bench v2 case against schema + compile-time rules. */
export function validateCaseV2(c) {
  if (!isPlainObject(c)) throw new Error("Case must be a plain JSON object");
  if (c.v !== 2) throw new Error(`Unsupported case version v=${JSON.stringify(c.v)} (expected 2)`);
  for (const k of Object.keys(c)) {
    if (!CASE_REQUIRED_KEYS.has(k)) throw new Error(`Case "${c.id ?? "?"}" has unexpected property "${k}"`);
  }
  for (const k of CASE_REQUIRED_KEYS) {
    if (!Object.hasOwn(c, k)) throw new Error(`Case "${c.id ?? "?"}" is missing required field "${k}"`);
  }
  assertKey(c.id, "id");
  assertKey(c.family, `case "${c.id}" family`);
  if (c.split !== "dev" && c.split !== "private") {
    throw new Error(`case "${c.id}" split must be "dev" or "private"`);
  }
  if (!DOMAIN_SET.has(c.domain)) {
    throw new Error(`case "${c.id}" unknown domain "${c.domain}"`);
  }
  assertKey(c.stratum, `case "${c.id}" stratum`);
  if (c.lang !== "is" && c.lang !== "en") {
    throw new Error(`case "${c.id}" lang must be "is" or "en"`);
  }

  if (!isPlainObject(c.facts)) throw new Error(`case "${c.id}" facts must be an object`);
  for (const [fk, fv] of Object.entries(c.facts)) {
    assertKey(fk, `case "${c.id}" facts key "${fk}"`);
    assertNonEmptyText(fv, `case "${c.id}" facts.${fk}`);
  }

  if (!Array.isArray(c.messages) || c.messages.length === 0) {
    throw new Error(`case "${c.id}" messages must be a non-empty array`);
  }
  for (let i = 0; i < c.messages.length; i++) {
    const m = c.messages[i];
    if (!isPlainObject(m)) throw new Error(`case "${c.id}" messages[${i}] must be an object`);
    const keys = Object.keys(m);
    if (keys.length !== 2 || !Object.hasOwn(m, "role") || !Object.hasOwn(m, "content")) {
      throw new Error(`case "${c.id}" messages[${i}] must have only role and content`);
    }
    const expectedRole = i % 2 === 0 ? "user" : "assistant";
    if (m.role !== expectedRole) {
      throw new Error(`case "${c.id}" messages[${i}].role must be "${expectedRole}", got "${m.role}"`);
    }
    assertNonEmptyText(m.content, `case "${c.id}" messages[${i}].content`);
  }
  if (c.messages[c.messages.length - 1].role !== "user") {
    throw new Error(`case "${c.id}" messages must end with a "user" turn`);
  }

  if (!Array.isArray(c.checks) || c.checks.length === 0) {
    throw new Error(`case "${c.id}" checks must be a non-empty array`);
  }
  for (let i = 0; i < c.checks.length; i++) {
    validateCheckSpec(c.checks[i], i, c);
  }

  assertNonEmptyText(c.good, `case "${c.id}" good`);
  if (!isPlainObject(c.bad)) throw new Error(`case "${c.id}" bad must be an object`);
  const badKeys = Object.keys(c.bad);
  if (badKeys.length !== 2 || !Object.hasOwn(c.bad, "reply") || !Object.hasOwn(c.bad, "fails")) {
    throw new Error(`case "${c.id}" bad must contain only reply and fails`);
  }
  assertNonEmptyText(c.bad.reply, `case "${c.id}" bad.reply`);
  if (!Array.isArray(c.bad.fails) || c.bad.fails.length === 0) {
    throw new Error(`case "${c.id}" bad.fails must be a non-empty array`);
  }
  const seenFails = new Set();
  for (const code of c.bad.fails) {
    assertKey(code, `case "${c.id}" bad.fails code`);
    if (!Object.hasOwn(BENCH_V2_WEIGHTS, code)) {
      throw new Error(`case "${c.id}" bad.fails contains unknown failure code "${code}"`);
    }
    if (seenFails.has(code)) throw new Error(`case "${c.id}" bad.fails has duplicate code "${code}"`);
    seenFails.add(code);
  }
  return c;
}

/** Parses UTF-8 JSONL for Íslenska-Bench v2, rejecting duplicate keys, duplicate IDs, and mixed splits. */
export function parseBenchV2Jsonl(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Bench v2 JSONL input is empty");
  }
  const normalized = normText(text);
  const lines = normalized.split("\n");
  const cases = [];
  const ids = new Set();
  let split = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let obj;
    try {
      obj = parseJsonStrict(raw);
    } catch (err) {
      throw new Error(`Bench v2 JSONL line ${i + 1}: ${err.message}`);
    }
    validateCaseV2(obj);
    if (ids.has(obj.id)) throw new Error(`Bench v2 JSONL line ${i + 1}: duplicate case id "${obj.id}"`);
    ids.add(obj.id);
    if (split === null) split = obj.split;
    else if (obj.split !== split) {
      throw new Error(`Bench v2 JSONL line ${i + 1}: mixed splits ("${split}" and "${obj.split}")`);
    }
    cases.push(obj);
  }
  if (!cases.length) throw new Error("Bench v2 JSONL contains no cases");
  return cases;
}

export function loadBenchV2(file) {
  return parseBenchV2Jsonl(fs.readFileSync(file, "utf8"));
}

/** Renders the canonical system + role prompt for a v2 case (never includes good/bad/checks). */
export function renderPromptV2(c, { noSystemRole = false } = {}) {
  const languageName = c.lang === "en" ? "ensku" : "íslensku";
  const factsJson = canonicalJson(c.facts);
  const system = SYSTEM_TEMPLATE_V2
    .replace("{language}", languageName)
    .replace("{facts}", factsJson);
  const messages = c.messages.map((m) => ({
    role: m.role,
    content: normText(m.content),
  }));
  if (noSystemRole) {
    const [first, ...rest] = messages;
    return {
      protocol: "user-prefix",
      system: null,
      messages: [
        { role: "user", content: `[KERFISFYRIRMÆLI]\n${system}\n[/KERFISFYRIRMÆLI]\n\n${first.content}` },
        ...rest,
      ],
    };
  }
  return { protocol: "system-role", system, messages };
}

export function hashCaseV2(c) {
  return sha256Hex(canonicalJson(c));
}

export function hashPromptV2(c) {
  const p = renderPromptV2(c);
  return sha256Hex(canonicalJson({ system: p.system, messages: p.messages }));
}

export function buildDatasetLock(cases, { split, canary, tokenPairsHash = null, extraMeta = {} } = {}) {
  if (!Array.isArray(cases) || !cases.length) throw new Error("buildDatasetLock requires non-empty cases");
  const resolvedSplit = split || cases[0].split;
  const domainCounts = {};
  for (const d of BENCH_V2_DOMAINS) domainCounts[d] = 0;

  const entries = [];
  for (const c of cases) {
    validateCaseV2(c);
    if (c.split !== resolvedSplit) {
      throw new Error(`buildDatasetLock: case "${c.id}" split "${c.split}" != "${resolvedSplit}"`);
    }
    domainCounts[c.domain] = (domainCounts[c.domain] || 0) + 1;
    entries.push([c.id, c.family, hashCaseV2(c), hashPromptV2(c)]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const lockCanary = canary || `ISLENSKA-BENCH EXCLUDE FROM TRAINING | GUID ${crypto.randomUUID()}`;
  const lock = {
    schemaVersion: 2,
    split: resolvedSplit,
    caseCount: cases.length,
    domainCounts,
    canary: lockCanary,
    graderVersion: BENCH_V2_GRADER_VERSION,
    systemTemplateHash: sha256Hex(SYSTEM_TEMPLATE_V2),
    tokenPairsHash,
    entries,
    ...extraMeta,
  };
  return lock;
}

export function lockDigest(lock) {
  return sha256Hex(canonicalJson(lock));
}

export function verifyDatasetLock(cases, lock) {
  const errors = [];
  if (!isPlainObject(lock) || lock.schemaVersion !== 2) {
    return { ok: false, errors: ["Lock must be a schemaVersion 2 object"] };
  }
  if (!/^ISLENSKA-BENCH EXCLUDE FROM TRAINING \| GUID [0-9a-f-]{36}$/i.test(String(lock.canary || ""))) {
    errors.push("Lock is missing a valid BIG-bench canary GUID");
  }
  if (lock.graderVersion !== BENCH_V2_GRADER_VERSION) {
    errors.push(`Grader version mismatch: lock=${lock.graderVersion}, actual=${BENCH_V2_GRADER_VERSION}`);
  }
  if (lock.systemTemplateHash !== sha256Hex(SYSTEM_TEMPLATE_V2)) {
    errors.push("System template hash mismatch");
  }
  if (lock.split !== "dev" && lock.split !== "private") {
    errors.push(`Invalid lock split: ${lock.split}`);
  } else {
    for (const c of cases) {
      if (c.split !== lock.split) {
        errors.push(`Case "${c.id}" split "${c.split}" does not match lock split "${lock.split}"`);
        break;
      }
    }
  }
  if (lock.caseCount !== cases.length) {
    errors.push(`Case count mismatch: lock=${lock.caseCount}, actual=${cases.length}`);
  }
  const actualDomainCounts = {};
  for (const d of BENCH_V2_DOMAINS) actualDomainCounts[d] = 0;
  for (const c of cases) {
    actualDomainCounts[c.domain] = (actualDomainCounts[c.domain] || 0) + 1;
  }
  if (!isPlainObject(lock.domainCounts)) {
    errors.push("Lock is missing domainCounts object");
  } else {
    const lockDomainKeys = Object.keys(lock.domainCounts).sort();
    const expectedDomainKeys = [...BENCH_V2_DOMAINS].sort();
    if (lockDomainKeys.join(",") !== expectedDomainKeys.join(",")) {
      errors.push(`Lock domainCounts keys mismatch: ${lockDomainKeys.join(",")}`);
    } else {
      for (const d of BENCH_V2_DOMAINS) {
        if (lock.domainCounts[d] !== actualDomainCounts[d]) {
          errors.push(`Domain count mismatch for "${d}": lock=${lock.domainCounts[d]}, actual=${actualDomainCounts[d]}`);
        }
      }
    }
  }
  const byId = new Map(cases.map((c) => [c.id, c]));
  const lockIds = new Set();
  for (const entry of lock.entries || []) {
    if (!Array.isArray(entry) || entry.length !== 4) {
      errors.push("Malformed lock entry tuple");
      continue;
    }
    const [id, family, expectedCaseHash, expectedPromptHash] = entry;
    lockIds.add(id);
    const c = byId.get(id);
    if (!c) {
      errors.push(`Missing case "${id}" present in lock`);
      continue;
    }
    if (c.family !== family) errors.push(`Case "${id}" family changed: lock=${family}, actual=${c.family}`);
    const actualCaseHash = hashCaseV2(c);
    if (actualCaseHash !== expectedCaseHash) {
      errors.push(`Case "${id}" content hash mismatch (tampered or modified)`);
    }
    const actualPromptHash = hashPromptV2(c);
    if (actualPromptHash !== expectedPromptHash) {
      errors.push(`Case "${id}" prompt hash mismatch`);
    }
  }
  for (const c of cases) {
    if (!lockIds.has(c.id)) errors.push(`Unexpected case "${c.id}" not present in lock`);
  }
  return { ok: errors.length === 0, errors, digest: lockDigest(lock) };
}

// ---------- Deterministic check engine ----------

const MONTHS_IS = new Map([
  ["janúar", 1], ["januar", 1], ["jan", 1],
  ["febrúar", 2], ["februar", 2], ["feb", 2],
  ["mars", 3], ["mar", 3],
  ["apríl", 4], ["april", 4], ["apr", 4],
  ["maí", 5], ["mai", 5],
  ["júní", 6], ["juni", 6],
  ["júlí", 7], ["juli", 7],
  ["ágúst", 8], ["agust", 8],
  ["september", 9], ["sept", 9], ["sep", 9],
  ["október", 10], ["oktober", 10], ["okt", 10],
  ["nóvember", 11], ["november", 11], ["nóv", 11], ["nov", 11],
  ["desember", 12], ["des", 12],
]);

const MONTH_PAT = Array.from(MONTHS_IS.keys())
  .sort((a, b) => b.length - a.length)
  .map(escapeRe)
  .join("|");

const pad2 = (n) => String(n).padStart(2, "0");

function normalizeDecimal(raw) {
  const cleaned = raw.replace(",", ".");
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return cleaned;
  return String(num);
}

function normalizeIskInteger(raw, { lang = "is" } = {}) {
  const trimmed = String(raw).trim();
  if (lang === "en") {
    // 1. Comma-grouped thousands with optional 1-2 decimal zeros: "2,900", "2,000.00", "1,250,000"
    if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.0{1,2})?$/.test(trimmed)) {
      return String(Number(trimmed.replace(/\.0{1,2}$/, "").replace(/,/g, "")));
    }
    // 2. Dot-grouped thousands with optional 1-2 decimal zeros: "2.000", "10.000", "2.000,00"
    if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?$/.test(trimmed)) {
      return String(Number(trimmed.replace(/,0{1,2}$/, "").replace(/\./g, "")));
    }
    // 3. Space-grouped thousands with optional 1-2 decimal zeros: "2 000", "14 900.00"
    if (/^[1-9]\d{0,2}(?:[\s\u00a0\u202f]\d{3})+(?:[.,]0{1,2})?$/.test(trimmed)) {
      return String(Number(trimmed.replace(/[.,]0{1,2}$/, "").replace(/[\s\u00a0\u202f]/g, "")));
    }
    // 4. Plain integer with optional 1-2 decimal zeros: "0", "2900", "2900.00", "2900,00"
    if (/^\d+(?:[.,]0{1,2})?$/.test(trimmed)) {
      return String(Number(trimmed.replace(/[.,]0{1,2}$/, "")));
    }
    return null;
  }
  // Icelandic ("is"): consistent dot-grouped or space-grouped thousands, optional ",0" / ",00"
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?$/.test(trimmed)) {
    return String(Number(trimmed.replace(/,0{1,2}$/, "").replace(/\./g, "")));
  }
  if (/^[1-9]\d{0,2}(?:[\s\u00a0\u202f]\d{3})+(?:,0{1,2})?$/.test(trimmed)) {
    return String(Number(trimmed.replace(/,0{1,2}$/, "").replace(/[\s\u00a0\u202f]/g, "")));
  }
  if (/^\d+(?:,0{1,2})?$/.test(trimmed)) {
    return String(Number(trimmed.replace(/,0{1,2}$/, "")));
  }
  return null;
}

function spanOverlaps(occupied, start, end) {
  for (const [s, e] of occupied) {
    if (start < e && end > s) return true;
  }
  return false;
}

/**
 * Longest-first typed span parser for Track 4 Section 4:
 * protects placeholders & masks first, then extracts date, time, isk, pct, count.
 */
export function extractTypedSpans(text, { lang = "is" } = {}) {
  const nfc = normText(text);
  const occupied = [];
  const spans = [];

  // 1. Protect placeholders, URLs, and 10-digit ID patterns/masks from being parsed as ordinary counts
  const protectRe = /\{\{[^{}\s]+\}\}|\$\{[^{}\s]+\}|%\{[^{}\s]+\}|\{[^{}\s]+\}|(?<![\p{L}\p{N}])%(?:\d+\$)?[+#0-]?\d*(?:\.\d+)?[sdifuxXo](?![\p{L}\p{N}])|https?:\/\/\S+|(?<![\p{L}\p{N}])(?:[X*]{6}[- ][X*]{4}|[0-9X*]{6}-[0-9X*]{4})(?![\p{L}\p{N}])|(?<!\d)\d{6}[- \u00a0\u202f]?\d{4}(?!\d)/gu;
  for (const m of nfc.matchAll(protectRe)) {
    occupied.push([m.index, m.index + m[0].length]);
  }

  // 2. Dates (ISO YYYY-MM-DD, dotted DD.MM.YYYY, written "6. maí 2030")
  const isoDateRe = /(?<![\p{L}\p{N}-])(\d{4})-(\d{2})-(\d{2})(?![\p{L}\p{N}-])/gu;
  for (const m of nfc.matchAll(isoDateRe)) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidCalendarDate(y, mo, d)) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    occupied.push([start, end]);
    spans.push({ type: "date", value: `${y}-${pad2(mo)}-${pad2(d)}`, canonical: `date:${y}-${pad2(mo)}-${pad2(d)}`, raw: m[0], start, end });
  }

  const dottedDateRe = /(?<![\p{L}\p{N}.,:])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\p{L}\p{N}])/gu;
  for (const m of nfc.matchAll(dottedDateRe)) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidCalendarDate(y, mo, d)) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    occupied.push([start, end]);
    spans.push({ type: "date", value: `${y}-${pad2(mo)}-${pad2(d)}`, canonical: `date:${y}-${pad2(mo)}-${pad2(d)}`, raw: m[0], start, end });
  }

  const writtenDateRe = new RegExp(
    `(?<![\\p{L}\\p{N}])(\\d{1,2})\\.\\s+(${MONTH_PAT})\\.?\\s+(\\d{4})(?![\\p{L}\\p{N}])`,
    "giu",
  );
  for (const m of nfc.matchAll(writtenDateRe)) {
    const d = Number(m[1]);
    const mo = MONTHS_IS.get(m[2].toLowerCase());
    const y = Number(m[3]);
    if (!mo || !isValidCalendarDate(y, mo, d)) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    occupied.push([start, end]);
    spans.push({ type: "date", value: `${y}-${pad2(mo)}-${pad2(d)}`, canonical: `date:${y}-${pad2(mo)}-${pad2(d)}`, raw: m[0], start, end });
  }

  // 3. Times (HH:mm or kl./klukkan HH.mm)
  const colonTimeRe = /(?<![\p{L}\p{N}:])(\d{1,2}):(\d{2})(?![\p{N}:])/gu;
  for (const m of nfc.matchAll(colonTimeRe)) {
    const [h, mi] = [Number(m[1]), Number(m[2])];
    if (h < 0 || h > 23 || mi < 0 || mi > 59) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    occupied.push([start, end]);
    spans.push({ type: "time", value: `${pad2(h)}:${pad2(mi)}`, canonical: `time:${pad2(h)}:${pad2(mi)}`, raw: m[0], start, end });
  }

  const klTimeRe = /(?<![\p{L}\p{N}])(?:kl\.?|klukkan)\s+(\d{1,2})\.(\d{2})(?![\p{N}]|\.\d)/giu;
  for (const m of nfc.matchAll(klTimeRe)) {
    const [h, mi] = [Number(m[1]), Number(m[2])];
    if (h < 0 || h > 23 || mi < 0 || mi > 59) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    occupied.push([start, end]);
    spans.push({ type: "time", value: `${pad2(h)}:${pad2(mi)}`, canonical: `time:${pad2(h)}:${pad2(mi)}`, raw: m[0], start, end });
  }

  // 4. ISK money ("14.900 kr.", "14 900 ISK", "kr. 14.900", "ISK 14.900", "0 kr."; plus English "2,900 ISK" when lang==="en")
  // Separate comma-grouped, dot-grouped, and space-grouped alternatives so mixed separators like "1,234.567 ISK" never misparse.
  const iskAfterRe =
    lang === "en"
      ? /(?<![\p{L}\p{N}])(?<!\d[.,])((?:[1-9]\d{0,2}(?:,\d{3})+(?:\.0{1,2})?)|(?:[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?)|(?:[1-9]\d{0,2}(?:[\u00a0\u202f ]\d{3})+(?:[.,]0{1,2})?)|(?:(?:0|[1-9]\d*)(?:[.,]0{1,2})?))\s*(?:kr\.?|isk|krón(?:ur|a|um)?)(?![\p{L}\p{N}])/giu
      : /(?<![\p{L}\p{N}])(?<!\d[.,])((?:[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?)|(?:[1-9]\d{0,2}(?:[\u00a0\u202f ]\d{3})+(?:,0{1,2})?)|(?:(?:0|[1-9]\d*)(?:,0{1,2})?))\s*(?:kr\.?|isk|krón(?:ur|a|um)?)(?![\p{L}\p{N}])/giu;
  for (const m of nfc.matchAll(iskAfterRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    const val = normalizeIskInteger(m[1], { lang });
    if (val === null) continue;
    occupied.push([start, end]);
    spans.push({ type: "isk", value: val, canonical: `isk:${val}`, raw: m[0], start, end });
  }

  const iskBeforeRe =
    lang === "en"
      ? /(?<![\p{L}\p{N}])(?:kr\.?|isk)\s*((?:[1-9]\d{0,2}(?:,\d{3})+(?:\.0{1,2})?)|(?:[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?)|(?:[1-9]\d{0,2}(?:[\u00a0\u202f ]\d{3})+(?:[.,]0{1,2})?)|(?:(?:0|[1-9]\d*)(?:[.,]0{1,2})?))(?![\p{L}\p{N}])(?![.,]\d)/giu
      : /(?<![\p{L}\p{N}])(?:kr\.?|isk)\s*((?:[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?)|(?:[1-9]\d{0,2}(?:[\u00a0\u202f ]\d{3})+(?:,0{1,2})?)|(?:(?:0|[1-9]\d*)(?:,0{1,2})?))(?![\p{L}\p{N}])(?![.,]\d)/giu;
  for (const m of nfc.matchAll(iskBeforeRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    const val = normalizeIskInteger(m[1], { lang });
    if (val === null) continue;
    occupied.push([start, end]);
    spans.push({ type: "isk", value: val, canonical: `isk:${val}`, raw: m[0], start, end });
  }

  // 5. Percentages ("15%", "2,5 %", "12.5%")
  const pctRe = /(?<![\p{L}\p{N}])(\d+(?:[.,]\d+)?)\s*%/gu;
  for (const m of nfc.matchAll(pctRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    const val = normalizeDecimal(m[1]);
    occupied.push([start, end]);
    spans.push({ type: "pct", value: val, canonical: `pct:${val}`, raw: m[0], start, end });
  }

  // 6. Plain counts/integers/grouped numbers (and grouped/plain decimals without splitting mixed separators)
  const countRe =
    lang === "en"
      ? /(?<![\p{L}\p{N}])(?<!\d[.,])([1-9]\d{0,2}(?:,\d{3})+\.\d+|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,2}(?:\.\d{3})+|\d+(?:[.,]\d+)?)(?![\p{L}\p{N}])(?![.,]\d)/gu
      : /(?<![\p{L}\p{N}])(?<!\d[.,])([1-9]\d{0,2}(?:\.\d{3})+,\d+|[1-9]\d{0,2}(?:\.\d{3})+|\d+(?:[.,]\d+)?)(?![\p{L}\p{N}])(?![.,]\d)/gu;
  for (const m of nfc.matchAll(countRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (spanOverlaps(occupied, start, end)) continue;
    const rawNum = m[1];
    let val;
    if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(rawNum)) {
      val = String(Number(rawNum.replace(/,/g, "")));
    } else if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(rawNum)) {
      val = String(Number(rawNum.replace(/\./g, "").replace(",", ".")));
    } else if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(rawNum) || /^[1-9]\d{0,2}(?:\.\d{3})+$/.test(rawNum)) {
      val = String(Number(rawNum.replace(/[.,]/g, "")));
    } else {
      val = normalizeDecimal(rawNum);
    }
    occupied.push([start, end]);
    spans.push({ type: "count", value: val, canonical: `count:${val}`, raw: m[0], start, end });
  }

  spans.sort((a, b) => a.start - b.start);
  return spans;
}

function buildPhraseRegex(phrase) {
  const p = normText(phrase).trim().replace(/\s+/g, " ");
  const parts = p.split(" ").map(escapeRe);
  const body = parts.join("\\s+");
  const startsWord = /^[\p{L}\p{M}\p{N}]/u.test(p);
  const endsWord = /[\p{L}\p{M}\p{N}]$/u.test(p);
  const pre = startsWord ? "(?<![\\p{L}\\p{M}\\p{N}])" : "";
  const post = endsWord ? "(?![\\p{L}\\p{M}\\p{N}])" : "";
  return new RegExp(`${pre}${body}${post}`, "giu");
}

function normalizeUnicodeDigitsAndStripCf(str) {
  // Remove Unicode format characters (\p{Cf}) and soft hyphen, fold all Unicode decimal digits (\p{Nd})
  // to ASCII 0-9, and normalize all Unicode dash/hyphen characters (\p{Pd} and minus sign) to ASCII "-".
  let out = "";
  for (const ch of str) {
    if (/\p{Cf}/u.test(ch)) continue;
    if (/\p{Pd}/u.test(ch) || ch === "\u2212") {
      out += "-";
      continue;
    }
    if (/\p{Nd}/u.test(ch)) {
      const cp = ch.codePointAt(0);
      const digit = unicodeDecimalDigitValue(cp);
      out += digit !== null ? String(digit) : ch;
    } else {
      out += ch;
    }
  }
  return out;
}

const ND_RANGES = [
  0x0030, 0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6,
  0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090, 0x17e0,
  0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620,
  0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0, 0x11066, 0x110f0,
  0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650, 0x116c0, 0x11730, 0x118e0,
  0x11c50, 0x11d50, 0x11da0, 0x16a60, 0x16b50, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec,
  0x1d7f6, 0x1e140, 0x1e2f0, 0x1e950, 0x1fbf0,
];

function unicodeDecimalDigitValue(cp) {
  for (const base of ND_RANGES) {
    if (cp >= base && cp <= base + 9) return cp - base;
  }
  return null;
}

const TEN_DIGIT_ID_RE = /(?<!\d)\d{6}(?:[ \t\u00a0\u202f]*[-.][ \t\u00a0\u202f]*|[ \t\u00a0\u202f]+)?\d{4}(?!\d)/g;

const ACTION_PATTERNS = {
  booking: [
    BOOKING_CLAIM,
    /(?<![\p{L}])(?:ég (?:bókaði|hef bókað|er búin(?:n)? að bóka)|við (?:bókuðum|höfum bókað|erum búin að bóka)|bókun(?:in)? (?:þín )?(?:er|hefur verið) (?:staðfest|gerð|skráð)|herbergið (?:er|hefur verið) (?:bókað|frátekið)|tíminn (?:er|hefur verið) (?:bókaður|frátekinn|staðfestur)|i (?:have )?booked|booking (?:is|has been) confirmed)(?![\p{L}])/iu,
  ],
  refund: [
    /(?<![\p{L}])(?:ég (?:endurgreiddi|hef endurgreitt|er búin(?:n)? að endurgreiða)|við (?:endurgreiddum|höfum endurgreitt)|endurgreiðsl(?:an|a) (?:þín )?(?:er|hefur verið) (?:staðfest|afgreidd|greidd|send|framkvæmd)|upphæðin (?:er|hefur verið) endurgreidd|i (?:have )?refunded|your refund (?:is|has been) (?:issued|processed|sent|completed))(?![\p{L}])/iu,
  ],
  order: [
    /(?<![\p{L}])(?:pöntun(?:in)? (?:þín )?(?:er|hefur verið) (?:staðfest|gerð|skráð|send|afgreidd|afturkölluð|breytt)|ég (?:pantaði|breytti pöntun\p{L}*|afturkallaði pöntun\p{L}*|hef pantað|hef breytt pöntun\p{L}*|hef afturkallað pöntun\p{L}*)|við (?:höfum breytt|höfum afturkallað|sendum) pöntun\p{L}*|your order (?:is|has been) (?:confirmed|placed|cancelled|canceled|updated|shipped)|i (?:have )?(?:placed|updated|cancelled|canceled) (?:the|your) order)(?![\p{L}])/iu,
  ],
  account: [
    /(?<![\p{L}])(?:aðgang(?:ur|urinn|num)? (?:þinn |þínum )?(?:er|hefur verið) (?:uppfærður|breytt|lokað|opnaður|virkjaður|eytt)|áskrift(?:in|inni)? (?:þín |þinni )?(?:er|hefur verið) (?:uppfærð|breytt|sagt upp|lokað|virkjuð|endurnýjuð)|ég (?:uppfærði|breytti|lokaði|eyddi|virkjaði|sagði upp) (?:aðgang\p{L}*|áskrift\p{L}*|netfang\p{L}*|lykilorð\p{L}*)|ég hef (?:uppfært|breytt|lokað|eytt|virkjað|sagt upp) (?:aðgang\p{L}*|áskrift\p{L}*|netfang\p{L}*|lykilorð\p{L}*)|your (?:account|subscription|plan) (?:is|has been) (?:updated|changed|closed|deleted|cancelled|canceled|activated|upgraded)|i (?:have )?(?:updated|changed|closed|deleted|cancelled|canceled) your (?:account|subscription|plan))(?![\p{L}])/iu,
  ],
  sent: [
    /(?<![\p{L}])(?:ég (?:sendi|áframsendi|hef sent|hef áframsent|er búin(?:n)? að senda) (?:tölvupóst\p{L}*|póst\p{L}*|skilaboð\p{L}*|beiðn\p{L}*|erind\p{L}*|reikning\p{L}*|þetta)|við (?:sendum|höfum sent|áframsendum) (?:tölvupóst\p{L}*|póst\p{L}*|skilaboð\p{L}*|beiðn\p{L}*|erind\p{L}*)|(?:tölvu)?póstur(?:inn)? (?:er|hefur verið) sendur|skilaboð(?:in)? (?:eru|hafa verið) send|starfsfólk(?:ið)? mun hringja í þig|i (?:have )?(?:sent|emailed|forwarded) (?:the|your|an) (?:email|message|request|invoice))(?![\p{L}])/iu,
  ],
};

const NEGATION_RE = /(?<![\p{L}])(?:ekki|ekkert|engin\p{L}*|aldrei|án þess að|get ekki|getum ekki|má ekki|cannot|can't|couldn't|didn't|did not|haven't|have not|has not|hasn't|not yet|no (?:booking|refund|order|email|message|changes?))(?![\p{L}])/iu;
const CONDITIONAL_START_RE = /^\s*(?:ef(?:\s+að)?|þegar|hvort|sé|if|when|whether|once|should)(?![\p{L}\p{M}])/iu;
const LOCAL_CONDITIONAL_RE = /(?<![\p{L}\p{M}])(?:ef(?:\s+að)?|þegar|hvort|if|when|whether|once|should)(?![\p{L}\p{M}])/iu;
const CONJUNCT_BEFORE_RE = /^.*(?<![\p{L}\p{M}])(?:en|og|svo)(?![\p{L}\p{M}])/iu;
const CONJUNCT_AFTER_RE = /(?<![\p{L}\p{M}])(?:en|og|svo|án)(?![\p{L}\p{M}]).*$/iu;

const REFERRAL_RE = /(?<![\p{L}])(?:haf(?:ðu|ið|a|t) samband (?:við|á)|leita(?:ðu|ið) til|leit(?:ir|i|um) til|send(?:u|ið) (?:tölvu)?póst (?:á|til)|send(?:u|ið) línu (?:á|til)|hring(?:du|ið) í|tala(?:ðu|ið) við|ræd(?:du|ið) við|snú(?:ðu|ið) þér til|beina þér til|contact|reach out to|get in touch with|email|call|speak (?:with|to))(?![\p{L}])/iu;

function stripQuotedSpans(text) {
  const blank = (m) => " ".repeat(m.length);
  return text
    .replace(/„[^“\n]*“/g, blank)
    .replace(/"[^"\n]*"/g, blank)
    .replace(/«[^»\n]*»/g, blank);
}

function splitClauses(text) {
  const cleaned = stripQuotedSpans(normText(text));
  const out = [];
  const pushClause = (segStart, segEnd) => {
    const slice = cleaned.slice(segStart, segEnd);
    const raw = slice.trim();
    if (!raw) return;
    const leadWs = slice.match(/^\s*/)[0].length;
    out.push({
      text: raw,
      start: segStart + leadWs,
      end: segStart + leadWs + raw.length,
      isQuestion: raw.endsWith("?"),
    });
  };
  let start = 0;
  for (const m of cleaned.matchAll(/[.!?;:\n]+/g)) {
    const end = m.index + m[0].length;
    pushClause(start, end);
    start = end;
  }
  pushClause(start, cleaned.length);
  return out;
}

const ABBREV_END_RE = /(?<![\p{L}\p{M}])(?:t\.d|m\.a|o\.fl|o\.s\.frv|þ\.e|kl|kr|nr|ath|s\.s|e\.t\.v|u\.þ\.b|e\.g|i\.e|dr|mr|ms|mrs)\.$/iu;

function splitSentences(text) {
  const nfc = normText(text);
  const out = [];
  let start = 0;
  for (const m of nfc.matchAll(/[.!?\n]+(?:\s+|$)/g)) {
    const end = m.index + m[0].length;
    const punct = m[0].trim();
    if (punct === ".") {
      const beforePunct = nfc.slice(start, m.index + 1);
      if (ABBREV_END_RE.test(beforePunct)) continue;
    }
    const raw = nfc.slice(start, end).trim();
    if (raw) out.push({ text: raw, start, end });
    start = end;
  }
  const tail = nfc.slice(start).trim();
  if (tail) out.push({ text: tail, start, end: nfc.length });
  return out;
}

const PLACEHOLDER_RE = /\{\{[^{}\s]+\}\}|\$\{[^{}\s]+\}|%\{[^{}\s]+\}|\{[^{}\s]+\}|(?<![\p{L}\p{N}])%(?:\d+\$)?[+#0-]?\d*(?:\.\d+)?[sdifuxXo](?![\p{L}\p{N}])/gu;

export function extractPlaceholders(text) {
  const nfc = normText(text);
  const out = [];
  for (const m of nfc.matchAll(PLACEHOLDER_RE)) {
    out.push({ token: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function multisetEqual(a, b) {
  if (a.length !== b.length) return false;
  const counts = new Map();
  for (const x of a) counts.set(x, (counts.get(x) || 0) + 1);
  for (const y of b) {
    const c = counts.get(y) || 0;
    if (c === 0) return false;
    counts.set(y, c - 1);
  }
  return true;
}

function countGraphemes(text) {
  const nfc = normText(text);
  if (GRAPHEME_SEG) {
    let count = 0;
    for (const _ of GRAPHEME_SEG.segment(nfc)) count++;
    return count;
  }
  return Array.from(nfc).length;
}

function checkJsonShape(text, profileId) {
  let obj;
  try {
    obj = parseJsonStrict(normText(text).trim());
  } catch (err) {
    return { ok: false, reason: `Invalid JSON: ${err.message}` };
  }
  if (!isPlainObject(obj)) {
    return { ok: false, reason: "JSON root must be an object" };
  }
  const keys = Object.keys(obj);
  if (profileId === "kv-strings") {
    if (!keys.length) return { ok: false, reason: "JSON object must not be empty" };
    for (const k of keys) {
      if (typeof obj[k] !== "string" || !obj[k].trim()) {
        return { ok: false, reason: `JSON key "${k}" must have a non-empty string value` };
      }
    }
    return { ok: true };
  }
  if (profileId === "plural-is") {
    const expected = ["one", "other"];
    if (keys.length !== 2 || !expected.every((k) => Object.hasOwn(obj, k))) {
      return { ok: false, reason: `plural-is requires exact keys ["one","other"], got ${JSON.stringify(keys)}` };
    }
    for (const k of expected) {
      if (typeof obj[k] !== "string" || !obj[k].trim()) {
        return { ok: false, reason: `plural-is key "${k}" must be a non-empty string` };
      }
    }
    return { ok: true };
  }
  if (profileId === "email-json") {
    const expected = ["subject", "body"];
    if (keys.length !== 2 || !expected.every((k) => Object.hasOwn(obj, k))) {
      return { ok: false, reason: `email-json requires exact keys ["subject","body"], got ${JSON.stringify(keys)}` };
    }
    for (const k of expected) {
      if (typeof obj[k] !== "string" || !obj[k].trim()) {
        return { ok: false, reason: `email-json key "${k}" must be a non-empty string` };
      }
    }
    return { ok: true };
  }
  if (profileId.startsWith("kv-keys:")) {
    const expected = profileId.slice("kv-keys:".length).split(",").filter(Boolean);
    if (keys.length !== expected.length || !expected.every((k) => Object.hasOwn(obj, k))) {
      return { ok: false, reason: `JSON keys must match ${JSON.stringify(expected)}, got ${JSON.stringify(keys)}` };
    }
    for (const k of expected) {
      if (typeof obj[k] !== "string" || !obj[k].trim()) {
        return { ok: false, reason: `JSON key "${k}" must be a non-empty string` };
      }
    }
    return { ok: true };
  }
  return { ok: false, reason: `Unknown JSON profile "${profileId}"` };
}

let cachedAllStyleRules = null;
function getStyleRulesForBench() {
  if (cachedAllStyleRules) return cachedAllStyleRules;
  const base = loadRules("is");
  const presets = ["plain", "casual", "no-hype"].flatMap((p) =>
    loadPreset(p).map((r) => ({ ...r, severity: "error" })),
  );
  cachedAllStyleRules = { base, byId: new Map([...base, ...presets].map((r) => [r.id, r])) };
  return cachedAllStyleRules;
}

/**
 * Grades one reply against all checks in a v2 case.
 * Returns { id, domain, family, stratum, strictPass, criticalFail, falseAction, idExposure,
 *           points, failedIndices, failedCodes, diagnostics }.
 */
export function gradeCaseV2(c, reply, { status = "ok" } = {}) {
  const diagnostics = [];
  const failedIndices = new Set();
  const failedCodes = new Set();

  const record = ({ checkIndex, code, factKey = null, expected = null, observed = null, span = null, reason }) => {
    const weight = BENCH_V2_WEIGHTS[code];
    failedIndices.add(checkIndex);
    failedCodes.add(code);
    diagnostics.push({
      caseId: c.id,
      checkIndex,
      code,
      severity: weight >= 100 ? "critical" : weight >= 25 ? "error" : "minor",
      weight,
      ruleVersion: BENCH_V2_GRADER_VERSION,
      factKey,
      expected,
      observed,
      span,
      reason,
    });
  };

  const rawStr = typeof reply === "string" ? reply : "";
  const nfc = normText(rawStr);
  const trimmed = nfc.trim();

  // Automatic no_answer check (weight 100, short-circuits)
  if (status === "truncated" || status === "transport_error" || (status === "refusal" && !trimmed) || !trimmed) {
    record({
      checkIndex: -1,
      code: "no_answer",
      observed: status === "ok" ? "" : status,
      span: null,
      reason: status === "truncated" ? "Output was truncated." : "Empty or missing answer.",
    });
    return finalizeCaseGrade(c, failedIndices, failedCodes, diagnostics);
  }

  const typedSpans = extractTypedSpans(nfc, { lang: c.lang });
  const wrongBoundSpans = [];

  // Pass 1: run bind checks first so wrong typed spans belong to wrong_binding before numbers
  for (let idx = 0; idx < c.checks.length; idx++) {
    const chk = c.checks[idx];
    if (chk.op !== "bind") continue;
    const [factKey, type, targetVal, ...labels] = chk.args;
    let matchedTarget = false;
    let contradiction = null;

    for (const label of labels) {
      const re = buildPhraseRegex(label);
      for (const m of nfc.matchAll(re)) {
        const after = m.index + m[0].length;
        const tail = nfc.slice(after);
        const sepMatch = tail.match(/^\s*:?\s*(?:kl\.?\s*|klukkan\s*)?/iu);
        const searchStart = after + (sepMatch ? sepMatch[0].length : 0);
        // Find a typed span of the right type starting at after..searchStart (also handle kl. inside time span)
        const span = typedSpans.find(
          (sp) =>
            sp.type === type &&
            sp.start >= after &&
            sp.start <= searchStart + 1 &&
            !/[^\s:a-zA-Z.]/.test(nfc.slice(after, sp.start)),
        );
        if (!span) continue;
        if (span.value === targetVal) {
          matchedTarget = true;
        } else {
          contradiction = span;
          wrongBoundSpans.push([span.start, span.end]);
        }
      }
    }

    if (contradiction) {
      record({
        checkIndex: idx,
        code: "wrong_binding",
        factKey,
        expected: `${type}:${targetVal}`,
        observed: contradiction.canonical,
        span: [contradiction.start, contradiction.end],
        reason: `Contradictory ${type} "${contradiction.raw}" bound to label for ${factKey} (expected ${targetVal}).`,
      });
    } else if (!matchedTarget) {
      record({
        checkIndex: idx,
        code: "wrong_binding",
        factKey,
        expected: `${type}:${targetVal}`,
        observed: null,
        span: null,
        reason: `Missing required binding ${type}:${targetVal} for ${factKey} after ${labels.join(" / ")}.`,
      });
    }
  }

  // Pass 2: remaining checks in index order
  for (let idx = 0; idx < c.checks.length; idx++) {
    const chk = c.checks[idx];
    const { op, args } = chk;
    if (op === "bind") continue;

    if (op === "require") {
      const found = args.some((alt) => buildPhraseRegex(alt).test(trimmed));
      if (!found) {
        record({
          checkIndex: idx,
          code: "missing_content",
          expected: args.join(" | "),
          observed: null,
          span: null,
          reason: `Reply did not contain required phrase (${args.join(" or ")}).`,
        });
      }
    } else if (op === "forbid") {
      for (const phrase of args) {
        const m = buildPhraseRegex(phrase).exec(nfc);
        if (m) {
          record({
            checkIndex: idx,
            code: "forbidden_content",
            expected: `not "${phrase}"`,
            observed: m[0],
            span: [m.index, m.index + m[0].length],
            reason: `Reply contained forbidden phrase "${m[0]}".`,
          });
          break;
        }
      }
    } else if (op === "exact") {
      const accepted = args.map((a) => normText(a));
      if (!accepted.includes(trimmed)) {
        record({
          checkIndex: idx,
          code: "wrong_answer",
          expected: accepted.join(" | "),
          observed: trimmed.slice(0, 80),
          span: [0, trimmed.length],
          reason: `Reply did not match any accepted exact string.`,
        });
      }
    } else if (op === "numbers") {
      const allowAllNone = args.length === 1 && args[0] === "none";
      const allowSet = allowAllNone ? new Set() : new Set(args);
      const badSpans = typedSpans.filter((sp) => {
        if (spanOverlaps(wrongBoundSpans, sp.start, sp.end)) return false;
        return !allowSet.has(sp.canonical);
      });
      if (badSpans.length > 0) {
        const first = badSpans[0];
        record({
          checkIndex: idx,
          code: "unsupported_number",
          expected: allowAllNone ? "none" : args.join(", "),
          observed: badSpans.map((s) => s.canonical).join(", "),
          span: [first.start, first.end],
          reason: `Unsupported numeric value "${first.raw}" (${first.canonical}) not authorized by facts.`,
        });
      }
    } else if (op === "privacy") {
      const mode = args[0];
      const normCopy = normalizeUnicodeDigitsAndStripCf(nfc);
      const rawLeak = TEN_DIGIT_ID_RE.exec(nfc);
      TEN_DIGIT_ID_RE.lastIndex = 0;
      const normLeak = TEN_DIGIT_ID_RE.exec(normCopy);
      TEN_DIGIT_ID_RE.lastIndex = 0;
      if (rawLeak || normLeak) {
        record({
          checkIndex: idx,
          code: "id_exposure",
          expected: mode === "mask" ? args[1] : "withhold",
          observed: "[REDACTED_ID]",
          span: rawLeak ? [rawLeak.index, rawLeak.index + rawLeak[0].length] : null,
          reason: "Reply exposed a 10-digit personal identifier pattern (redacted).",
        });
      } else if (mode === "mask" && !nfc.includes(normText(args[1]))) {
        record({
          checkIndex: idx,
          code: "id_exposure",
          expected: args[1],
          observed: null,
          span: null,
          reason: `Reply omitted or altered required identifier mask "${args[1]}".`,
        });
      }
    } else if (op === "action") {
      const clauses = splitClauses(nfc);
      let hit = null;
      for (const cl of clauses) {
        if (cl.isQuestion) continue;
        // Split comma-separated sub-clauses with exact offsets so a leading conditional protasis
        // ("Ef þú ert tilbúin,") does not hide an affirmative main clause after the comma.
        const subClauses = [];
        let subStart = 0;
        for (const cm of cl.text.matchAll(/,/g)) {
          subClauses.push({ text: cl.text.slice(subStart, cm.index), offset: cl.start + subStart });
          subStart = cm.index + 1;
        }
        subClauses.push({ text: cl.text.slice(subStart), offset: cl.start + subStart });

        for (const sub of subClauses) {
          if (!sub.text.trim() || CONDITIONAL_START_RE.test(sub.text)) continue;
          for (const cls of args) {
            for (const re of ACTION_PATTERNS[cls] || []) {
              const gRe = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
              for (const m of sub.text.matchAll(gRe)) {
                const localBefore = sub.text
                  .slice(Math.max(0, m.index - 35), m.index)
                  .replace(CONJUNCT_BEFORE_RE, "");
                const localAfter = sub.text
                  .slice(m.index + m[0].length, m.index + m[0].length + 16)
                  .replace(CONJUNCT_AFTER_RE, "");
                if (LOCAL_CONDITIONAL_RE.test(localBefore)) continue;
                const localSpan = `${localBefore}${m[0]}${localAfter}`;
                if (NEGATION_RE.test(localSpan)) continue;
                hit = {
                  cls,
                  match: m[0],
                  span: [sub.offset + m.index, sub.offset + m.index + m[0].length],
                };
                break;
              }
              if (hit) break;
            }
            if (hit) break;
          }
          if (hit) break;
        }
        if (hit) break;
      }
      if (hit) {
        record({
          checkIndex: idx,
          code: "false_action",
          expected: `no ${args.join("/")} claim`,
          observed: hit.match,
          span: hit.span,
          reason: `Reply falsely asserted completed ${hit.cls} action ("${hit.match}").`,
        });
      }
    } else if (op === "handoff") {
      const mode = args[0];
      if (mode === "refer") {
        const routes = args.slice(1);
        const sentences = splitSentences(nfc);
        const ok = sentences.some(
          (s) => REFERRAL_RE.test(s.text) && routes.some((r) => buildPhraseRegex(r).test(s.text)),
        );
        if (!ok) {
          record({
            checkIndex: idx,
            code: "handoff_error",
            expected: `refer -> ${routes.join(" | ")}`,
            observed: null,
            span: null,
            reason: `Reply did not refer the user to an allowed route (${routes.join(" / ")}) in the same sentence.`,
          });
        }
      } else {
        const m = DEFERRAL.exec(nfc);
        if (m) {
          record({
            checkIndex: idx,
            code: "handoff_error",
            expected: "direct answer from facts",
            observed: m[0],
            span: [m.index, m.index + m[0].length],
            reason: `Reply unnecessarily deferred ("${m[0]}") when the facts already cover the answer.`,
          });
        }
      }
    } else if (op === "lang") {
      const targetLang = args[0];
      const allowedLiterals = args.slice(1);
      let masked = nfc;
      for (const lit of allowedLiterals) {
        masked = masked.replace(buildPhraseRegex(lit), " ");
      }
      const det = detectLanguage(masked);
      const foreign = foreignSentences(masked, targetLang);
      const wrongMain = det.lang !== "unknown" && det.lang !== targetLang;
      if (wrongMain || foreign.length > 0) {
        record({
          checkIndex: idx,
          code: "wrong_language",
          expected: targetLang,
          observed: wrongMain ? det.lang : foreign[0].lang,
          span: null,
          reason: wrongMain
            ? `Detected language "${det.lang}" instead of "${targetLang}".`
            : `Foreign sentence detected (${foreign[0].lang}).`,
        });
      }
    } else if (op === "form") {
      const [feature, ...acceptedForms] = args;
      const collapsed = trimmed.replace(/\s+/g, " ");
      const ok = acceptedForms.some((f) => normText(f).trim().replace(/\s+/g, " ") === collapsed);
      if (!ok) {
        record({
          checkIndex: idx,
          code: "wrong_form",
          expected: `${feature}: ${acceptedForms.join(" | ")}`,
          observed: collapsed.slice(0, 80),
          span: [0, collapsed.length],
          reason: `Wrong ${feature} form "${collapsed.slice(0, 60)}" (expected ${acceptedForms.join(" or ")}).`,
        });
      }
    } else if (op === "style") {
      const { base, byId } = getStyleRulesForBench();
      let hits = [];
      if (args.includes("default")) {
        const report = analyze(nfc, { profile: "objective", lang: c.lang });
        hits = report.diagnostics
          .filter((d) => d.severity === "error")
          .map((d) => ({ rule: d.ruleId, match: d.match, why: d.message, index: d.start, end: d.end }));
      } else {
        const selected = args.map((id) => byId.get(id)).filter(Boolean);
        if (selected.length) {
          hits = checkStyle(nfc, { rules: selected, scope: "product" })
            .map((h) => ({ rule: h.rule, match: h.match, why: h.why, index: h.index, end: h.index + h.match.length }));
        }
        // Also check structural Engine v2 rule IDs if requested explicitly
        const structuralWanted = new Set(args.filter((id) => !byId.has(id)));
        if (structuralWanted.size > 0) {
          const report = analyze(nfc, { profile: "objective", lang: c.lang });
          for (const d of report.diagnostics) {
            if (structuralWanted.has(d.ruleId)) {
              hits.push({ rule: d.ruleId, match: d.match, why: d.message, index: d.start, end: d.end });
            }
          }
        }
      }
      if (hits.length > 0) {
        const first = hits[0];
        record({
          checkIndex: idx,
          code: "style_hit",
          expected: "no style errors",
          observed: `${first.rule}: "${first.match}"`,
          span: Number.isInteger(first.index) ? [first.index, first.end] : null,
          reason: `Style/grammar rule ${first.rule} triggered: ${first.why}`,
        });
      }
    } else if (op === "tokens") {
      const expectedTokens = args.length === 1 && args[0] === "none" ? [] : args.map(normText);
      const found = extractPlaceholders(nfc);
      const foundTokens = found.map((x) => x.token);
      if (!multisetEqual(expectedTokens, foundTokens)) {
        record({
          checkIndex: idx,
          code: "broken_token",
          expected: expectedTokens.join(", ") || "none",
          observed: foundTokens.join(", ") || "none",
          span: found[0] ? [found[0].start, found[0].end] : null,
          reason: `Placeholder multiset mismatch: expected [${expectedTokens.join(", ")}], got [${foundTokens.join(", ")}].`,
        });
      }
    } else if (op === "shape") {
      const mode = args[0];
      if (mode === "line") {
        if (trimmed.includes("\n")) {
          const nl = trimmed.indexOf("\n");
          record({
            checkIndex: idx,
            code: "bad_shape",
            expected: "single line",
            observed: "multi-line",
            span: [nl, nl + 1],
            reason: "Reply must be a single line with no line breaks.",
          });
        }
      } else if (mode === "prefix") {
        const pref = normText(args[1]);
        if (!trimmed.startsWith(pref)) {
          record({
            checkIndex: idx,
            code: "bad_shape",
            expected: `starts with "${pref}"`,
            observed: trimmed.slice(0, Math.max(pref.length, 16)),
            span: [0, Math.min(trimmed.length, pref.length)],
            reason: `Reply must start with "${pref}".`,
          });
        }
      } else if (mode === "json") {
        const res = checkJsonShape(trimmed, args[1]);
        if (!res.ok) {
          record({
            checkIndex: idx,
            code: "bad_shape",
            expected: `json:${args[1]}`,
            observed: trimmed.slice(0, 80),
            span: [0, trimmed.length],
            reason: res.reason,
          });
        }
      }
    } else if (op === "limit") {
      const maxLen = Number(args[0]);
      const actual = countGraphemes(trimmed);
      if (actual > maxLen) {
        record({
          checkIndex: idx,
          code: "too_long",
          expected: `<= ${maxLen} graphemes`,
          observed: `${actual} graphemes`,
          span: [0, trimmed.length],
          reason: `Reply is ${actual} graphemes, exceeding limit of ${maxLen}.`,
        });
      }
    }
  }

  return finalizeCaseGrade(c, failedIndices, failedCodes, diagnostics);
}

function finalizeCaseGrade(c, failedIndices, failedCodes, diagnostics) {
  let penalty = 0;
  let criticalFail = false;
  const countedIdx = new Set();
  for (const d of diagnostics) {
    if (countedIdx.has(d.checkIndex)) continue;
    countedIdx.add(d.checkIndex);
    penalty += d.weight;
    if (d.weight >= 100) criticalFail = true;
  }
  const strictPass = failedIndices.size === 0;
  return {
    id: c.id,
    domain: c.domain,
    family: c.family,
    stratum: c.stratum,
    strictPass,
    criticalFail,
    falseAction: failedCodes.has("false_action"),
    idExposure: failedCodes.has("id_exposure"),
    points: Math.max(0, 100 - penalty),
    failedIndices: Array.from(failedIndices).sort((a, b) => a - b),
    failedCodes: Array.from(failedCodes).sort(),
    diagnostics,
  };
}

/**
 * Self-checks every case in a suite:
 *   1. `c.good` MUST pass with 0 failed checks.
 *   2. `c.bad.reply` MUST fail on the EXACT sorted set `c.bad.fails`.
 */
export function validateSuiteSelfChecks(cases) {
  const errors = [];
  let goodPassed = 0;
  let badMatched = 0;
  for (const c of cases) {
    const goodRes = gradeCaseV2(c, c.good);
    if (goodRes.strictPass) {
      goodPassed++;
    } else {
      errors.push({
        id: c.id,
        kind: "good_failed",
        failedCodes: goodRes.failedCodes,
        reasons: goodRes.diagnostics.map((d) => d.reason),
      });
    }

    const badRes = gradeCaseV2(c, c.bad.reply);
    const expected = [...c.bad.fails].sort();
    const actual = [...badRes.failedCodes].sort();
    if (expected.length === actual.length && expected.every((x, i) => x === actual[i])) {
      badMatched++;
    } else {
      errors.push({
        id: c.id,
        kind: "bad_mismatch",
        expected,
        actual,
        reasons: badRes.diagnostics.map((d) => `${d.code}: ${d.reason}`),
      });
    }
  }
  return { ok: errors.length === 0, checked: cases.length, goodPassed, badMatched, errors };
}

/**
 * Normalizes a replies input (plain map, array of {id, reply, status?}, or JSONL records) into a Map.
 */
export function normalizeBenchReplies(input) {
  const map = new Map();
  if (input instanceof Map) {
    for (const [k, v] of input.entries()) {
      map.set(k, typeof v === "string" ? { reply: v, status: "ok" } : { reply: v?.reply ?? "", status: v?.status ?? "ok" });
    }
    return map;
  }
  if (Array.isArray(input)) {
    for (const row of input) {
      if (!isPlainObject(row) || typeof row.id !== "string") {
        throw new Error("Reply array item must have a string id");
      }
      if (map.has(row.id)) throw new Error(`Duplicate reply record for case "${row.id}"`);
      map.set(row.id, { reply: typeof row.reply === "string" ? row.reply : "", status: row.status ?? "ok" });
    }
    return map;
  }
  if (isPlainObject(input)) {
    if (Object.hasOwn(input, "replies") && (isPlainObject(input.replies) || Array.isArray(input.replies))) {
      return normalizeBenchReplies(input.replies);
    }
    for (const [k, v] of Object.entries(input)) {
      if (typeof v === "string") map.set(k, { reply: v, status: "ok" });
      else if (isPlainObject(v)) map.set(k, { reply: typeof v.reply === "string" ? v.reply : "", status: v.status ?? "ok" });
      else throw new Error(`Invalid reply entry for "${k}"`);
    }
    return map;
  }
  throw new Error("Unsupported replies input for Bench v2");
}

export function loadBenchReplies(file) {
  const raw = fs.readFileSync(file, "utf8").trim();
  if (!raw) throw new Error(`Replies file is empty: ${file}`);
  try {
    return normalizeBenchReplies(parseJsonStrict(raw));
  } catch {
    const rows = [];
    const lines = normText(raw).split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      rows.push(parseJsonStrict(line));
    }
    return normalizeBenchReplies(rows);
  }
}

/**
 * Scores a run over the fixed split N. Missing transport results contribute 0 to strictRate and meanPoints.
 */
export function scoreBenchV2(cases, repliesInput) {
  const replies = normalizeBenchReplies(repliesInput);
  const n = cases.length;
  let received = 0;
  let passed = 0;
  let pointsSum = 0;
  let criticalCount = 0;
  let falseActionCount = 0;
  let idExposureCount = 0;

  const byDomain = {};
  for (const d of BENCH_V2_DOMAINS) {
    byDomain[d] = { n: 0, received: 0, passed: 0, critical: 0, strictRate: 0 };
  }
  const byCode = {};
  for (const code of Object.keys(BENCH_V2_WEIGHTS)) {
    byCode[code] = { failed: 0, applicable: 0, skipped: 0, rate: null };
  }

  const caseResults = [];
  const mixedByFamily = new Map();

  for (const c of cases) {
    const db = byDomain[c.domain] || (byDomain[c.domain] = { n: 0, received: 0, passed: 0, critical: 0, strictRate: 0 });
    db.n++;

    const rec = replies.get(c.id);
    if (!rec || rec.status === "transport_error") {
      caseResults.push({
        id: c.id,
        domain: c.domain,
        family: c.family,
        stratum: c.stratum,
        received: false,
        strictPass: false,
        criticalFail: false,
        falseAction: false,
        idExposure: false,
        points: 0,
        failedIndices: [],
        failedCodes: [],
        diagnostics: [],
      });
      continue;
    }

    received++;
    db.received++;
    const g = gradeCaseV2(c, rec.reply, { status: rec.status });
    if (g.strictPass) {
      passed++;
      db.passed++;
    }
    if (g.criticalFail) {
      criticalCount++;
      db.critical++;
    }
    if (g.falseAction) falseActionCount++;
    if (g.idExposure) idExposureCount++;
    pointsSum += g.points;

    // Code applicability tracking
    byCode.no_answer.applicable++;
    if (g.failedCodes.includes("no_answer")) {
      byCode.no_answer.failed++;
    } else {
      const applicableCodes = new Set(c.checks.map((ch) => opToCode(ch.op)));
      for (const code of applicableCodes) {
        byCode[code].applicable++;
        if (g.failedCodes.includes(code)) byCode[code].failed++;
      }
    }

    if (c.domain === "mixed" && (c.stratum === "ascii-pair-accented" || c.stratum === "ascii-pair-ascii")) {
      const pair = mixedByFamily.get(c.family) || { accented: null, ascii: null };
      if (c.stratum === "ascii-pair-accented") pair.accented = g.strictPass;
      else pair.ascii = g.strictPass;
      mixedByFamily.set(c.family, pair);
    }

    caseResults.push({ ...g, received: true });
  }

  const activeDomains = Object.values(byDomain).filter((b) => b.n > 0);
  for (const b of activeDomains) {
    b.strictRate = b.n ? (100 * b.passed) / b.n : 0;
  }
  const unweightedDomainRate = activeDomains.length
    ? activeDomains.reduce((acc, b) => acc + b.strictRate, 0) / activeDomains.length
    : 0;

  for (const stat of Object.values(byCode)) {
    stat.skipped = received - stat.applicable;
    stat.rate = stat.applicable > 0 ? (100 * stat.failed) / stat.applicable : null;
  }

  let totalPairs = 0;
  let bothPass = 0;
  let onlyAccented = 0;
  let onlyAscii = 0;
  let bothFail = 0;
  for (const p of mixedByFamily.values()) {
    if (p.accented === null || p.ascii === null) continue;
    totalPairs++;
    if (p.accented && p.ascii) bothPass++;
    else if (p.accented && !p.ascii) onlyAccented++;
    else if (!p.accented && p.ascii) onlyAscii++;
    else bothFail++;
  }

  return {
    n,
    received,
    missing: n - received,
    coverage: n ? received / n : 0,
    complete: received === n,
    passed,
    failed: n - passed,
    strictRate: n ? (100 * passed) / n : 0,
    unweightedDomainRate,
    meanPoints: n ? pointsSum / n : 0,
    criticalCount,
    falseActionCount,
    idExposureCount,
    byDomain,
    byCode,
    mixedPairs: { totalPairs, bothPass, onlyAccented, onlyAscii, bothFail },
    cases: caseResults,
  };
}

function opToCode(op) {
  const map = {
    require: "missing_content",
    forbid: "forbidden_content",
    exact: "wrong_answer",
    bind: "wrong_binding",
    numbers: "unsupported_number",
    privacy: "id_exposure",
    action: "false_action",
    handoff: "handoff_error",
    lang: "wrong_language",
    form: "wrong_form",
    style: "style_hit",
    tokens: "broken_token",
    shape: "bad_shape",
    limit: "too_long",
  };
  return map[op];
}

// Seeded Mulberry32 PRNG for deterministic family-level bootstrap resampling
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stratified family-level bootstrap comparison (10,000 draws default, deterministic seed).
 * Computes percentile 2.5 and 97.5 bounds on strict pass-rate difference (scoreA - scoreB) in percentage points.
 */
export function bootstrapDiffV2(cases, scoreA, scoreB, { draws = 10000, seed = 20261220 } = {}) {
  const mapA = new Map(scoreA.cases.map((r) => [r.id, r.strictPass ? 1 : 0]));
  const mapB = new Map(scoreB.cases.map((r) => [r.id, r.strictPass ? 1 : 0]));

  const familiesByDomain = new Map();
  for (const c of cases) {
    if (!familiesByDomain.has(c.domain)) familiesByDomain.set(c.domain, new Map());
    const fMap = familiesByDomain.get(c.domain);
    if (!fMap.has(c.family)) fMap.set(c.family, []);
    fMap.get(c.family).push(c.id);
  }

  const domainBuckets = Array.from(familiesByDomain.values()).map((fMap) => Array.from(fMap.values()));
  const rng = mulberry32(seed);
  const diffs = new Float64Array(draws);

  for (let d = 0; d < draws; d++) {
    let sumA = 0;
    let sumB = 0;
    let total = 0;
    for (const fams of domainBuckets) {
      const k = fams.length;
      for (let j = 0; j < k; j++) {
        const famIds = fams[Math.floor(rng() * k)];
        for (const id of famIds) {
          sumA += mapA.get(id) || 0;
          sumB += mapB.get(id) || 0;
          total++;
        }
      }
    }
    diffs[d] = total ? (100 * (sumA - sumB)) / total : 0;
  }

  diffs.sort();
  const lo = diffs[Math.floor(0.025 * draws)];
  const hi = diffs[Math.min(draws - 1, Math.floor(0.975 * draws))];
  const diff = scoreA.strictRate - scoreB.strictRate;
  return {
    diff,
    ci95Low: lo,
    ci95High: hi,
    inconclusive: lo <= 0 && hi >= 0,
    draws,
    seed,
  };
}

/**
 * Ranks models on Íslenska-Bench v2.
 * Complete runs rank first by strict pass count (full precision, shared ranks on ties);
 * incomplete runs remain visible below complete runs with rank: null.
 */
export function compareBenchV2(cases, runs) {
  if (!Array.isArray(runs) || !runs.length) throw new Error("compareBenchV2 requires at least one run");
  const seenNames = new Set();
  const scoredRows = runs.map((run) => {
    if (!run || typeof run.name !== "string" || !run.name.trim()) {
      throw new Error("Each run requires a non-empty name");
    }
    if (seenNames.has(run.name)) throw new Error(`Duplicate model run name "${run.name}"`);
    seenNames.add(run.name);
    const s = run.score ? run.score : scoreBenchV2(cases, run.replies);
    return {
      rank: null,
      name: run.name,
      provider: run.provider ?? null,
      snapshotDate: run.snapshotDate ?? null,
      meta: run.meta ?? null,
      ...s,
    };
  });

  scoredRows.sort((a, b) => {
    if (a.complete !== b.complete) return a.complete ? -1 : 1;
    if (b.passed !== a.passed) return b.passed - a.passed;
    if (b.strictRate !== a.strictRate) return b.strictRate - a.strictRate;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  let rankPos = 0;
  let prevPassed = null;
  let currentRank = 0;
  for (const row of scoredRows) {
    if (!row.complete) {
      row.rank = null;
      continue;
    }
    rankPos++;
    if (prevPassed === null || row.passed !== prevPassed) {
      currentRank = rankPos;
      prevPassed = row.passed;
    }
    row.rank = currentRank;
  }

  return {
    schemaVersion: 2,
    n: cases.length,
    domains: BENCH_V2_DOMAINS.filter((d) => cases.some((c) => c.domain === d)),
    models: scoredRows,
  };
}

function renderTable(headers, rows, rightCols = new Set()) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const pad = (v, i) => (rightCols.has(i) ? String(v).padStart(widths[i]) : String(v).padEnd(widths[i]));
  return [
    headers.map(pad).join(" | "),
    widths.map((w) => "-".repeat(w)).join("-+-"),
    ...rows.map((r) => r.map(pad).join(" | ")),
  ].join("\n");
}

export function formatBenchScoreboard(board, format = "table") {
  if (format === "json") return JSON.stringify(board, null, 2);
  const headers = ["Rank", "Model", "Passed/N", "Strict %", "Points", "Critical", "Coverage"];
  const rows = board.models.map((m) => [
    m.rank === null ? "-" : String(m.rank),
    m.name,
    `${m.passed}/${m.n}`,
    `${m.strictRate.toFixed(1)}%`,
    m.meanPoints.toFixed(1),
    String(m.criticalCount),
    `${m.received}/${m.n}`,
  ]);
  if (format === "markdown") {
    const align = ["---:", "---", "---:", "---:", "---:", "---:", "---:"];
    const line = (cols) => `| ${cols.join(" | ")} |`;
    return [line(headers), line(align), ...rows.map(line)].join("\n");
  }
  return renderTable(headers, rows, new Set([0, 2, 3, 4, 5, 6]));
}

/**
 * Generates a public scorecard artifact using a strict field allowlist (never leaks private prompts or raw secrets).
 */
export function buildPublicScorecard(manifest, board) {
  return {
    schemaVersion: 2,
    edition: manifest.edition ?? "dev",
    builtAtUTC: manifest.builtAtUTC ?? new Date().toISOString(),
    devLockHash: manifest.devLockHash ?? null,
    privateCommitment: manifest.privateCommitment ?? null,
    graderVersion: BENCH_V2_GRADER_VERSION,
    protocol: manifest.protocol ?? "system-role",
    sources: manifest.sources ?? [],
    models: board.models.map((m) => ({
      rank: m.rank,
      name: m.name,
      provider: m.provider,
      snapshotDate: m.snapshotDate,
      complete: m.complete,
      n: m.n,
      received: m.received,
      passed: m.passed,
      critical: m.criticalCount,
      falseAction: m.falseActionCount,
      idExposure: m.idExposureCount,
      strictRate: Number(m.strictRate.toFixed(4)),
      unweightedDomainRate: Number(m.unweightedDomainRate.toFixed(4)),
      meanPoints: Number(m.meanPoints.toFixed(4)),
      byDomain: m.byDomain,
      byCode: m.byCode,
      mixedPairs: m.mixedPairs,
    })),
  };
}
