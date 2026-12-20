#!/usr/bin/env node
// Counts how often native Icelandic writers use each rule's flagged form and its
// natural alternative, and writes the counts to rules/evidence.json.
//
//   node scripts/native-evidence.mjs [--only id,id] [--refresh]
//
// Source: the Icelandic Gigaword Corpus (Risamálheildin, Árni Magnússon Institute),
// searched through its public Korp service at malheildir.arnastofnun.is. Only the
// parts published under CC BY 4.0 are counted: news part 1 (Vísir, RÚV, Fréttablaðið,
// Mannlíf, up to 2023) and the social part (Bland, Hugi, Málefnin forums and Twitter,
// up to 2021). Only numbers are stored, never text. "recent" counts texts dated 2018
// or later; "all" counts every year. Recent use decides; all years break a tie at zero.
// One request a second, results cached in the output file so a rerun only asks for
// what is new.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, loadRules } from "../src/style.mjs";

export const BACKEND = "https://malheildir.arnastofnun.is/korp-api";
export const CORPORA = [
  "IGC2410EXT_NEWS1_VISIR", "IGC2410EXT_NEWS1_RUV", "IGC2410EXT_NEWS1_FRETTABLADIDIS", "IGC2410EXT_NEWS1_MANNLIF",
  "IGC22_SOCIAL1_BLAND", "IGC22_SOCIAL1_HUGI", "IGC22_SOCIAL1_MALEFNIN", "IGC22_SOCIAL3",
];
const OUT = new URL("../rules/evidence.json", import.meta.url);
const RECENT = 20180101;

/** Adds the date condition to every token of a CQP query. */
export function recentQuery(cqp) {
  const date = `int(_.text_datefrom) >= ${RECENT}`;
  return cqp.replace(/\[([^\]]*)\]/g, (_, inner) => (inner.trim() ? `[${inner} & ${date}]` : `[${date}]`));
}

/** Build the Korp query URL against the live /korp-api endpoint. */
export function buildQueryUrl(cqp, { backend = BACKEND, corpora = CORPORA } = {}) {
  const url = new URL(`${backend.replace(/\/+$/, "")}/query`);
  url.searchParams.set("corpus", corpora.join(","));
  url.searchParams.set("cqp", cqp);
  url.searchParams.set("start", "0");
  url.searchParams.set("end", "0");
  return url;
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseRetryAfterMs(header, nowMs = Date.now()) {
  if (!header) return 0;
  const trimmed = String(header).trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : 0;
}

export async function fetchHits(
  cqp,
  { fetchImpl = fetch, sleep = defaultSleep, backend = BACKEND, corpora = CORPORA, maxAttempts = 5 } = {},
) {
  const url = buildQueryUrl(cqp, { backend, corpora });
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
      if (res.status === 429) {
        await res.body?.cancel?.();
        if (attempt === maxAttempts) throw new Error("Korp API rate limited (HTTP 429)");
        const retryMs = parseRetryAfterMs(res.headers?.get?.("retry-after"));
        await sleep(Math.max(30_000 * 2 ** (attempt - 1), retryMs));
        continue;
      }
      if (!res.ok) {
        throw new Error(`Korp API HTTP ${res.status}`);
      }
      const body = await res.json();
      if (typeof body.hits === "number") return body.hits;
      throw new Error(JSON.stringify(body.ERROR ?? body).slice(0, 200));
    } catch (e) {
      if (attempt === maxAttempts) throw e;
      await sleep(5000 * attempt);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;
  const refresh = args.includes("--refresh");

  const store = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  store._about = "Counts from the Icelandic Gigaword Corpus (CC BY 4.0 parts only), via malheildir.arnastofnun.is/korp-api. recent = texts dated 2018 or later. Written by scripts/native-evidence.mjs; numbers only, no text.";
  store._corpora = CORPORA;
  store.rules ??= {};
  const rules = loadRules(["is", ...PRESETS]).filter((r) => r.evidence && (!only || only.has(r.id)));
  let asked = 0;
  for (const r of rules) {
    const old = store.rules[r.id];
    if (!refresh && old && old.flaggedQuery === r.evidence.flagged && old.naturalQuery === r.evidence.natural) continue;
    const row = { flaggedQuery: r.evidence.flagged, naturalQuery: r.evidence.natural };
    for (const [k, q] of [["flagged", r.evidence.flagged], ["natural", r.evidence.natural]]) {
      row[k] = { recent: await fetchHits(recentQuery(q)), all: await fetchHits(q) };
      asked += 2;
      await defaultSleep(1000);
    }
    row.checked = new Date().toISOString().slice(0, 10);
    store.rules[r.id] = row;
    fs.writeFileSync(OUT, JSON.stringify(store, null, 1) + "\n");
    console.log(`${r.id}: flagged ${row.flagged.recent}/${row.flagged.all}  natural ${row.natural.recent}/${row.natural.all}`);
  }
  console.log(`done, ${asked} queries, ${Object.keys(store.rules).length} rules with counts`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
