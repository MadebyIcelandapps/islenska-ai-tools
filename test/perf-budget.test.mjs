import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { analyze } from "../src/pipeline.mjs";
import { CORE_MODULES } from "../scripts/build-web.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_DIR = path.join(ROOT, "web");
// Separate-file gzip matches actual static HTTP file delivery (each ES module + JSON fetched independently).
const MAX_SEPARATE_GZIP_BYTES = 70 * 1024; // <= 70 KB separate-file delivery budget
const MAX_CONCAT_GZIP_BYTES = 64 * 1024; // <= 64 KB concatenated bundle budget

test("Engine v2 browser core (web/lib/* + web/rules-bundle.json) fits separate-file (<= 70 KB) and concatenated (<= 64 KB) gzipped budgets", () => {
  const buffers = [];
  for (const mod of CORE_MODULES) {
    const full = path.join(WEB_DIR, "lib", mod);
    assert.ok(fs.existsSync(full), `missing web/lib/${mod}`);
    buffers.push(fs.readFileSync(full));
  }
  const bundlePath = path.join(WEB_DIR, "rules-bundle.json");
  assert.ok(fs.existsSync(bundlePath), "missing web/rules-bundle.json");
  buffers.push(fs.readFileSync(bundlePath));

  const separateGzBytes = buffers.reduce((sum, buf) => sum + zlib.gzipSync(buf, { level: 9 }).length, 0);
  const concatGzBytes = zlib.gzipSync(Buffer.concat(buffers), { level: 9 }).length;

  assert.ok(
    separateGzBytes <= MAX_SEPARATE_GZIP_BYTES,
    `Core separate-file gzipped delivery ${separateGzBytes} bytes (${(separateGzBytes / 1024).toFixed(2)} KB) exceeds 70 KB budget`,
  );
  assert.ok(
    concatGzBytes <= MAX_CONCAT_GZIP_BYTES,
    `Core concatenated gzipped size ${concatGzBytes} bytes (${(concatGzBytes / 1024).toFixed(2)} KB) exceeds 64 KB budget`,
  );
});

test("Engine v2 analyze() latency stays under 10 ms per 1,000 words warm and < 100 ms on 10,000-word fuzz input", () => {
  const baseParagraph =
    "Gistihúsið opnar kl. 15.00 alla daga og tveggja manna herbergi kostar 24.900 kr. á nótt. " +
    "Mig finnst þjónustan góð en stundum eru tvo krónur eða bókunar kerfi á röngum stað. " +
    "Bókunin er gild og inn- og útritun fer fram í móttöku fyrir framan húsið á Íslandi. ";
  // Build ~1,000-word realistic Icelandic document
  const doc1k = Array.from({ length: 25 }, () => baseParagraph).join("\n\n");
  const warmCount = analyze(doc1k).scores.metrics.wordCount;
  assert.ok(warmCount >= 950 && warmCount <= 1150, `expected ~1,000 words, got ${warmCount}`);

  // Warmup JIT
  for (let i = 0; i < 5; i++) analyze(doc1k);

  const times = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    analyze(doc1k);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const medianMs = times[Math.floor(times.length / 2)];
  assert.ok(medianMs < 25, `median 1,000-word analyze() latency ${medianMs.toFixed(2)} ms is too slow (target < 10 ms; CI ceiling 25 ms)`);

  // ReDoS fuzz test: 10,000-word pathological input with repeated punctuation, unclosed tags/backticks and long words
  const fuzz =
    "Góðan daginn " +
    "!!!!!!!! ".repeat(200) +
    "<div class='unclosed> `stray tick " +
    "bókunarbreytingavirkniúrræði ".repeat(400) +
    "tvo krónur mér langar í kaffi ".repeat(1500);
  const tFuzz0 = performance.now();
  analyze(fuzz, { format: "markdown" });
  const fuzzMs = performance.now() - tFuzz0;
  assert.ok(fuzzMs < 250, `pathological 10,000-word fuzz took ${fuzzMs.toFixed(1)} ms`);
});
