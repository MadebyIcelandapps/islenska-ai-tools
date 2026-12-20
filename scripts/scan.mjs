#!/usr/bin/env node
// Secret and personal-data scan over the WHOLE git history: every version of
// every file ever committed, every commit message, staged tracked edits,
// unstaged tracked edits, and untracked files.
// Exit 0 with "0 hits", 1 with every hit listed, or 2 on bad usage.
//
//   node scripts/scan.mjs [--extra terms.txt]
//
// --extra: a file OUTSIDE this repo with one more term per line (names of
// companies or people that must never appear). It is kept outside on purpose,
// so the list itself is never published.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const gitBuf = (...a) => execFileSync("git", a, { maxBuffer: 1 << 28 });

function parseCli(argv) {
  let extraFile = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--extra") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        console.error("scan: --extra requires a file path");
        process.exit(2);
      }
      extraFile = next;
      i++;
    } else if (a.startsWith("--extra=")) {
      const val = a.slice("--extra=".length);
      if (!val) {
        console.error("scan: --extra requires a file path");
        process.exit(2);
      }
      extraFile = val;
    } else {
      console.error(`scan: unknown argument "${a}". Usage: node scripts/scan.mjs [--extra terms.txt]`);
      process.exit(2);
    }
  }
  let extraText = null;
  if (extraFile !== null) {
    let st;
    try {
      st = fs.statSync(extraFile);
    } catch {
      console.error(`scan: --extra file not found: ${extraFile}`);
      process.exit(2);
    }
    if (!st.isFile()) {
      console.error(`scan: --extra path is not a file: ${extraFile}`);
      process.exit(2);
    }
    try {
      extraText = fs.readFileSync(extraFile, "utf8");
    } catch (err) {
      console.error(`scan: cannot read --extra file ${extraFile}: ${err.code || err.message}`);
      process.exit(2);
    }
  }
  return { extraText };
}

const { extraText } = parseCli(process.argv.slice(2));

const SECRETS = [
  ["aws key", /AKIA[0-9A-Z]{16}/g],
  ["openai or anthropic key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g],
  ["openrouter key", /\bsk-or-v1-[0-9a-f]{40,}\b/g],
  ["stripe live key", /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{20,}\b/g],
  ["resend key", /\bre_[A-Za-z0-9_]{20,}\b/g],
  ["sendgrid key", /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g],
  ["huggingface token", /\bhf_[A-Za-z0-9]{25,}\b/g],
  ["npm token", /\bnpm_[A-Za-z0-9]{30,}\b/g],
  ["github token", /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}/g],
  ["slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["google key", /\bAIza[0-9A-Za-z_-]{35}/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g],
  ["phone-service account id", /\b(?:AC|SK)[0-9a-f]{32}\b/g],
  ["payment-service id", /\b(?:pri|pro|ctm|sub|txn|pdl)_01[a-z0-9]{20,}/g],
  ["bearer token", /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/g],
  ["key assignment", /\b(?:api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*["'][^"'\s]{8,}["']/gi],
];
const PERSONAL = [
  ["e-mail address", /[\p{L}\p{N}._%+-]+@(?!example\.(?:com|org|net)\b)(?<!\bnoreply@(?=anthropic\.com))[\p{L}\p{N}-]+\.[\p{L}\p{N}.-]*\p{L}/gu],
  ["phone number with country code", /(?:\+|00)\d{1,3}[ -]?\d{2,4}[ -]?\d{3,4}/g],
  // A comma or full stop right after a number still counts (end of a sentence); one with more digits after is a longer number.
  ["icelandic phone number", /(?<![\d.,:])[4-8]\d{2}[ -]?\d{4}(?!\d|[.,]\d)/g],
  ["kennitala", /(?<![\d.,])(?:[0-3]\d[01]\d\d{2})-?\d{4}(?!\d|[.,]\d)/g],
  ["ip address", /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g],
  ["local home path", /(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]+/g],
];
// Web addresses must point to a known public source or our own public site. Anything else could be a client system.
// The commit attribution address noreply@anthropic.com is a public no-reply address and is allowed.
const OK_HOSTS = /^(?:vaki\.chat|(?:[a-z0-9-]+\.)*example(?:\.(?:com|org|net))?|github\.com|raw\.githubusercontent\.com|huggingface\.co|bin\.arnastofnun\.is|igc\.arnastofnun\.is|malheildir\.arnastofnun\.is(?::1234)?|malfar\.arnastofnun\.is|almannaromur\.is|stadagervigreindar\.is|repository\.clarin\.is|clarin\.is|creativecommons\.org|opensource\.org|mideind\.is|greynir\.is|api\.malstadur\.is|island\.is|spdx\.org|openai\.com|platform\.claude\.com|ai\.google\.dev)$/i;

const EXTRA = extraText !== null
  ? extraText
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("#"))
      .flatMap((line) => {
        // "=Term" is matched with its capitals as written; anything else ignores case. Spaces and hyphens may be either or missing.
        const exact = line.startsWith("=");
        const t = (exact ? line.slice(1) : line).trim();
        if (!t) return [];
        const src = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[ -]/g, "[ -]?");
        return [[
          `listed term "${t.slice(0, 2)}${"*".repeat(Math.max(0, t.length - 2))}"`,
          new RegExp(`(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])`, exact ? "gu" : "giu"),
        ]];
      })
  : [];

// The copyright line names the holder on purpose: listed terms are not checked on a line that starts
// "Copyright (c) 2026" or "© 2026", and only in LICENSE, LICENSE-DATA and README.md.
const HOLDER_FILES = /^(?:[0-9a-f]{8}|staged|unstaged|untracked):(?:LICENSE|LICENSE-DATA|README\.md)$/;
const HOLDER_LINE = /^\s*(?:Copyright \(c\)|©) 2026 /;

// rules/evidence.json and rules/dropped.json hold corpus word counts, and a seven-digit count
// looks like an Icelandic phone number. Only a line that is nothing but one count field
// ("recent": N or "all": N) skips the phone-number pattern.
const COUNT_FILE = /^(?:[0-9a-f]{8}|staged|unstaged|untracked):rules\/(?:evidence|dropped)\.json$/;
const COUNT_LINE = /^\s*"(?:recent|all)":\s*\d+,?\s*$/;

// evals/v2/dataset.lock.json holds 64-character lowercase SHA-256 hex digests whose digit
// substrings can coincidentally match phone/kennitala patterns. Only lines consisting purely
// of a 64-char SHA-256 hex string skip those numeric personal-data patterns.
const HASH_LOCK_FILE = /^(?:[0-9a-f]{8}|staged|unstaged|untracked):evals\/v2\/dataset\.lock\.json$/;
const HASH_LOCK_LINE = /^\s*(?:"(?:systemTemplateHash|tokenPairsHash)":\s*)?"[0-9a-f]{64}",?\s*$/;
const HASH_SKIP_NAMES = new Set(["phone number with country code", "icelandic phone number", "kennitala"]);

function scanText(where, text, hits) {
  text.split("\n").forEach((line, i) => {
    const holder = HOLDER_FILES.test(where) && HOLDER_LINE.test(line);
    const count = COUNT_FILE.test(where) && COUNT_LINE.test(line);
    const hashLine = HASH_LOCK_FILE.test(where) && HASH_LOCK_LINE.test(line);
    for (const [name, re] of [...SECRETS, ...PERSONAL, ...(holder ? [] : EXTRA)]) {
      if (count && name === "icelandic phone number") continue;
      if (hashLine && HASH_SKIP_NAMES.has(name)) continue;
      for (const m of line.matchAll(re)) {
        hits.push(`${where}:${i + 1} [${name}] ${name.startsWith("listed") ? "(term hidden)" : m[0].slice(0, 40)}`);
      }
    }
    for (const m of line.matchAll(/https?:\/\/([^/\s"'<>)\]`]+)/g)) {
      if (!OK_HOSTS.test(m[1])) {
        hits.push(`${where}:${i + 1} [web address not on the public-source list] ${m[0].slice(0, 60)}`);
      }
    }
  });
}

function scanBuffer(where, buf, hits) {
  if (buf.includes(0)) return false;
  scanText(where, buf.toString("utf8"), hits);
  return true;
}

const root = git("rev-parse", "--show-toplevel").trim();
const hits = [];
let blobs = 0;
const seen = new Set();
for (const line of git("-C", root, "rev-list", "--all", "--objects").split("\n")) {
  const [sha, ...rest] = line.split(" ");
  if (!sha || !rest.length) continue;
  const where = `${sha.slice(0, 8)}:${rest.join(" ")}`;
  const exemptKey = `${sha}:${HOLDER_FILES.test(where) ? "h" : ""}${COUNT_FILE.test(where) ? "c" : ""}${HASH_LOCK_FILE.test(where) ? "l" : ""}`;
  if (seen.has(exemptKey)) continue;
  if (git("-C", root, "cat-file", "-t", sha).trim() !== "blob") continue;
  seen.add(exemptKey);
  blobs++;
  scanBuffer(where, gitBuf("-C", root, "cat-file", "-p", sha), hits);
}

let commits = 0;
for (const c of git("-C", root, "rev-list", "--all").split("\n").filter(Boolean)) {
  commits++;
  scanText(`commit ${c.slice(0, 8)} message`, git("-C", root, "log", "-1", "--format=%B", c), hits);
}

const staged = git("-C", root, "diff", "--cached", "--name-only", "--diff-filter=d", "-z").split("\0").filter(Boolean);
if (staged.length) {
  const stagedSet = new Set(staged);
  for (const entry of git("-C", root, "ls-files", "--stage", "-z").split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const f = entry.slice(tab + 1);
    if (!stagedSet.has(f)) continue;
    const [mode, blobSha] = entry.slice(0, tab).split(" ");
    if (mode === "160000" || !blobSha) continue;
    scanBuffer(`staged:${f}`, gitBuf("-C", root, "cat-file", "-p", blobSha), hits);
  }
}

const unstaged = git("-C", root, "diff", "--name-only", "--diff-filter=d", "-z").split("\0").filter(Boolean);
for (const f of unstaged) {
  const full = path.join(root, f);
  let st;
  try {
    st = fs.lstatSync(full);
  } catch {
    continue;
  }
  if (!st.isFile()) continue;
  scanBuffer(`unstaged:${f}`, fs.readFileSync(full), hits);
}

const untracked = git("-C", root, "ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
for (const f of untracked) {
  const full = path.join(root, f);
  let st;
  try {
    st = fs.lstatSync(full);
  } catch {
    continue;
  }
  if (!st.isFile()) continue;
  scanBuffer(`untracked:${f}`, fs.readFileSync(full), hits);
}

for (const h of hits) console.log(h);
console.log(
  `scanned ${blobs} file versions, ${commits} commit messages, ${staged.length} staged files, ${unstaged.length} unstaged files, ${untracked.length} untracked files, ${SECRETS.length + PERSONAL.length} patterns + ${EXTRA.length} listed terms + web addresses: ${hits.length} hits`,
);
process.exit(hits.length ? 1 : 0);
