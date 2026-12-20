// Strictly opt-in live BÍN (Beygingarlýsing íslensks nútímamáls) REST API helper.
// OFF by default: zero network requests unless allowExternalData: true is explicitly passed.
// Zero BÍN data, tables or GUIDs are bundled in this MIT repository.
// Attribution required for any BÍN-derived output: BÍN, Árnastofnun, CC BY-SA 4.0.

export const BIN_API_BASE = "https://bin.arnastofnun.is/api/ord/";
export const BIN_ATTRIBUTION = "BÍN, Árnastofnun, CC BY-SA 4.0";

const GENDER_MAP = { kk: "kk", kvk: "kvk", hk: "hk" };
const BIN_KV_TAG_HEAD_RE = /[a-zA-Z][\p{L}\p{M}\p{N}_.:-]*(?=[\t\n\f\r ])/yu;
const BIN_NUM_VAL_RE = /^[+-]?\d+(?:[.,]\d+)?[.,?!;:)\]]*$/;
const BIN_PREV_OP_RE = /[\p{L}\p{N}_)\]]$/u;
const BIN_WORD_LEFT_RE = /[\p{L}\p{N}_.]/u;
const BIN_MATH_LEFT_RE = /^(?:[a-zA-Z]\d*(?:_[a-zA-Z0-9]+)?|\d+(?:[.,]\d+)?)$/;
const BIN_KEY_STOP_RE = /[\t\n\f\r "'=<>`(),;!?„“”‚‘’«»‹›]/;
const BIN_UVAL_STOP_RE = /[\t\n\f\r "'=<>`]/;
const BIN_ASSIGN_UVAL_STOP_RE = /[\t\n\f\r =<>`]/;
const QUOTE_CLOSE = new Map([
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["„", "“”"],
  ["“", "”"],
  ["‚", "‘’"],
  ["‘", "’"],
  ["«", "»"],
  ["‹", "›"],
]);
const QUOTE_OPEN_FOR_CLOSE = new Map([
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["“", "„"],
  ["”", "„“"],
  ["‘", "‚"],
  ["’", "‚‘"],
  ["»", "«"],
  ["›", "‹"],
]);

function isBinMathLeft(text, i) {
  if (i <= 0) return false;
  const ch = text[i - 1];
  if (ch === ")" || ch === "]") return true;
  if (!BIN_PREV_OP_RE.test(text.slice(Math.max(0, i - 2), i))) return false;
  let k = i - 1;
  let steps = 0;
  while (k > 0 && steps < 24 && BIN_WORD_LEFT_RE.test(text[k - 1])) {
    k--;
    steps++;
  }
  if (steps >= 24) return false;
  return BIN_MATH_LEFT_RE.test(text.slice(k, i));
}

function isHorizWs(ch) {
  return ch === " " || ch === "\t" || ch === "\f" || ch === "\u00a0";
}

function skipAssignWsForward(text, pos, n) {
  let j = pos;
  let seenNl = false;
  while (j < n) {
    const ch = text[j];
    if (isHorizWs(ch)) {
      j++;
      continue;
    }
    if (!seenNl && (ch === "\n" || ch === "\r")) {
      seenNl = true;
      if (ch === "\r" && j + 1 < n && text[j + 1] === "\n") j += 2;
      else j++;
      continue;
    }
    break;
  }
  return j;
}

function skipAssignWsBackward(text, pos, minPos) {
  let j = pos;
  let seenNl = false;
  while (j > minPos) {
    const ch = text[j - 1];
    if (isHorizWs(ch)) {
      j--;
      continue;
    }
    if (!seenNl && (ch === "\n" || ch === "\r")) {
      seenNl = true;
      if (ch === "\n" && j - 2 >= minPos && text[j - 2] === "\r") j -= 2;
      else j--;
      continue;
    }
    break;
  }
  return j;
}

function scanQuotedValueEnd(text, start, n) {
  const closers = QUOTE_CLOSE.get(text[start]);
  if (!closers) return -1;
  let j = start + 1;
  while (j < n) {
    const ch = text[j];
    if (ch === "\\" && j + 1 < n) {
      j += 2;
      continue;
    }
    if (closers.includes(ch)) return j + 1;
    j++;
  }
  return n;
}

function scanQuotedKeyStart(text, kEnd, minPos) {
  const openers = QUOTE_OPEN_FOR_CLOSE.get(text[kEnd - 1]);
  if (!openers) return kEnd;
  let qPos = kEnd - 2;
  while (qPos >= minPos) {
    const ch = text[qPos];
    if (ch === "\n" || ch === "\r") return kEnd;
    if (openers.includes(ch)) {
      let slashes = 0;
      for (let b = qPos - 1; b >= minPos && text[b] === "\\"; b--) slashes++;
      if (slashes % 2 === 0) return qPos;
    }
    qPos--;
  }
  return kEnd;
}

/**
 * Linear-time BÍN-only privacy filter for ambiguous inline tag-like attribute runs
 * left visible by prose heuristics (e.g. `<p custom secret=value>`) and standalone
 * `key=value` assignments (quoted, escaped, Icelandic-quoted, unquoted, or newline/space-padded).
 */
function findBinSkippedRanges(text) {
  const ranges = [];
  const n = text.length;
  const unclosedTagQuotes = new Set();
  let i = 0;
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt === -1) break;
    BIN_KV_TAG_HEAD_RE.lastIndex = lt + 1;
    const m = BIN_KV_TAG_HEAD_RE.exec(text);
    if (!m) {
      i = lt + 1;
      continue;
    }
    const mathLeft = isBinMathLeft(text, lt);
    let j = lt + 1 + m[0].length;
    let hasKv = false;
    let hasNonNumKv = false;
    let hasQuotedKv = false;
    let hasSelfClose = false;
    let weakBare = 0;
    let end = n;
    while (j < n) {
      const ch = text[j];
      if (isHorizWs(ch) || ch === "\n" || ch === "\r") {
        j++;
        continue;
      }
      if (ch === ">") {
        end = j + 1;
        break;
      }
      if (ch === "/") {
        let k = j + 1;
        while (k < n && isHorizWs(text[k])) k++;
        if (k < n && text[k] === ">") {
          hasSelfClose = true;
          end = k + 1;
          break;
        }
        j++;
        continue;
      }
      if (ch === "<") {
        end = j;
        break;
      }
      if ((ch === "?" || ch === "!" || ch === ".") && (j + 1 >= n || /[\t\n\f\r ]/.test(text[j + 1]))) {
        end = j;
        break;
      }
      // Scan an attribute token up to whitespace, '=', '/', '>', '<'.
      let tEnd = j;
      while (tEnd < n && !/[\t\n\f\r =/><]/.test(text[tEnd])) tEnd++;
      let eq = tEnd;
      while (eq < n && isHorizWs(text[eq])) eq++;
      if (eq < n && text[eq] === "=") {
        hasKv = true;
        let k = eq + 1;
        while (k < n && isHorizWs(text[k])) k++;
        if (k < n && (text[k] === '"' || text[k] === "'")) {
          hasQuotedKv = true;
          hasNonNumKv = true;
          const q = text[k];
          if (unclosedTagQuotes.has(q)) {
            end = n;
            break;
          }
          const closeQ = text.indexOf(q, k + 1);
          if (closeQ === -1) {
            unclosedTagQuotes.add(q);
            end = n;
            break;
          }
          j = closeQ + 1;
          continue;
        }
        let vEnd = k;
        while (vEnd < n && !BIN_UVAL_STOP_RE.test(text[vEnd])) vEnd++;
        const val = text.slice(k, vEnd);
        if (val && !BIN_NUM_VAL_RE.test(val)) hasNonNumKv = true;
        else if (/[.?!]$/.test(val)) {
          end = vEnd;
          break;
        }
        j = vEnd;
        continue;
      }
      if (tEnd > j) {
        weakBare++;
        j = tEnd;
      } else {
        j++;
      }
    }
    const skipTag =
      hasSelfClose ||
      (hasQuotedKv && !(mathLeft && weakBare >= 2)) ||
      (hasNonNumKv && !mathLeft && weakBare <= 1);
    if (skipTag) {
      ranges.push([lt, end]);
      i = end;
    } else {
      i = lt + 1;
    }
  }

  let pos = 0;
  let minKeyPos = 0;
  while (pos < n) {
    const eq = text.indexOf("=", pos);
    if (eq === -1) break;
    const kEnd = skipAssignWsBackward(text, eq, minKeyPos);
    let kStart = kEnd;
    if (kEnd > minKeyPos && QUOTE_OPEN_FOR_CLOSE.has(text[kEnd - 1])) {
      kStart = scanQuotedKeyStart(text, kEnd, minKeyPos);
    } else {
      while (kStart > minKeyPos && !BIN_KEY_STOP_RE.test(text[kStart - 1])) kStart--;
    }
    let vStart = eq + 1;
    while (vStart < n && text[vStart] === "=") vStart++;
    vStart = skipAssignWsForward(text, vStart, n);
    if (kStart === kEnd || vStart >= n || text[vStart] === "\n" || text[vStart] === "\r") {
      minKeyPos = Math.max(minKeyPos, eq + 1);
      pos = Math.max(eq + 1, vStart);
      continue;
    }
    let vEnd = vStart;
    const isQuoted = QUOTE_CLOSE.has(text[vStart]);
    if (isQuoted) {
      vEnd = scanQuotedValueEnd(text, vStart, n);
    } else {
      while (vEnd < n && !BIN_ASSIGN_UVAL_STOP_RE.test(text[vEnd])) {
        if (text[vEnd] === "\\" && vEnd + 1 < n && text[vEnd + 1] !== "\n" && text[vEnd + 1] !== "\r") {
          vEnd += 2;
          continue;
        }
        vEnd++;
      }
    }
    if (vEnd > vStart) {
      ranges.push([kStart, vEnd]);
      minKeyPos = isQuoted ? vEnd : eq + 1;
      pos = vEnd;
    } else {
      minKeyPos = Math.max(minKeyPos, eq + 1);
      pos = Math.max(eq + 1, vStart);
    }
  }

  if (ranges.length <= 1) return ranges;
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [ranges[0]];
  for (let k = 1; k < ranges.length; k++) {
    const prev = merged[merged.length - 1];
    const cur = ranges[k];
    if (cur[0] <= prev[1]) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function parseBinEntries(payload) {
  if (!Array.isArray(payload)) return [];
  const entries = [];
  for (const item of payload) {
    if (!item || typeof item.ord !== "string") continue;
    const sgIndef = {};
    const sgDef = {};
    const plIndef = {};
    const plDef = {};
    for (const row of item.bmyndir ?? []) {
      const g = row?.g;
      const b = row?.b;
      if (typeof g !== "string" || typeof b !== "string") continue;
      if (g === "NFET") sgIndef.nf ??= b;
      else if (g === "ÞFET") sgIndef.þf ??= b;
      else if (g === "ÞGFET") sgIndef.þgf ??= b;
      else if (g === "EFET") sgIndef.ef ??= b;
      else if (g === "NFETgr") sgDef.nf ??= b;
      else if (g === "ÞFETgr") sgDef.þf ??= b;
      else if (g === "ÞGFETgr") sgDef.þgf ??= b;
      else if (g === "EFETgr") sgDef.ef ??= b;
      else if (g === "NFFT") plIndef.nf ??= b;
      else if (g === "ÞFFT") plIndef.þf ??= b;
      else if (g === "ÞGFFT") plIndef.þgf ??= b;
      else if (g === "EFFT") plIndef.ef ??= b;
      else if (g === "NFFTgr") plDef.nf ??= b;
      else if (g === "ÞFFTgr") plDef.þf ??= b;
      else if (g === "ÞGFFTgr") plDef.þgf ??= b;
      else if (g === "EFFTgr") plDef.ef ??= b;
    }
    entries.push({
      lemma: item.ord,
      wordClass: typeof item.ofl === "string" ? item.ofl : "unknown",
      gender: GENDER_MAP[item.kyn] ?? null,
      forms: { sgIndef, sgDef, plIndef, plDef },
    });
  }
  return entries;
}

class LruCache {
  constructor(maxEntries = 500, ttlMs = 300_000) {
    this.maxEntries = Math.max(1, maxEntries);
    this.ttlMs = Math.max(1_000, ttlMs);
    this.map = new Map();
  }
  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (Date.now() > hit.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }
  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }
  clear() {
    this.map.clear();
  }
}

function createSemaphore(limit = 2) {
  let active = 0;
  const queue = [];
  const acquire = (signal = null) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve(false);
        return;
      }
      if (active < limit) {
        active++;
        resolve(true);
        return;
      }
      const entry = { resolve, signal, onAbort: null };
      if (signal) {
        entry.onAbort = () => {
          const idx = queue.indexOf(entry);
          if (idx !== -1) queue.splice(idx, 1);
          resolve(false);
        };
        signal.addEventListener("abort", entry.onAbort, { once: true });
      }
      queue.push(entry);
    });
  const release = () => {
    active--;
    while (queue.length > 0) {
      const next = queue.shift();
      if (next.onAbort && next.signal) {
        next.signal.removeEventListener("abort", next.onAbort);
      }
      if (next.signal?.aborted) {
        next.resolve(false);
        continue;
      }
      active++;
      next.resolve(true);
      return;
    }
  };
  return async (fn, signal = null) => {
    const acquired = await acquire(signal);
    if (!acquired) return null;
    if (signal?.aborted) {
      release();
      return null;
    }
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

function abortedLookupResult(word, signal) {
  return {
    ok: false,
    aborted: true,
    word,
    cached: false,
    attribution: BIN_ATTRIBUTION,
    entries: [],
    error: signal?.reason?.message || "BÍN lookup aborted",
  };
}

/**
 * Look up a single Icelandic word against the live BÍN JSON REST API.
 * Strictly OFF by default: pass { allowExternalData: true } to perform network I/O.
 */
export async function lookupBinWord(
  word,
  { allowExternalData = false, fetchImpl = fetch, timeoutMs = 5000, signal = null } = {},
) {
  if (allowExternalData !== true) {
    return {
      ok: false,
      disabled: true,
      word: String(word ?? ""),
      attribution: BIN_ATTRIBUTION,
      entries: [],
      error: "BÍN live lookup is disabled by default; pass allowExternalData: true to enable.",
    };
  }
  const clean = typeof word === "string" ? word.trim() : "";
  if (!clean) {
    return { ok: false, word: "", attribution: BIN_ATTRIBUTION, entries: [], error: "empty word" };
  }
  if (signal?.aborted) {
    return abortedLookupResult(clean, signal);
  }
  const url = `${BIN_API_BASE}${encodeURIComponent(clean)}`;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal =
    signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeoutSignal]) : signal || timeoutSignal;

  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: combinedSignal,
    });
    if (signal?.aborted) {
      return abortedLookupResult(clean, signal);
    }
    if (!res.ok) {
      return {
        ok: false,
        word: clean,
        cached: false,
        attribution: BIN_ATTRIBUTION,
        entries: [],
        error: `BÍN API HTTP ${res.status}`,
      };
    }
    const payload = await res.json();
    if (signal?.aborted) {
      return abortedLookupResult(clean, signal);
    }
    const entries = parseBinEntries(payload);
    return {
      ok: true,
      word: clean,
      cached: false,
      attribution: BIN_ATTRIBUTION,
      entries,
    };
  } catch (err) {
    return {
      ok: false,
      ...(signal?.aborted || err?.name === "AbortError" ? { aborted: true } : {}),
      word: clean,
      cached: false,
      attribution: BIN_ATTRIBUTION,
      entries: [],
      error: err?.message || String(err),
    };
  }
}

/**
 * Create an opt-in BridgeAdapter for live BÍN word lookup with bounded in-memory LRU cache
 * and concurrency throttling. Disabled unless allowExternalData: true.
 */
export function createBinApiAdapter({
  allowExternalData = false,
  fetchImpl = fetch,
  timeoutMs = 5000,
  maxEntries,
  maxCacheEntries,
  ttlMs,
  cacheTtlMs,
  maxConcurrency = 2,
  maxWordsPerRun,
  maxLookupsPerDoc,
  knownLookup = undefined,
} = {}) {
  const effectiveMaxEntries = maxCacheEntries ?? maxEntries ?? 500;
  const effectiveTtlMs = cacheTtlMs ?? ttlMs ?? 300_000;
  const rawMaxWords = maxLookupsPerDoc ?? maxWordsPerRun ?? 12;
  const effectiveMaxWords = Number.isFinite(Number(rawMaxWords)) ? Math.max(0, Math.floor(Number(rawMaxWords))) : 12;
  const cache = new LruCache(effectiveMaxEntries, effectiveTtlMs);
  const limit = createSemaphore(Math.max(1, maxConcurrency));

  async function lookupWord(word, signal = null) {
    if (allowExternalData !== true) {
      return {
        ok: false,
        disabled: true,
        word: String(word ?? ""),
        cached: false,
        attribution: BIN_ATTRIBUTION,
        entries: [],
        error: "BÍN live lookup is disabled by default; pass allowExternalData: true to enable.",
      };
    }
    const clean = typeof word === "string" ? word.trim() : "";
    if (signal?.aborted) {
      return abortedLookupResult(clean, signal);
    }
    const key = clean.toLowerCase();
    const cached = cache.get(key);
    if (cached) {
      return { ...cached, cached: true };
    }
    const res = await limit(async () => {
      if (signal?.aborted) return abortedLookupResult(clean, signal);
      return lookupBinWord(clean, { allowExternalData: true, fetchImpl, timeoutMs, signal });
    }, signal);
    if (res === null) {
      return abortedLookupResult(clean, signal);
    }
    if (res.ok && !signal?.aborted) {
      cache.set(key, res);
    }
    return res;
  }

  return {
    name: "bin-api",
    sendsDataExternally: true,
    attribution: BIN_ATTRIBUTION,
    enabled: allowExternalData === true,
    lookupWord,
    lookup: lookupWord,
    clearCache: () => cache.clear(),
    async run(doc, _coreResult, signal = null, context = null) {
      if (allowExternalData !== true) {
        return {
          ok: false,
          skipped: true,
          error: "BÍN live lookup is disabled by default; pass allowExternalData: true to enable.",
          stats: { attempted: 0, succeeded: 0, failed: 0, matched: 0 },
          diagnostics: [],
          enrichments: [],
        };
      }
      if (signal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: signal.reason?.message || "BÍN lookup aborted",
          stats: { attempted: 0, succeeded: 0, failed: 0, matched: 0 },
          diagnostics: [],
          enrichments: [],
        };
      }
      if (effectiveMaxWords <= 0) {
        return {
          ok: true,
          stats: { attempted: 0, succeeded: 0, failed: 0, matched: 0 },
          diagnostics: [],
          enrichments: [],
        };
      }
      const filterKnown =
        typeof knownLookup === "function"
          ? knownLookup
          : knownLookup === undefined && typeof context?.knownLookup === "function"
            ? context.knownLookup
            : null;
      const maskedText = typeof doc.maskedText === "string" ? doc.maskedText : "";
      const skippedRanges = maskedText ? findBinSkippedRanges(maskedText) : [];
      let rIdx = 0;
      const candidates = [];
      const seen = new Set();
      for (const tok of doc.tokens ?? []) {
        if (candidates.length >= effectiveMaxWords) break;
        if (tok.kind !== "word" || tok.raw.length < 4) continue;
        if (maskedText && (maskedText[tok.start - 1] === "=" || maskedText[tok.end] === "=")) continue;
        while (rIdx < skippedRanges.length && skippedRanges[rIdx][1] <= tok.start) rIdx++;
        if (rIdx < skippedRanges.length && tok.start >= skippedRanges[rIdx][0] && tok.end <= skippedRanges[rIdx][1]) {
          continue;
        }
        if (seen.has(tok.lower)) continue;
        seen.add(tok.lower);
        if (filterKnown && filterKnown(tok.raw)) continue;
        candidates.push(tok.raw);
      }
      if (candidates.length === 0) {
        return {
          ok: true,
          stats: { attempted: 0, succeeded: 0, failed: 0, matched: 0 },
          diagnostics: [],
          enrichments: [],
        };
      }
      if (signal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: signal.reason?.message || "BÍN lookup aborted",
          stats: { attempted: 0, succeeded: 0, failed: 0, matched: 0 },
          diagnostics: [],
          enrichments: [],
        };
      }
      const results = await Promise.all(candidates.map((w) => lookupWord(w, signal)));
      const enrichments = [];
      let succeeded = 0;
      let failed = 0;
      let firstError = null;
      for (const r of results) {
        if (!r.ok) {
          failed++;
          if (!firstError) firstError = r.error || "BÍN lookup failed";
          continue;
        }
        succeeded++;
        if (!r.entries.length) continue;
        for (const e of r.entries) {
          enrichments.push({
            surface: r.word,
            lemma: e.lemma,
            wordClass: e.wordClass,
            gender: e.gender,
            forms: e.forms,
            source: "bin-api",
            attribution: BIN_ATTRIBUTION,
          });
        }
      }
      const stats = { attempted: candidates.length, succeeded, failed, matched: enrichments.length };
      if (signal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: firstError || signal.reason?.message || "BÍN lookup aborted",
          stats,
          diagnostics: [],
          enrichments,
        };
      }
      if (failed > 0) {
        return {
          ok: false,
          error: `${firstError} (${failed}/${candidates.length} failed)`,
          stats,
          diagnostics: [],
          enrichments,
        };
      }
      return { ok: true, stats, diagnostics: [], enrichments };
    },
  };
}
