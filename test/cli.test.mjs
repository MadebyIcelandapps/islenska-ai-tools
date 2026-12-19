import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const bin = new URL("../bin/islenska.mjs", import.meta.url).pathname;
const evals = (f) => new URL(`../evals/${f}`, import.meta.url).pathname;
const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const suiteData = JSON.parse(fs.readFileSync(evals("is-guest-replies.json"), "utf8"));
const suiteCount = suiteData.cases.length;

const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
const runWithInput = (input, ...args) =>
  spawnSync(process.execPath, [bin, ...args], { encoding: "utf8", input });

function tmpFile(name, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-"));
  const file = path.join(dir, name);
  fs.writeFileSync(file, text, "utf8");
  return file;
}

function assertCleanExit2(r, label = "") {
  assert.equal(r.status, 2, `${label} expected exit 2, got ${r.status} (stderr: ${r.stderr})`);
  assert.ok(r.stderr.trim().length > 0, `${label} expected stderr error message`);
  assert.doesNotMatch(r.stderr, /\n\s+at\s+/, `${label} must not print a stack trace:\n${r.stderr}`);
}

test("--help / -h and --version / -v work globally and per subcommand", () => {
  for (const flag of ["--help", "-h"]) {
    const r = run(flag);
    assert.equal(r.status, 0, r.stderr);
    for (const cmd of ["check", "style", "declension", "eval", "scoreboard"]) {
      assert.match(r.stdout, new RegExp(`\\b${cmd}\\b`));
    }
  }
  for (const flag of ["--version", "-v"]) {
    const r = run(flag);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(pkg.version.replaceAll(".", "\\.")));
  }
  for (const cmd of ["style", "declension", "check", "eval", "scoreboard"]) {
    for (const flag of ["--help", "-h"]) {
      const r = run(cmd, flag);
      assert.equal(r.status, 0, `${cmd} ${flag}: ${r.stderr}`);
      assert.match(r.stdout, /Usage:/);
    }
  }
  assert.equal(run("--help", "style").status, 0);
});

test("style: exit 1 with rule, 0 when clean, --product before file, and default auto lang", () => {
  const badFile = tmpFile("a.txt", "Verð: 24.900 kr. án vsk.\n");
  const r = run("style", badFile);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.txt:1:\d+ error \[vsk\]/);

  const product = tmpFile("b.txt", "Móttaka fyrir lítil fyrirtæki.\n");
  assert.equal(run("style", product).status, 0);
  assert.equal(run("style", "--product", product).status, 1);

  // Default rules load both is and en with --lang auto: English line ignores Icelandic jargon rules,
  // while English VAT claim is caught.
  const enClean = tmpFile("en.txt", "Pricing and onboarding for rooms.\n");
  assert.equal(run("style", "--product", "--strict", enClean).status, 0);

  const enVat = tmpFile("en-vat.txt", "Price is 24,900 ISK incl. VAT.\n");
  const enVatRun = run("style", enVat);
  assert.equal(enVatRun.status, 1);
  assert.match(enVatRun.stdout, /\[vat-claim\]/);

  // Explicit single --rules defaults --lang to all.
  assert.equal(run("style", "--rules", "is", "--product", "--strict", enClean).status, 1);

  // Explicit --lang filters rule language.
  assert.equal(run("style", "--lang", "en", badFile).status, 0);
  assert.equal(run("style", "--lang", "is", enVat).status, 0);
});

test("style: --json, --strict, --fix, --write and stdin (-)", () => {
  const warnFile = tmpFile("warn.txt", "Vinsamlegast sendu okkur línu ef eitthvað er.\n");
  assert.equal(run("style", warnFile).status, 0);
  assert.equal(run("style", "--strict", warnFile).status, 1);

  const jsonRun = run("style", "--json", warnFile);
  assert.equal(jsonRun.status, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.command, "style");
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.summary.errors, 0);
  assert.equal(parsed.summary.warnings, 1);
  assert.equal(parsed.summary.total, 1);
  assert.equal(parsed.files[0].hits[0].rule, "vinsamlegast");

  const fixFile = tmpFile("fix.txt", "Þetta er smíðað á Íslandi.\n");
  const fixRun = run("style", "--fix", fixFile);
  assert.equal(fixRun.status, 0);
  assert.equal(fixRun.stdout, "Þetta er gert á Íslandi.\n");
  assert.equal(fs.readFileSync(fixFile, "utf8"), "Þetta er smíðað á Íslandi.\n");

  const writeRun = run("style", "--write", fixFile);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(fixFile, "utf8"), "Þetta er gert á Íslandi.\n");
  assert.equal(run("style", fixFile).status, 0);

  const stdinCheck = runWithInput("Verð: 24.900 kr. án vsk.\n", "style", "-");
  assert.equal(stdinCheck.status, 1);
  assert.match(stdinCheck.stdout, /-:1:\d+ error \[vsk\]/);

  const stdinFix = runWithInput("Þetta er smíðað á Íslandi.\n", "style", "-", "--fix");
  assert.equal(stdinFix.status, 0);
  assert.equal(stdinFix.stdout, "Þetta er gert á Íslandi.\n");

  assertCleanExit2(runWithInput("hi\n", "style", "-", "--write"), "style --write stdin");
});

test("declension: weak, strong, 4-form, --json, --fix, --write, --strict and stdin (-)", () => {
  const f = tmpFile("c.txt", "Takk fyrir að prófa Vaki.\n");
  const r = run("declension", f, "--name", "Vaki:veikt-kk-i");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Vaka/);

  // Strong noun pattern
  const strongBad = tmpFile("strong.txt", "Kveðja frá Hraun.\n");
  const strongRun = run("declension", "--name", "Hraun:sterkt-hk-0", strongBad);
  assert.equal(strongRun.status, 1);
  assert.match(strongRun.stdout, /Hrauni/);
  const strongOk = tmpFile("strong-ok.txt", "Kveðja frá Hrauni.\n");
  assert.equal(run("declension", "--name", "Hraun:sterkt-hk-0", strongOk).status, 0);

  // Explicit 4-form --name
  const fourBad = tmpFile("four.txt", "Bókun til Dæmi.\n");
  const fourRun = run("declension", "--name", "Dæmi:Dæmi,Dæmi,Dæmi,Dæmis", fourBad);
  assert.equal(fourRun.status, 1);
  assert.match(fourRun.stdout, /Dæmis/);
  const fourOk = tmpFile("four-ok.txt", "Bókun til Dæmis.\n");
  assert.equal(run("declension", "--name", "Dæmi:Dæmi,Dæmi,Dæmi,Dæmis", fourOk).status, 0);

  // --json
  const jsonRun = run("declension", "--json", "--name", "Vaki:veikt-kk-i", f);
  assert.equal(jsonRun.status, 1);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.command, "declension");
  assert.equal(parsed.summary.errors, 1);
  assert.equal(parsed.files[0].hits[0].found, "Vaki");

  // --strict on ambiguous warning
  const warnFile = tmpFile("ambig.txt", "Við Vaki komum.\n");
  assert.equal(run("declension", "--name", "Vaki:veikt-kk-i", warnFile).status, 0);
  assert.equal(run("declension", "--strict", "--name", "Vaki:veikt-kk-i", warnFile).status, 1);

  // --fix on stdin and --write on file
  const stdinFix = runWithInput("Takk fyrir að prófa Vaki.\n", "declension", "--name", "Vaki:veikt-kk-i", "--fix", "-");
  assert.equal(stdinFix.status, 0);
  assert.equal(stdinFix.stdout, "Takk fyrir að prófa Vaka.\n");

  const writeRun = run("declension", "--name", "Vaki:veikt-kk-i", "--write", f);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(f, "utf8"), "Takk fyrir að prófa Vaka.\n");

  assertCleanExit2(runWithInput("hi\n", "declension", "--name", "Vaki:veikt-kk-i", "--write", "-"), "declension --write stdin");
});

test("check: combines style, declension, language and facts number tracing", () => {
  const facts = tmpFile("facts.txt", "Tveggja manna herbergi kostar 24.900 kr. á nótt. Innritun er kl. 15:00.\n");
  const clean = tmpFile("clean.txt", "Tveggja manna herbergi kostar 24.900 kr. á nótt. Prófaðu Vaka hér.\n");
  const cleanRun = run("check", clean, "--name", "Vaki:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
  assert.equal(cleanRun.status, 0, cleanRun.stdout);

  const combined = tmpFile(
    "combined.txt",
    "Þetta er smíðað til að prófa Vaki. Herbergið kostar 29.900 kr. Parking is free right outside the house.\n",
  );
  const humanRun = run("check", combined, "--name", "Vaki:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
  assert.equal(humanRun.status, 1);
  assert.match(humanRun.stdout, /\[style:smid\]/);
  assert.match(humanRun.stdout, /\[declension\]/);
  assert.match(humanRun.stdout, /\[language-mix\]/);
  assert.match(humanRun.stdout, /\[numbers\]/);

  const jsonRun = run("check", "--json", combined, "--name", "Vaki:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
  assert.equal(jsonRun.status, 1);
  const report = JSON.parse(jsonRun.stdout);
  assert.equal(report.command, "check");
  assert.equal(report.files[0].style.length, 1);
  assert.equal(report.files[0].declension.length, 1);
  assert.equal(report.files[0].language.detected, "is");
  assert.equal(report.files[0].language.mismatch, false);
  assert.equal(report.files[0].language.foreignSentences.length, 1);
  assert.equal(report.files[0].numbers.length, 1);
  assert.equal(report.files[0].numbers[0].raw, "29.900");
  assert.equal(report.summary.errors, 4);

  // Language mismatch with --expect-lang
  const enDoc = tmpFile("en-doc.txt", "How much is a single room? Parking is free right outside.\n");
  const mismatchRun = run("check", "--json", "--expect-lang", "is", enDoc);
  assert.equal(mismatchRun.status, 1);
  const mismatchJson = JSON.parse(mismatchRun.stdout);
  assert.equal(mismatchJson.files[0].language.mismatch, true);
  assert.equal(mismatchJson.files[0].language.detected, "en");

  // Auto-detected foreign sentence without --expect-lang warns, and fails under --strict
  const mixed = tmpFile(
    "mixed.txt",
    "Tveggja manna herbergið kostar 24.900 kr. á nótt og innritun er frá kl. 15:00. Það eru ókeypis bílastæði við húsið. Parking is free right outside the house.\n",
  );
  assert.equal(run("check", mixed).status, 0);
  assert.equal(run("check", "--strict", mixed).status, 1);
  assert.equal(run("check", "--expect-lang", "is", mixed).status, 1);

  // --fix and --write apply style + declension fixes together
  const fixBoth = tmpFile("both.txt", "Þetta er smíðað til að prófa Vaki.\n");
  const fixRun = run("check", "--fix", "--name", "Vaki:veikt-kk-i", fixBoth);
  assert.equal(fixRun.status, 0);
  assert.equal(fixRun.stdout, "Þetta er gert til að prófa Vaka.\n");

  const writeRun = run("check", "--write", "--name", "Vaki:veikt-kk-i", fixBoth);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(fixBoth, "utf8"), "Þetta er gert til að prófa Vaka.\n");

  // stdin with check --fix
  const stdinCheck = runWithInput("Þetta er smíðað til að prófa Vaki.\n", "check", "--fix", "--name", "Vaki:veikt-kk-i", "-");
  assert.equal(stdinCheck.status, 0);
  assert.equal(stdinCheck.stdout, "Þetta er gert til að prófa Vaka.\n");
  assertCleanExit2(runWithInput("hi\n", "check", "--write", "-"), "check --write stdin");
});

test("eval: good replies pass, bad replies fail, --json, JSONL and stdin (-) work", () => {
  const ok = run("eval", evals("is-guest-replies.json"), evals("replies-good.json"));
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, new RegExp(`${suiteCount} of ${suiteCount} scored cases passed`));
  assert.match(ok.stdout, /100\.0%/);
  assert.match(ok.stdout, /By domain:/);
  assert.match(ok.stdout, /guesthouse:/);
  assert.match(ok.stdout, /support:/);

  const no = run("eval", evals("is-guest-replies.json"), evals("replies-bad.json"));
  assert.equal(no.status, 1);
  assert.match(no.stdout, new RegExp(`0 of ${suiteCount} scored cases passed`));
  assert.match(no.stdout, /FAIL /);

  const jsonRun = run("eval", "--json", evals("is-guest-replies.json"), evals("replies-good.json"));
  assert.equal(jsonRun.status, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.total, suiteCount);
  assert.equal(parsed.scored, suiteCount);
  assert.equal(parsed.passed, suiteCount);
  assert.equal(parsed.passRate, 100);

  // JSONL file and stdin
  const goodMap = JSON.parse(fs.readFileSync(evals("replies-good.json"), "utf8")).replies;
  const jsonlText =
    ["is-price", "en-price"]
      .map((id) => JSON.stringify({ id, reply: goodMap[id] }))
      .join("\n") + "\n";
  const jsonlFile = tmpFile("partial.jsonl", jsonlText);
  const jsonlRun = run("eval", evals("is-guest-replies.json"), jsonlFile);
  assert.equal(jsonlRun.status, 0, jsonlRun.stdout);
  assert.match(jsonlRun.stdout, /2 of 2 scored cases passed/);

  const stdinRun = runWithInput(jsonlText, "eval", evals("is-guest-replies.json"), "-");
  assert.equal(stdinRun.status, 0, stdinRun.stdout);
  assert.match(stdinRun.stdout, /2 of 2 scored cases passed/);
});

test("scoreboard: table, markdown, json, bare filenames and JSONL inputs", () => {
  const suitePath = evals("is-guest-replies.json");
  const goodPath = evals("replies-good.json");
  const badPath = evals("replies-bad.json");

  const tableRun = run("scoreboard", suitePath, `good=${goodPath}`, `bad=${badPath}`);
  assert.equal(tableRun.status, 0, tableRun.stderr);
  assert.match(tableRun.stdout, /Overall Ranking/);
  assert.match(tableRun.stdout, /Pass Rate by Domain/);
  assert.match(tableRun.stdout, /\bgood\b/);
  assert.match(tableRun.stdout, /\bbad\b/);

  const mdRun = run("scoreboard", suitePath, `good=${goodPath}`, `bad=${badPath}`, "--format", "markdown");
  assert.equal(mdRun.status, 0, mdRun.stderr);
  assert.match(mdRun.stdout, /## Overall/);
  assert.match(mdRun.stdout, /## By Domain/);
  assert.match(mdRun.stdout, /\| Rank \| Model \|/);

  const jsonRun = run("scoreboard", suitePath, `good=${goodPath}`, `bad=${badPath}`, "--json");
  assert.equal(jsonRun.status, 0, jsonRun.stderr);
  const board = JSON.parse(jsonRun.stdout);
  assert.equal(board.suite.total, suiteCount);
  assert.equal(board.models[0].name, "good");
  assert.equal(board.models[0].rank, 1);
  assert.equal(board.models[0].passRate, 100);
  assert.equal(board.models[1].name, "bad");
  assert.equal(board.models[1].rank, 2);
  assert.equal(board.models[1].passRate, 0);

  // Bare file paths derive model name from filename stem, and JSONL works too.
  const goodMap = JSON.parse(fs.readFileSync(goodPath, "utf8")).replies;
  const jsonlFile = tmpFile("mini-model.jsonl", JSON.stringify({ id: "is-price", reply: goodMap["is-price"] }) + "\n");
  const bareRun = run("scoreboard", suitePath, goodPath, jsonlFile, "--format", "json");
  assert.equal(bareRun.status, 0, bareRun.stderr);
  const bareBoard = JSON.parse(bareRun.stdout);
  assert.deepEqual(
    bareBoard.models.map((m) => m.name),
    ["replies-good", "mini-model"],
  );
});

test("bad usage, unknown flags, malformed --name, invalid options and missing files exit 2 without stack traces", () => {
  const existing = tmpFile("ok.txt", "Halló.\n");
  const missing = path.join(os.tmpdir(), "islenska-does-not-exist-99999.txt");

  const cases = [
    ["no args", []],
    ["unknown command", ["bogus"]],
    ["unknown flag on style", ["style", "--prodcut", existing]],
    ["missing --rules value", ["style", "--rules"]],
    ["missing --lang value", ["style", "--lang"]],
    ["invalid --lang value", ["style", "--lang", "fr", existing]],
    ["nonexistent style file", ["style", missing]],
    ["declension missing --name", ["declension", existing]],
    ["declension missing --name value", ["declension", "--name"]],
    ["declension malformed --name no colon", ["declension", "--name", "Vaki", existing]],
    ["declension unknown pattern", ["declension", "--name", "Vaki:bogus", existing]],
    ["declension wrong ending for pattern", ["declension", "--name", "Jón:veikt-kk-i", existing]],
    ["declension 3 forms", ["declension", "--name", "Dæmi:a,b,c", existing]],
    ["declension empty form", ["declension", "--name", "Dæmi:a,,c,d", existing]],
    ["check unknown flag", ["check", "--bogus", existing]],
    ["check invalid --expect-lang", ["check", "--expect-lang", "de", existing]],
    ["check missing --facts file", ["check", "--facts", missing, existing]],
    ["eval wrong arg count", ["eval", evals("is-guest-replies.json")]],
    ["eval missing file", ["eval", evals("is-guest-replies.json"), missing]],
    ["scoreboard fewer than 1 model", ["scoreboard", evals("is-guest-replies.json")]],
    ["scoreboard invalid format", ["scoreboard", evals("is-guest-replies.json"), evals("replies-good.json"), "--format", "xml"]],
    ["scoreboard missing file", ["scoreboard", evals("is-guest-replies.json"), `a=${missing}`]],
    ["scoreboard duplicate model", ["scoreboard", evals("is-guest-replies.json"), `a=${evals("replies-good.json")}`, `a=${evals("replies-bad.json")}`]],
  ];

  for (const [label, args] of cases) {
    assertCleanExit2(run(...args), label);
  }
});

test("CLI edge cases: URL masking in check, --fix exit codes and multi-file refusal, invalid suite JSON, --flag=value and directory input", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-cli-edge-"));
  const urlDoc = path.join(dir, "url.txt");
  const unfixable = path.join(dir, "unfixable.txt");
  const badSuite = path.join(dir, "bad-suite.json");
  fs.writeFileSync(urlDoc, "Bókun er opin á https://example.com/rooms-and-free-parking-for-our-guests alla daga.\n");
  fs.writeFileSync(unfixable, "Verð er 24.900 kr. án vsk. Sendu rafpóst.\n");
  fs.writeFileSync(badSuite, "{}\n");

  // English-worded URL inside Icelandic sentence must not trigger false language mismatch or foreign-sentence hits.
  const urlRes = run("check", "--expect-lang=is", "--json", urlDoc);
  assert.equal(urlRes.status, 0, urlRes.stdout + urlRes.stderr);
  const urlData = JSON.parse(urlRes.stdout);
  assert.equal(urlData.files[0].language.detected, "is");
  assert.equal(urlData.files[0].language.mismatch, false);
  assert.deepEqual(urlData.files[0].language.foreignSentences, []);

  // --fix prints rewritten text to stdout and still exits 1 when unfixable errors (vsk) remain.
  const fixStyle = run("style", "--fix", unfixable);
  assert.equal(fixStyle.status, 1, fixStyle.stdout + fixStyle.stderr);
  assert.equal(fixStyle.stdout, "Verð er 24.900 kr. án vsk. Sendu tölvupóst.\n");

  const fixCheck = run("check", "--fix", unfixable);
  assert.equal(fixCheck.status, 1, fixCheck.stdout + fixCheck.stderr);
  assert.equal(fixCheck.stdout, "Verð er 24.900 kr. án vsk. Sendu tölvupóst.\n");

  // --fix --json returns fixed text plus remaining findings.
  const fixJson = run("style", "--fix", "--json", unfixable);
  assert.equal(fixJson.status, 1);
  const fixJsonData = JSON.parse(fixJson.stdout);
  assert.equal(fixJsonData.files[0].fixed, "Verð er 24.900 kr. án vsk. Sendu tölvupóst.\n");
  assert.equal(fixJsonData.summary.errors, 1);

  // Multi-file --fix without --write/--json exits 2 cleanly instead of concatenating stdout.
  assertCleanExit2(run("style", "--fix", urlDoc, unfixable), "multi-file style --fix");
  assertCleanExit2(run("check", "--fix", urlDoc, unfixable), "multi-file check --fix");

  // Directory input and non-suite JSON ({}) both exit 2 without stack traces.
  assertCleanExit2(run("style", dir), "directory input");
  assertCleanExit2(run("eval", badSuite, evals("replies-good.json")), "invalid suite JSON");
  assertCleanExit2(run("scoreboard", badSuite, evals("replies-good.json")), "scoreboard invalid suite JSON");
});

test("root barrel src/index.mjs and types/*.d.ts match all runtime module exports", async () => {
  const barrel = await import("../src/index.mjs");
  const modules = {
    declension: await import("../src/declension.mjs"),
    style: await import("../src/style.mjs"),
    evals: await import("../src/evals.mjs"),
    scoreboard: await import("../src/scoreboard.mjs"),
    language: await import("../src/language.mjs"),
    numbers: await import("../src/numbers.mjs"),
    text: await import("../src/text.mjs"),
  };

  const expectedExports = new Set();
  for (const [modName, mod] of Object.entries(modules)) {
    for (const sym of Object.keys(mod)) {
      expectedExports.add(sym);
      assert.ok(Object.hasOwn(barrel, sym), `src/index.mjs is missing export "${sym}" from src/${modName}.mjs`);
      assert.strictEqual(barrel[sym], mod[sym], `src/index.mjs export "${sym}" does not match src/${modName}.mjs`);
    }
  }
  assert.deepEqual([...Object.keys(barrel)].sort(), [...expectedExports].sort());

  // Check every subpath types/*.d.ts declares every runtime export of its module.
  const declaredValues = (dtsText) =>
    new Set([...dtsText.matchAll(/^export\s+(?:declare\s+)?(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)].map((m) => m[1]));

  const subpathModules = ["declension", "style", "evals", "scoreboard", "language", "numbers"];
  const allDtsSymbols = new Set();
  for (const modName of subpathModules) {
    const dtsPath = new URL(`../types/${modName}.d.ts`, import.meta.url);
    const dts = fs.readFileSync(dtsPath, "utf8");
    const declared = declaredValues(dts);
    for (const sym of Object.keys(modules[modName])) {
      assert.ok(declared.has(sym), `types/${modName}.d.ts is missing declaration for "${sym}"`);
      allDtsSymbols.add(sym);
    }
  }

  // Check types/index.d.ts re-exports all subpath declarations and declares all src/text.mjs exports.
  const indexDts = fs.readFileSync(new URL("../types/index.d.ts", import.meta.url), "utf8");
  for (const modName of subpathModules) {
    assert.match(indexDts, new RegExp(`export\\s+\\*\\s+from\\s+["']\\./${modName}\\.js["']`));
  }
  const indexDeclared = declaredValues(indexDts);
  for (const sym of Object.keys(modules.text)) {
    assert.ok(indexDeclared.has(sym), `types/index.d.ts is missing declaration for text export "${sym}"`);
    allDtsSymbols.add(sym);
  }
  assert.deepEqual([...allDtsSymbols].sort(), [...expectedExports].sort());

  // Verify package.json exports map points to existing import and types files.
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    assert.equal(typeof target, "object", `package.json export "${subpath}" should specify types and import`);
    assert.ok(fs.existsSync(new URL(`../${target.types}`, import.meta.url)), `missing ${target.types}`);
    assert.ok(fs.existsSync(new URL(`../${target.import}`, import.meta.url)), `missing ${target.import}`);
  }
});
