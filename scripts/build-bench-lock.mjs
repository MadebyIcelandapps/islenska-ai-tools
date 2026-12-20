#!/usr/bin/env node
// Deterministic lock builder/checker for Íslenska-Bench v2 (evals/v2/dataset.lock.json).
// Usage:
//   node scripts/build-bench-lock.mjs [--suite evals/v2/dev.jsonl] [--pairs evals/v2/token-pairs.json] [--out evals/v2/dataset.lock.json] [--check]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDatasetLock,
  canonicalJson,
  loadBenchV2,
  lockDigest,
  sha256Hex,
  validateSuiteSelfChecks,
  verifyDatasetLock,
} from "../src/bench-v2.mjs";
import { loadTokenPairs } from "../src/bench-cost.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
let suitePath = path.join(ROOT, "evals/v2/dev.jsonl");
let pairsPath = path.join(ROOT, "evals/v2/token-pairs.json");
let outPath = path.join(ROOT, "evals/v2/dataset.lock.json");
let checkOnly = false;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--suite") suitePath = path.resolve(argv[++i]);
  else if (a === "--pairs") pairsPath = path.resolve(argv[++i]);
  else if (a === "--out") outPath = path.resolve(argv[++i]);
  else if (a === "--check") checkOnly = true;
  else {
    console.error(`Unknown argument: ${a}`);
    process.exit(2);
  }
}

const cases = loadBenchV2(suitePath);
const selfCheck = validateSuiteSelfChecks(cases);
if (!selfCheck.ok) {
  console.error(`Self-check failed on ${selfCheck.errors.length} case(s):`);
  for (const err of selfCheck.errors.slice(0, 15)) {
    console.error(" ", JSON.stringify(err));
  }
  process.exit(1);
}

let tokenPairsHash = null;
if (fs.existsSync(pairsPath)) {
  const pairsDoc = loadTokenPairs(pairsPath);
  tokenPairsHash = sha256Hex(canonicalJson(pairsDoc));
}

if (checkOnly) {
  const existing = JSON.parse(fs.readFileSync(outPath, "utf8"));
  const res = verifyDatasetLock(cases, existing);
  if (!res.ok) {
    console.error("Lock verification failed:");
    for (const e of res.errors) console.error(" ", e);
    process.exit(1);
  }
  if (existing.tokenPairsHash !== tokenPairsHash) {
    console.error(`tokenPairsHash mismatch: lock=${existing.tokenPairsHash} actual=${tokenPairsHash}`);
    process.exit(1);
  }
  console.log(`OK ${path.relative(ROOT, outPath)} (${cases.length} cases, digest ${res.digest.slice(0, 16)})`);
  process.exit(0);
}

let preservedCanary = null;
if (fs.existsSync(outPath)) {
  try {
    const prev = JSON.parse(fs.readFileSync(outPath, "utf8"));
    if (typeof prev.canary === "string" && prev.canary.startsWith("ISLENSKA-BENCH EXCLUDE FROM TRAINING | GUID ")) {
      preservedCanary = prev.canary;
    }
  } catch {
    // regenerate canary
  }
}

const lock = buildDatasetLock(cases, {
  split: cases[0].split,
  canary: preservedCanary || undefined,
  tokenPairsHash,
});
fs.writeFileSync(outPath, JSON.stringify(lock, null, 2) + "\n", "utf8");
console.log(`Wrote ${path.relative(ROOT, outPath)} (${cases.length} cases, digest ${lockDigest(lock).slice(0, 16)})`);
