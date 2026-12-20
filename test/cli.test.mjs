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
    for (const cmd of ["check", "style", "declension", "eval", "scoreboard", "bench", "site-check"]) {
      assert.match(r.stdout, new RegExp(`\\b${cmd}\\b`));
    }
  }
  for (const flag of ["--version", "-v"]) {
    const r = run(flag);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(pkg.version.replaceAll(".", "\\.")));
  }
  for (const cmd of ["style", "declension", "check", "eval", "scoreboard", "bench", "site-check"]) {
    for (const flag of ["--help", "-h"]) {
      const r = run(cmd, flag);
      assert.equal(r.status, 0, `${cmd} ${flag}: ${r.stderr}`);
      assert.match(r.stdout, /Usage:/);
    }
  }
  assert.equal(run("--help", "style").status, 0);
});

test("style: exit 1 with rule, 0 when clean, --product, --preset, custom --rules file, and default auto lang", () => {
  const badFile = tmpFile("a.txt", "Gistihúsið er í Íslandi.\n");
  const r = run("style", badFile);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.txt:1:\d+ error \[i-islandi\]/);

  const product = tmpFile("b.txt", "Sjáðu nýtt pricing í dag.\n");
  assert.equal(run("style", product).status, 0);
  assert.equal(run("style", "--product", "--strict", product).status, 1);

  // Default rules load objective Icelandic only: tone/contraction/formal rules stay clean by default.
  const enClean = tmpFile("en.txt", "Pricing and onboarding for rooms.\n");
  assert.equal(run("style", "--product", "--strict", enClean).status, 0);
  const viltThu = tmpFile("vilt.txt", "Vilt þú bóka herbergi?\n");
  assert.equal(run("style", "--product", "--strict", viltThu).status, 0);
  // Opting in via --preset casual enables contraction warnings only when requested.
  assert.equal(run("style", "--preset", "casual", viltThu).status, 0);
  const viltStrict = run("style", "--preset", "casual", "--strict", viltThu);
  assert.equal(viltStrict.status, 1);
  assert.match(viltStrict.stdout, /warning \[uncontracted-vilt\]/);

  // Unsafe fixes never corrupt valid Icelandic in CLI.
  const safeSpeak = runWithInput("Talaðu við okkur á íslensku.\n", "style", "--fix", "-");
  assert.equal(safeSpeak.status, 0);
  assert.equal(safeSpeak.stdout, "Talaðu við okkur á íslensku.\n");
  const safeAccuse = runWithInput("Við sökum hann um þjófnað.\n", "style", "--preset", "plain", "--fix", "-");
  assert.equal(safeAccuse.status, 0);
  assert.equal(safeAccuse.stdout, "Við sökum hann um þjófnað.\n");

  // Explicit --rules en notifies the user that 0 style rules are active.
  const emptyEn = runWithInput("Hello world.\n", "style", "--rules", "en", "-");
  assert.equal(emptyEn.status, 0);
  assert.match(emptyEn.stdout, /0 style rules active/);

  // Custom house-rules JSON works via --rules (combined with bundled is or standalone).
  const customRules = tmpFile(
    "custom-house.json",
    JSON.stringify({
      lang: "en",
      rules: [{ id: "no-synergy", why: "Custom English rule banning synergy.", pattern: "{LB}synergy{RB}", severity: "error" }],
    }),
  );
  const enCustom = tmpFile("en-custom.txt", "We bring synergy to every stay.\n");
  assert.equal(run("style", enCustom).status, 0);
  const customRun = run("style", "--rules", "is", "--rules", customRules, enCustom);
  assert.equal(customRun.status, 1);
  assert.match(customRun.stdout, /\[no-synergy\]/);

  // Explicit single --rules defaults --lang to all.
  assert.equal(run("style", "--rules", "is", "--product", "--strict", enClean).status, 1);

  // Explicit --lang filters rule language.
  assert.equal(run("style", "--lang", "en", badFile).status, 0);
  assert.equal(run("style", "--rules", "is", "--rules", customRules, "--lang", "is", enCustom).status, 0);
});

test("style: --json, --strict, --fix, --write and stdin (-)", () => {
  const warnFile = tmpFile("warn.txt", "Við kaupum domain fyrir þig.\n");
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
  assert.equal(parsed.files[0].hits[0].rule, "domain");

  const fixFile = tmpFile("fix.txt", "Gistihúsið er í Íslandi. Þessvegna er lokað.\n");
  const fixRun = run("style", "--fix", fixFile);
  assert.equal(fixRun.status, 0);
  assert.equal(fixRun.stdout, "Gistihúsið er á Íslandi. Þess vegna er lokað.\n");
  assert.equal(fs.readFileSync(fixFile, "utf8"), "Gistihúsið er í Íslandi. Þessvegna er lokað.\n");

  const writeRun = run("style", "--write", fixFile);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(fixFile, "utf8"), "Gistihúsið er á Íslandi. Þess vegna er lokað.\n");
  assert.equal(run("style", fixFile).status, 0);

  const stdinCheck = runWithInput("Þessvegna er lokað í dag.\n", "style", "-");
  assert.equal(stdinCheck.status, 1);
  assert.match(stdinCheck.stdout, /-:1:\d+ error \[thessvegna-joined\]/);

  const stdinFix = runWithInput("Þessvegna er lokað í dag.\n", "style", "-", "--fix");
  assert.equal(stdinFix.status, 0);
  assert.equal(stdinFix.stdout, "Þess vegna er lokað í dag.\n");

  assertCleanExit2(runWithInput("hi\n", "style", "-", "--write"), "style --write stdin");
});

test("declension: weak, strong, 4-form, --json, --fix, --write, --strict and stdin (-)", () => {
  const f = tmpFile("c.txt", "Takk fyrir að prófa Kári.\n");
  const r = run("declension", f, "--name", "Kári:veikt-kk-i");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Kára/);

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
  const jsonRun = run("declension", "--json", "--name", "Kári:veikt-kk-i", f);
  assert.equal(jsonRun.status, 1);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.command, "declension");
  assert.equal(parsed.summary.errors, 1);
  assert.equal(parsed.files[0].hits[0].found, "Kári");

  // --strict on ambiguous warning
  const warnFile = tmpFile("ambig.txt", "Við Kári komum.\n");
  assert.equal(run("declension", "--name", "Kári:veikt-kk-i", warnFile).status, 0);
  assert.equal(run("declension", "--strict", "--name", "Kári:veikt-kk-i", warnFile).status, 1);

  // --fix on stdin and --write on file
  const stdinFix = runWithInput("Takk fyrir að prófa Kári.\n", "declension", "--name", "Kári:veikt-kk-i", "--fix", "-");
  assert.equal(stdinFix.status, 0);
  assert.equal(stdinFix.stdout, "Takk fyrir að prófa Kára.\n");

  const writeRun = run("declension", "--name", "Kári:veikt-kk-i", "--write", f);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(f, "utf8"), "Takk fyrir að prófa Kára.\n");

  assertCleanExit2(runWithInput("hi\n", "declension", "--name", "Kári:veikt-kk-i", "--write", "-"), "declension --write stdin");
});

test("check: combines style, declension, language and facts number tracing", () => {
  const facts = tmpFile("facts.txt", "Tveggja manna herbergi kostar 24.900 kr. á nótt. Innritun er kl. 15:00.\n");
  const clean = tmpFile("clean.txt", "Tveggja manna herbergi kostar 24.900 kr. á nótt. Prófaðu Kára hér.\n");
  const cleanRun = run("check", clean, "--name", "Kári:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
  assert.equal(cleanRun.status, 0, cleanRun.stdout);

  const combined = tmpFile(
    "combined.txt",
    "Þessvegna geturðu prófað Kári. Herbergið kostar 29.900 kr. Parking is free right outside the house.\n",
  );
  const humanRun = run("check", combined, "--name", "Kári:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
  assert.equal(humanRun.status, 1);
  assert.match(humanRun.stdout, /\[style:thessvegna-joined\]/);
  assert.match(humanRun.stdout, /\[declension\]/);
  assert.match(humanRun.stdout, /\[language-mix\]/);
  assert.match(humanRun.stdout, /\[numbers\]/);

  const jsonRun = run("check", "--json", combined, "--name", "Kári:veikt-kk-i", "--expect-lang", "is", "--facts", facts);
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
  const fixBoth = tmpFile("both.txt", "Þessvegna er gott að prófa Kári.\n");
  const fixRun = run("check", "--fix", "--name", "Kári:veikt-kk-i", fixBoth);
  assert.equal(fixRun.status, 0);
  assert.equal(fixRun.stdout, "Þess vegna er gott að prófa Kára.\n");

  const writeRun = run("check", "--write", "--name", "Kári:veikt-kk-i", fixBoth);
  assert.equal(writeRun.status, 0, writeRun.stdout);
  assert.equal(fs.readFileSync(fixBoth, "utf8"), "Þess vegna er gott að prófa Kára.\n");

  // stdin with check --fix
  const stdinCheck = runWithInput("Þessvegna er gott að prófa Kári.\n", "check", "--fix", "--name", "Kári:veikt-kk-i", "-");
  assert.equal(stdinCheck.status, 0);
  assert.equal(stdinCheck.stdout, "Þess vegna er gott að prófa Kára.\n");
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
    ["invalid --preset value", ["style", "--preset", "bogus", existing]],
    ["nonexistent style file", ["style", missing]],
    ["declension missing --name", ["declension", existing]],
    ["declension missing --name value", ["declension", "--name"]],
    ["declension malformed --name no colon", ["declension", "--name", "Kári", existing]],
    ["declension unknown pattern", ["declension", "--name", "Kári:bogus", existing]],
    ["declension wrong ending for pattern", ["declension", "--name", "Jón:veikt-kk-i", existing]],
    ["declension 3 forms", ["declension", "--name", "Dæmi:a,b,c", existing]],
    ["declension empty form", ["declension", "--name", "Dæmi:a,,c,d", existing]],
    ["check unknown flag", ["check", "--bogus", existing]],
    ["check invalid --expect-lang", ["check", "--expect-lang", "de", existing]],
    ["check invalid --profile", ["check", "--profile", "bogus", existing]],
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
  fs.writeFileSync(unfixable, "Verð er 24,900 kr. Þessvegna er lokað.\n");
  fs.writeFileSync(badSuite, "{}\n");

  // English-worded URL inside Icelandic sentence must not trigger false language mismatch or foreign-sentence hits.
  const urlRes = run("check", "--expect-lang=is", "--json", urlDoc);
  assert.equal(urlRes.status, 0, urlRes.stdout + urlRes.stderr);
  const urlData = JSON.parse(urlRes.stdout);
  assert.equal(urlData.files[0].language.detected, "is");
  assert.equal(urlData.files[0].language.mismatch, false);
  assert.deepEqual(urlData.files[0].language.foreignSentences, []);

  // --fix prints rewritten text to stdout and still exits 1 when unfixable errors (thousands-comma) remain.
  const fixStyle = run("style", "--fix", unfixable);
  assert.equal(fixStyle.status, 1, fixStyle.stdout + fixStyle.stderr);
  assert.equal(fixStyle.stdout, "Verð er 24,900 kr. Þess vegna er lokað.\n");

  const fixCheck = run("check", "--fix", unfixable);
  assert.equal(fixCheck.status, 1, fixCheck.stdout + fixCheck.stderr);
  assert.equal(fixCheck.stdout, "Verð er 24,900 kr. Þess vegna er lokað.\n");

  // --fix --json returns fixed text plus remaining findings.
  const fixJson = run("style", "--fix", "--json", unfixable);
  assert.equal(fixJson.status, 1);
  const fixJsonData = JSON.parse(fixJson.stdout);
  assert.equal(fixJsonData.files[0].fixed, "Verð er 24,900 kr. Þess vegna er lokað.\n");
  assert.equal(fixJsonData.summary.errors, 1);

  // Multi-file --fix without --write/--json exits 2 cleanly instead of concatenating stdout.
  assertCleanExit2(run("style", "--fix", urlDoc, unfixable), "multi-file style --fix");
  assertCleanExit2(run("check", "--fix", urlDoc, unfixable), "multi-file check --fix");

  // Directory input and non-suite JSON ({}) both exit 2 without stack traces.
  assertCleanExit2(run("style", dir), "directory input");
  assertCleanExit2(run("eval", badSuite, evals("replies-good.json")), "invalid suite JSON");
  assertCleanExit2(run("scoreboard", badSuite, evals("replies-good.json")), "scoreboard invalid suite JSON");
});

test("check: Engine v2 structural grammar, numerals, split compounds, profiles and safe --fix", () => {
  const v2Input = "Mig finnst þetta gott. Herbergið kostar tvo krónur. Við notum bókunar kerfi.\n";
  const jsonRun = runWithInput(v2Input, "check", "--json", "-");
  assert.equal(jsonRun.status, 1);
  const report = JSON.parse(jsonRun.stdout);
  assert.equal(report.profile, "objective");
  assert.equal(report.attributions, undefined, "BÍN attribution must stay absent when --bin is not passed");
  const ruleIds = report.files[0].structural.map((d) => d.ruleId);
  assert.ok(ruleIds.some((r) => r.startsWith("syntax/oblique-subject")), `missing oblique subject in ${JSON.stringify(ruleIds)}`);
  assert.ok(ruleIds.some((r) => r.startsWith("numerals/")), `missing numeral finding in ${JSON.stringify(ruleIds)}`);
  assert.ok(ruleIds.some((r) => r.startsWith("cohesion/split-compound")), `missing split compound in ${JSON.stringify(ruleIds)}`);
  assert.ok(typeof report.files[0].scores?.readabilityLix?.icelandicAdjusted === "number");

  // Safe auto-fix repairs oblique subject, numeral and split compound cleanly.
  const fixRun = runWithInput(v2Input, "check", "--fix", "-");
  assert.equal(fixRun.status, 0, fixRun.stdout + fixRun.stderr);
  assert.equal(fixRun.stdout, "Mér finnst þetta gott. Herbergið kostar tvær krónur. Við notum bókunarkerfi.\n");

  // --profile skyrt-mal turns on plain preset warnings (still OFF under default objective profile).
  const formalText = "Vinsamlegast sendu tölvupóstfang.\n";
  assert.equal(runWithInput(formalText, "check", "--strict", "-").status, 0);
  const skyrtRun = runWithInput(formalText, "check", "--profile", "skyrt-mal", "--strict", "-");
  assert.equal(skyrtRun.status, 1);
  assert.match(skyrtRun.stdout, /warning \[style:/);
});

test("root barrel src/index.mjs and types/*.d.ts match all runtime module exports", async () => {
  const barrel = await import("../src/index.mjs");
  const modules = {
    declension: await import("../src/declension.mjs"),
    "declension-v2": await import("../src/declension-v2.mjs"),
    style: await import("../src/style.mjs"),
    evals: await import("../src/evals.mjs"),
    scoreboard: await import("../src/scoreboard.mjs"),
    language: await import("../src/language.mjs"),
    numbers: await import("../src/numbers.mjs"),
    text: await import("../src/text.mjs"),
    tokenize: await import("../src/tokenize.mjs"),
    syntax: await import("../src/syntax.mjs"),
    numerals: await import("../src/numerals.mjs"),
    cohesion: await import("../src/cohesion.mjs"),
    readability: await import("../src/readability.mjs"),
    profiles: await import("../src/profiles.mjs"),
    pipeline: await import("../src/pipeline.mjs"),
    "bin-api": await import("../src/bridges/bin-api.mjs"),
    glossary: await import("../src/bridges/glossary.mjs"),
    "bench-v2": await import("../src/bench-v2.mjs"),
    "bench-cost": await import("../src/bench-cost.mjs"),
    "bench-runner": await import("../src/bench-runner.mjs"),
    "site-check": await import("../src/site-check.mjs"),
  };

  // Canonical owners for symbols intentionally re-exported by subpaths.
  const canonicalOwner = {
    CASES: "declension",
    PATTERNS: "declension",
    checkDeclension: "declension",
    fixDeclension: "declension",
    formsOf: "declension",
    wrongFormsOf: "declension",
    PROFILES: "profiles",
    PROFILE_NAMES: "profiles",
    resolveProfile: "profiles",
  };

  const expectedExports = new Set();
  for (const [modName, mod] of Object.entries(modules)) {
    for (const sym of Object.keys(mod)) {
      expectedExports.add(sym);
      assert.ok(Object.hasOwn(barrel, sym), `src/index.mjs is missing export "${sym}" from src/${modName}.mjs`);
      const owner = canonicalOwner[sym] ?? modName;
      if (owner === modName) {
        assert.strictEqual(barrel[sym], mod[sym], `src/index.mjs export "${sym}" does not match src/${modName}.mjs`);
      }
    }
  }
  assert.deepEqual([...Object.keys(barrel)].sort(), [...expectedExports].sort());

  // Check every subpath types/*.d.ts declares (or re-exports) every runtime export of its module.
  const declaredValues = (dtsText) => {
    const set = new Set(
      [...dtsText.matchAll(/^export\s+(?:declare\s+)?(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)].map(
        (m) => m[1],
      ),
    );
    for (const m of dtsText.matchAll(/^export\s*\{([^}]+)\}\s*from\s*["'][^"']+["']/gm)) {
      for (const item of m[1].split(",")) {
        const clean = item.trim().replace(/\s+as\s+.+$/, "").trim();
        if (clean) set.add(clean);
      }
    }
    return set;
  };

  const subpathModules = [
    "declension",
    "declension-v2",
    "style",
    "evals",
    "scoreboard",
    "language",
    "numbers",
    "tokenize",
    "syntax",
    "numerals",
    "cohesion",
    "readability",
    "profiles",
    "pipeline",
    "bin-api",
    "glossary",
    "bench-v2",
    "bench-cost",
    "bench-runner",
    "site-check",
  ];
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

test("CLI style --preset casual --fix keeps warning-only presets untouched, check --profile email preserves quotes, and HTML scripts survive --fix", () => {
  // 1. style --preset casual --fix must NOT rewrite warning-only "Vilt þú" -> "Viltu".
  const styleFix = runWithInput("Vilt þú bóka herbergi?\n", "style", "--preset", "casual", "--fix", "-");
  assert.equal(styleFix.status, 0);
  assert.equal(styleFix.stdout, "Vilt þú bóka herbergi?\n");

  // 2. check --profile email --fix must NOT rewrite quoted lines, only unquoted lines.
  const emailFix = runWithInput("> Þessvegna fór ég.\nÞessvegna fór ég.\n", "check", "--profile", "email", "--fix", "-");
  assert.equal(emailFix.status, 0);
  assert.equal(emailFix.stdout, "> Þessvegna fór ég.\nÞess vegna fór ég.\n");

  // 3. check --fix on HTML must NEVER drop <script> tags.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-cli-html-"));
  try {
    const htmlFile = path.join(tmpDir, "page.html");
    const htmlInput = "<p>Hafðu <script>let n=5;</script> góðan dag.</p>\n";
    fs.writeFileSync(htmlFile, htmlInput, "utf8");
    const htmlFix = run("check", "--fix", htmlFile);
    assert.equal(htmlFix.status, 0);
    assert.equal(htmlFix.stdout, htmlInput);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 4. Span-level dedup (not line-level): oblique syntax hit on same line does not hide an unrelated quote-interior style hit.
  const sameLine = runWithInput("Mér langar í kaffi. „Mér vantar hjálp.“\n", "check", "--json", "-");
  assert.equal(sameLine.status, 1);
  const parsed = JSON.parse(sameLine.stdout);
  assert.ok(parsed.files[0].structural.some((d) => d.ruleId === "syntax/oblique-subject/langa"));
  assert.equal(parsed.files[0].style.some((h) => h.rule === "mer-langar"), false, "overlapping span must be deduped");
  assert.ok(parsed.files[0].style.some((h) => h.rule === "mer-vantar"), "unrelated non-overlapping span on same line must survive");
});
