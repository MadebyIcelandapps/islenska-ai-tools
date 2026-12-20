// Free .is Icelandic website auditor: zero-dependency HTML extractor,
// SSRF-safe URL validator/fetcher, and Engine v2 page-section audit.
// Zero node:* imports so it runs identically in Node and in the browser.

import { analyzeCore } from "./pipeline-core.mjs";
import { scoreReadability } from "./readability.mjs";

const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["ndash", "-"],
  ["mdash", " - "],
  ["laquo", "«"],
  ["raquo", "»"],
  ["bdquo", "„"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["hellip", "..."],
  ["copy", "©"],
  ["reg", "®"],
  ["aacute", "á"], ["Aacute", "Á"],
  ["eacute", "é"], ["Eacute", "É"],
  ["iacute", "í"], ["Iacute", "Í"],
  ["oacute", "ó"], ["Oacute", "Ó"],
  ["uacute", "ú"], ["Uacute", "Ú"],
  ["yacute", "ý"], ["Yacute", "Ý"],
  ["thorn", "þ"], ["THORN", "Þ"],
  ["eth", "ð"], ["ETH", "Ð"],
  ["aelig", "æ"], ["AElig", "Æ"],
  ["ouml", "ö"], ["Ouml", "Ö"],
]);

const TAG_RE = /<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const BLOCK_TAG_RE = /^<\/?(?:br|hr|p|div|li|ul|ol|dl|dt|dd|tr|td|th|table|thead|tbody|tfoot|h[1-6]|section|article|header|footer|nav|main|aside|blockquote|figcaption|figure|pre|address|form|fieldset|option)\b/i;

function isSafeUnicodeScalar(cp) {
  return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
}

export function decodeHtmlEntities(input) {
  return String(input ?? "").replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, (full, dec, hex, name) => {
    if (dec) {
      const cp = Number.parseInt(dec, 10);
      return isSafeUnicodeScalar(cp) ? String.fromCodePoint(cp) : full;
    }
    if (hex) {
      const cp = Number.parseInt(hex, 16);
      return isSafeUnicodeScalar(cp) ? String.fromCodePoint(cp) : full;
    }
    return NAMED_ENTITIES.get(name) ?? full;
  });
}

function stripTags(html) {
  const withoutTags = String(html ?? "").replace(TAG_RE, (tag) => (BLOCK_TAG_RE.test(tag) ? " " : ""));
  return decodeHtmlEntities(withoutTags)
    .replace(/\s+/g, " ")
    .trim();
}

function stripNonContent(html) {
  return String(html ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>/gi, " ");
}

function getAttr(tagHtml, attrName) {
  const re = new RegExp(`(?:^|[\\s/])${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, "i");
  const m = tagHtml.match(re);
  if (!m) return null;
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
}

/**
 * Extracts structured visible Icelandic copy from raw HTML or pasted plain text.
 */
export function extractSiteSections(input, { url = "" } = {}) {
  const raw = String(input ?? "").normalize("NFC");
  const looksLikeHtml = /<(?:!doctype|html|head|body|title|h[1-6]|p|div|section|article|main|nav|header|footer|button|a|meta)\b/i.test(raw);

  if (!looksLikeHtml) {
    const blocks = raw
      .replace(/\r\n?/g, "\n")
      .split(/\n{2,}/)
      .map((b) => b.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    return {
      url,
      isHtml: false,
      htmlLang: null,
      title: "",
      metaDescription: "",
      headings: [],
      controls: [],
      paragraphs: blocks,
    };
  }

  const cleaned = stripNonContent(raw);

  const htmlTagMatch = cleaned.match(/<html\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/i);
  const htmlLang = htmlTagMatch ? getAttr(htmlTagMatch[0], "lang") : null;

  const titleMatch = cleaned.match(/<title\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/title\s*>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : "";

  let metaDescription = "";
  for (const m of cleaned.matchAll(/<meta\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    const name = (getAttr(m[0], "name") || getAttr(m[0], "property") || "").toLowerCase();
    if (name === "description" || name === "og:description") {
      const content = getAttr(m[0], "content");
      if (content) {
        metaDescription = content;
        if (name === "description") break;
      }
    }
  }

  const headings = [];
  const seenHeadings = new Set();
  for (const m of cleaned.matchAll(/<(h[1-3])\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/\1\s*>/gi)) {
    const txt = stripTags(m[2]);
    if (txt && !seenHeadings.has(txt)) {
      seenHeadings.add(txt);
      headings.push({ tag: m[1].toLowerCase(), text: txt });
    }
  }

  const controls = [];
  const seenControls = new Set();
  for (const m of cleaned.matchAll(/<button\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/button\s*>/gi)) {
    const txt = stripTags(m[1]);
    if (txt && txt.length <= 80 && !seenControls.has(txt)) {
      seenControls.add(txt);
      controls.push({ tag: "button", text: txt });
    }
  }
  for (const m of cleaned.matchAll(/<a\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/a\s*>/gi)) {
    const txt = stripTags(m[1]);
    if (txt && txt.length >= 2 && txt.length <= 60 && !seenControls.has(txt)) {
      seenControls.add(txt);
      controls.push({ tag: "a", text: txt });
    }
  }

  const paragraphs = [];
  const seenPara = new Set();
  for (const m of cleaned.matchAll(/<(p|li|blockquote|figcaption|dd)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/\1\s*>/gi)) {
    const txt = stripTags(m[2]);
    if (txt && txt.length >= 12 && !seenPara.has(txt)) {
      seenPara.add(txt);
      paragraphs.push(txt);
    }
  }

  // Fallback for div/span-only pages (even when <title> or headings exist)
  if (!paragraphs.length) {
    const bodyMatch = cleaned.match(/<body\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/body\s*>/i);
    let bodyChunk = bodyMatch ? bodyMatch[1] : cleaned.replace(/<head\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/head\s*>/gi, " ");
    bodyChunk = bodyChunk
      .replace(/<(h[1-3]|button|nav)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>/gi, "\n\n")
      .replace(/<\/(?:div|section|article|main|aside|tr|p)\s*>/gi, "\n\n");
    for (const part of bodyChunk.split(/\n{2,}/)) {
      const plain = stripTags(part);
      if (plain && plain.length >= 12 && !seenPara.has(plain)) {
        seenPara.add(plain);
        paragraphs.push(plain);
      }
    }
  }

  return {
    url,
    isHtml: true,
    htmlLang,
    title,
    metaDescription,
    headings,
    controls,
    paragraphs,
  };
}

function isBlockedIpv4(a, b, c, d) {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT RFC 6598 (/10)
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments RFC 6890 (/24)
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking RFC 2544 (/15)
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function parseIpv6Hextets(raw) {
  let s = raw.split("%")[0].toLowerCase();
  if (!s) return null;

  // Handle dotted-quad IPv4 tail (IPv4-mapped or NAT64 embedded addresses)
  const lastColon = s.lastIndexOf(":");
  if (lastColon !== -1 && s.slice(lastColon + 1).includes(".")) {
    const v4 = s.slice(lastColon + 1).match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!v4) return null;
    const octets = v4.slice(1).map(Number);
    if (octets.some((n) => n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = s.split("::");
  if (parts.length > 2) return null;
  const parseSide = (side) => {
    if (!side) return [];
    const groups = side.split(":");
    const out = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };
  const left = parseSide(parts[0]);
  const right = parts.length === 2 ? parseSide(parts[1]) : [];
  if (!left || !right) return null;

  if (parts.length === 1) {
    return left.length === 8 ? left : null;
  }
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function isBlockedIpv6(host) {
  const h = parseIpv6Hextets(host);
  if (!h) return true; // fail closed on malformed IPv6

  // ::/128 (unspecified), ::1/128 (loopback), ::/96 (deprecated IPv4-compatible)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) return true;
  // ::ffff:0:0/96 (IPv4-mapped) and ::ffff:0:0:0/96 (IPv4-translated)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) return true;
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) return true;
  // 64:ff9b::/96 (NAT64 well-known) and 64:ff9b:1::/48 (NAT64 local-use)
  if (h[0] === 0x0064 && h[1] === 0xff9b && ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 0x0001)) {
    return true;
  }
  // 100::/64 (discard-only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
  // 2001:0000::/32 (Teredo), 2001:2::/48 (benchmarking), 2001:db8::/32 (documentation)
  if (h[0] === 0x2001 && (h[1] === 0x0000 || (h[1] === 0x0002 && h[2] === 0x0000) || h[1] === 0x0db8)) return true;
  // 2002::/16 (6to4, embeds IPv4 and is deprecated)
  if (h[0] === 0x2002) return true;
  // fc00::/7 (unique local), fe80::/10 (link-local), fec0::/10 (deprecated site-local), ff00::/8 (multicast)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  if ((h[0] & 0xffc0) === 0xfec0) return true;
  if ((h[0] & 0xff00) === 0xff00) return true;
  return false;
}

function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  if (host.includes(":")) {
    return isBlockedIpv6(host);
  }
  // Numeric/hex/octal obfuscated IPv4 hostnames (e.g. 2130706433, 0x7f000001, 0177.0.0.1, 0x7f.1)
  const labels = host.split(".");
  if (labels.every((lbl) => /^(?:0x[0-9a-f]+|\d+)$/i.test(lbl))) {
    if (labels.length !== 4 || labels.some((lbl) => /^0x/i.test(lbl) || (lbl.length > 1 && lbl.startsWith("0")))) {
      return true;
    }
    const [a, b, c, d] = labels.map(Number);
    return isBlockedIpv4(a, b, c, d);
  }
  // Single-label hostnames without a dot cannot be public websites
  if (!host.includes(".")) return true;
  return false;
}

/**
 * Validates and normalizes a public website URL while blocking private/SSRF targets.
 */
export function validatePublicSiteUrl(rawUrl) {
  const input = String(rawUrl ?? "").trim();
  if (!input) throw new Error("Vefslóð vantar.");
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) ? input : "https" + "://" + input;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Ógild vefslóð: ${input}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Aðeins http:// og https:// slóðir eru leyfðar (fékk ${parsed.protocol}).`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Vefslóð má ekki innihalda notandanafn eða lykilorð.");
  }
  const normalizedHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (isPrivateOrBlockedHost(normalizedHost)) {
    throw new Error(`Innri eða óopinber vefþjónn er ekki leyfður: ${parsed.hostname}`);
  }
  return {
    href: parsed.href,
    hostname: normalizedHost,
    isDotIs: normalizedHost.endsWith(".is"),
  };
}

async function readResponseWithByteCap(res, maxBytes, signal) {
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const chunks = [];
    let totalBytes = 0;
    let truncated = false;
    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw new Error("Tímamörk útrunnin við lestur vefsíðu (aborted).");
        }
        const { done, value } = await reader.read();
        if (done) break;
        const buf = value instanceof Uint8Array ? value : new Uint8Array(value);
        if (totalBytes + buf.byteLength > maxBytes) {
          const remaining = Math.max(0, maxBytes - totalBytes);
          if (remaining > 0) {
            chunks.push(decoder.decode(buf.subarray(0, remaining), { stream: false }));
          } else {
            chunks.push(decoder.decode());
          }
          totalBytes = maxBytes;
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(decoder.decode(buf, { stream: true }));
        totalBytes += buf.byteLength;
      }
      if (!truncated) {
        chunks.push(decoder.decode());
      }
      return { html: chunks.join(""), truncated };
    } finally {
      if (typeof reader.releaseLock === "function") {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }
    }
  }

  // Fallback for mock responses without ReadableStream body
  const text = await res.text();
  if (signal?.aborted) {
    throw new Error("Tímamörk útrunnin við lestur vefsíðu (aborted).");
  }
  const encoded = new TextEncoder().encode(text);
  if (encoded.byteLength > maxBytes) {
    const html = new TextDecoder("utf-8", { fatal: false }).decode(encoded.subarray(0, maxBytes));
    return { html, truncated: true };
  }
  return { html: text, truncated: false };
}

/**
 * Fetches HTML from a public website with SSRF redirect checks, timeout covering body read and streaming byte cap.
 */
export async function fetchSiteHtml(
  rawUrl,
  { fetchImpl = globalThis.fetch, timeoutMs = 10000, maxBytes = 1048576, maxRedirects = 3 } = {},
) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch er ekki tiltækt í þessu umhverfi.");
  }
  let current = validatePublicSiteUrl(rawUrl);
  let redirects = 0;

  while (true) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller?.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        if (res.body && typeof res.body.cancel === "function") {
          await res.body.cancel().catch(() => {});
        }
        const loc = res.headers?.get?.("location");
        if (!loc) throw new Error(`HTTP ${res.status} án tilvísunar (Location).`);
        if (redirects >= maxRedirects) throw new Error("Of margar tilvísanir (redirects).");
        redirects++;
        const nextUrl = new URL(loc, current.href).href;
        current = validatePublicSiteUrl(nextUrl);
        continue;
      }

      if (!res.ok) {
        throw new Error(`Vefsíða svaraði HTTP ${res.status}.`);
      }

      const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
      if (ct && !ct.includes("text/html") && !ct.includes("application/xhtml+xml") && !ct.includes("text/plain")) {
        throw new Error(`Óstudd skráartegund (${ct}). Aðeins HTML vefsíður eru skannaðar.`);
      }

      const { html, truncated } = await readResponseWithByteCap(res, maxBytes, controller?.signal);
      return { url: current.href, hostname: current.hostname, html, truncated };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

const ENGLISH_UI_PHRASES = [
  { re: /^add to cart$/i, fix: "Setja í körfu" },
  { re: /^buy now$/i, fix: "Kaupa núna" },
  { re: /^shop now$/i, fix: "Skoða vörur" },
  { re: /^book now$/i, fix: "Bóka núna" },
  { re: /^learn more$/i, fix: "Sjá meira" },
  { re: /^read more$/i, fix: "Lesa meira" },
  { re: /^contact us$/i, fix: "Hafa samband" },
  { re: /^get started$/i, fix: "Byrja" },
  { re: /^sign up$/i, fix: "Skrá sig" },
  { re: /^log in$|^sign in$/i, fix: "Innskráning" },
  { re: /^subscribe$/i, fix: "Skrá í póstlista" },
  { re: /^check ?out$/i, fix: "Ganga frá greiðslu" },
  { re: /^view all$/i, fix: "Sjá allt" },
  { re: /^load more$/i, fix: "Hlaða meira" },
  { re: /^search\.{0,3}$/i, fix: "Leita" },
  { re: /^privacy policy$/i, fix: "Persónuverndarstefna" },
  { re: /^terms of (?:service|use)$/i, fix: "Skilmálar" },
  { re: /^cookie policy$/i, fix: "Vafrakökustefna" },
  { re: /^home$/i, fix: "Forsíða" },
  { re: /^about us$/i, fix: "Um okkur" },
  { re: /^submit$/i, fix: "Senda" },
];

function findEnglishUiLeftovers(controls, headings) {
  const hits = [];
  const items = [
    ...controls.map((c) => ({ where: "Hnappur / tengill", text: c.text })),
    ...headings.map((h) => ({ where: `Fyrirsögn (${h.tag})`, text: h.text })),
  ];
  const seen = new Set();
  for (const item of items) {
    const trimmed = item.text.trim();
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    for (const p of ENGLISH_UI_PHRASES) {
      if (p.re.test(trimmed)) {
        seen.add(key);
        hits.push({
          ruleId: "site/english-ui-leftover",
          category: "ui",
          severity: "error",
          where: item.where,
          match: trimmed,
          replacement: p.fix,
          message: `Óþýddur enskur viðmótstexti „${trimmed}“ á íslenskri síðu. Betra: „${p.fix}“.`,
        });
        break;
      }
    }
  }
  return hits;
}

function verdictForScore(score) {
  if (score >= 90) return { code: "excellent", is: "Mjög góð íslenska", en: "Strong Icelandic" };
  if (score >= 75) return { code: "good", is: "Góð, en fáeinar villur", en: "Good, a few fixes needed" };
  if (score >= 55) return { code: "needs-work", is: "Þarf lagfæringu", en: "Needs cleanup" };
  return { code: "poor", is: "Margir áberandi hnökrar", en: "Major cleanup needed" };
}

/**
 * Audits extracted HTML or plain page text with Engine v2 and returns a structured site report.
 */
export function auditSiteHtml(
  html,
  {
    url = "",
    rules = undefined,
    resources = {},
    brandNames = [],
    presets = [],
    profile = "web-copy",
    scope = undefined,
  } = {},
) {
  const extracted = extractSiteSections(html, { url });
  const sections = [];

  const analyzeBlock = (id, labelIs, labelEn, text) => {
    if (!text || !text.trim()) return null;
    const opts = {
      profile,
      rules,
      names: brandNames,
      presets,
      lang: "is",
      ...(scope !== undefined ? { scope } : {}),
    };
    const report = analyzeCore(text, opts, resources);
    const errors = report.diagnostics.filter((d) => d.severity === "error");
    const warnings = report.diagnostics.filter((d) => d.severity === "warning");
    return {
      id,
      labelIs,
      labelEn,
      text,
      fixedText: report.applySafeFixes(),
      wordCount: report.scores?.metrics?.wordCount ?? 0,
      errorCount: errors.length,
      warningCount: warnings.length,
      diagnostics: report.diagnostics,
      readability: report.scores ?? null,
    };
  };

  const titleMetaText = [extracted.title, extracted.metaDescription].filter(Boolean).join("\n\n");
  if (titleMetaText) {
    sections.push(analyzeBlock("meta", "Titill og lýsing", "Title & meta", titleMetaText));
  }
  if (extracted.headings.length) {
    sections.push(
      analyzeBlock(
        "headings",
        "Fyrirsagnir",
        "Headings",
        extracted.headings.map((h) => h.text).join("\n\n"),
      ),
    );
  }
  if (extracted.paragraphs.length) {
    sections.push(
      analyzeBlock("body", "Meginmál", "Body copy", extracted.paragraphs.join("\n\n")),
    );
  }

  const allText = [titleMetaText, ...extracted.headings.map((h) => h.text), ...extracted.paragraphs]
    .filter(Boolean)
    .join("\n\n");
  const allDiagnostics = sections.flatMap((s) => s.diagnostics);
  const readability = allText ? scoreReadability(allText, allDiagnostics, { profile }) : null;

  const uiLeftovers = findEnglishUiLeftovers(extracted.controls, extracted.headings);

  const pageChecks = [];
  let hasIsLang = true;
  if (extracted.isHtml) {
    const langVal = (extracted.htmlLang || "").toLowerCase();
    hasIsLang = langVal === "is" || langVal.startsWith("is-");
    pageChecks.push({
      id: "html-lang",
      ok: hasIsLang,
      severity: hasIsLang ? "pass" : "warning",
      labelIs: hasIsLang ? 'HTML tungumál rétt merkt (lang="is")' : `Vantar lang="is" á <html> (fann: ${extracted.htmlLang || "ekkert"})`,
      labelEn: hasIsLang ? 'HTML language set (lang="is")' : `Missing lang="is" on <html> (found: ${extracted.htmlLang || "none"})`,
    });
  }
  pageChecks.push({
    id: "english-ui",
    ok: uiLeftovers.length === 0,
    severity: uiLeftovers.length === 0 ? "pass" : "error",
    labelIs:
      uiLeftovers.length === 0
        ? "Engir óþýddir enskir hnappar fundust"
        : uiLeftovers.length === 1
          ? "1 óþýddur enskur hnappur/tengill fannst"
          : `${uiLeftovers.length} óþýddir enskir hnappar/tenglar fundust`,
    labelEn:
      uiLeftovers.length === 0
        ? "No untranslated English UI buttons found"
        : uiLeftovers.length === 1
          ? "1 untranslated English UI button/link found"
          : `${uiLeftovers.length} untranslated English UI buttons/links found`,
  });

  const engineErrors = sections.reduce((sum, s) => sum + s.errorCount, 0);
  const engineWarnings = sections.reduce((sum, s) => sum + s.warningCount, 0);
  const totalWords = sections.reduce((sum, s) => sum + s.wordCount, 0);
  const totalErrors = engineErrors + uiLeftovers.length;
  const totalWarnings = engineWarnings + pageChecks.filter((p) => p.severity === "warning").length;

  // Transparent, density-aware 0-100 score
  const densityScale = Math.max(1, totalWords / 120);
  const errorPenalty = Math.min(72, Math.round((totalErrors / densityScale) * 11));
  const warningPenalty = Math.min(18, Math.round((totalWarnings / densityScale) * 3));
  const langPenalty = extracted.isHtml && !hasIsLang ? 5 : 0;
  const score = totalWords === 0 && uiLeftovers.length === 0
    ? 0
    : Math.max(0, Math.min(100, 100 - errorPenalty - warningPenalty - langPenalty));

  // Category counts for clear overview chips
  const byCategory = {
    grammar: 0,
    style: 0,
    declension: 0,
    ui: uiLeftovers.length,
    other: 0,
  };
  for (const s of sections) {
    for (const d of s.diagnostics) {
      if (d.module === "syntax" || d.module === "numerals" || d.module === "cohesion") {
        byCategory.grammar++;
      } else if (d.module === "style") {
        byCategory.style++;
      } else if (d.module === "declension") {
        byCategory.declension++;
      } else {
        byCategory.other++;
      }
    }
  }

  return {
    url: extracted.url,
    isHtml: extracted.isHtml,
    htmlLang: extracted.htmlLang,
    title: extracted.title,
    metaDescription: extracted.metaDescription,
    score,
    verdict: verdictForScore(score),
    stats: {
      words: totalWords,
      headings: extracted.headings.length,
      controls: extracted.controls.length,
      paragraphs: extracted.paragraphs.length,
      errors: totalErrors,
      warnings: totalWarnings,
    },
    byCategory,
    readability,
    pageChecks,
    uiLeftovers,
    sections,
  };
}
