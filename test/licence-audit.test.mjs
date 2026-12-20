import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walkFiles(dir, exts = [".mjs", ".js", ".json", ".html", ".css", ".d.ts"]) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

test("zero BÍN data files, SHsnid dumps or BÍN GUIDs exist anywhere in src/, rules/, web/ or test/", () => {
  const forbiddenNames = /SHsnid|KSnap|bin_dump|dm_ii|ritmyndir/i;
  const binGuidRe = /"guid"\s*:\s*"[0-9a-f]{32}"/i;
  const dirs = ["src", "rules", "web", "test"].map((d) => path.join(ROOT, d));
  for (const dir of dirs) {
    for (const file of walkFiles(dir)) {
      const rel = path.relative(ROOT, file);
      assert.equal(forbiddenNames.test(rel), false, `forbidden external data file: ${rel}`);
      const content = fs.readFileSync(file, "utf8");
      assert.equal(binGuidRe.test(content), false, `BÍN GUID hash found in ${rel}`);
    }
  }
});

test("package.json declares zero runtime dependencies and MIT licence", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.dependencies, undefined, "package must have zero runtime dependencies");
  assert.equal(pkg.peerDependencies, undefined);
});

test("zero literal em dashes or en-dash sentence punctuation in src/, rules/, web/ and scripts/", () => {
  const EM_DASH = "\u2014";
  const EN_DASH_PUNCT = /(?<=\s)\u2013(?=\s)/;
  const dirs = ["src", "rules", "web", "scripts"].map((d) => path.join(ROOT, d));
  for (const dir of dirs) {
    for (const file of walkFiles(dir)) {
      const rel = path.relative(ROOT, file);
      const content = fs.readFileSync(file, "utf8");
      assert.equal(content.includes(EM_DASH), false, `literal em dash in ${rel}`);
      assert.equal(EN_DASH_PUNCT.test(content), false, `en-dash sentence punctuation in ${rel}`);
    }
  }
});

test("core browser modules contain zero node:* imports and zero external fetch URLs", () => {
  const coreFiles = [
    "src/text.mjs",
    "src/language.mjs",
    "src/numbers.mjs",
    "src/style-core.mjs",
    "src/declension-core.mjs",
    "src/tokenize.mjs",
    "src/declension-v2.mjs",
    "src/syntax.mjs",
    "src/numerals.mjs",
    "src/cohesion.mjs",
    "src/readability.mjs",
    "src/profiles.mjs",
    "src/pipeline-core.mjs",
  ];
  const nodeImportRe = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']node:/;
  const fetchCallRe = /\bfetch\s*\(/;
  for (const rel of coreFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, "utf8");
    assert.equal(nodeImportRe.test(src), false, `${rel} must not import node:*`);
    assert.equal(fetchCallRe.test(src), false, `${rel} must never perform network fetch()`);
  }
});
