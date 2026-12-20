import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const scan = new URL("../scripts/scan.mjs", import.meta.url).pathname;

// Fake values, built at run time so this file itself never holds one. None can belong to anyone:
// the kennitala fails its check digit, the phone number is all zeros, the domain is the reserved .invalid.
const fake = {
  key: "sk-" + "ant-" + "x".repeat(24),
  mail: "jon" + "@" + "fyrirtaeki.invalid",
  mail2: "sara" + "@" + "annad.invalid",
  phone: "+" + "354 " + "000 0000",
  kt: "120" + "190-" + "2389",
  url: "https://" + "booking.fyrirtaeki.invalid/admin",
  stripe: "sk" + "_live_" + "a".repeat(24),
  resend: "re" + "_" + "b".repeat(24),
  sendgrid: "SG" + "." + "c".repeat(22) + "." + "d".repeat(22),
  hf: "hf" + "_" + "e".repeat(28),
  npm: "npm" + "_" + "f".repeat(32),
  openrouter: "sk-or-" + "v1-" + "ab12".repeat(12),
  homeLinux: "/ho" + "me/" + "alice/project",
  homeMac: "/Us" + "ers/" + "bob/work",
  homeWin: "C:\\" + "Use" + "rs\\" + "carol\\code",
};

function repoWith(files, message = "test") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islenska-scan-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  g("init", "-q");
  g("config", "user.email", "t@example.com");
  g("config", "user.name", "t");
  // The planted fake keys must reach the commit: a machine-wide git hook (core.hooksPath) is not used here.
  g("config", "core.hooksPath", "/dev/null");
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  g("add", "-A");
  g("commit", "-q", "-m", message);
  return { dir, g };
}

test("a clean repo gives 0 hits and exit 0", () => {
  const { dir } = repoWith({ "a.txt": "Verð: 24.900 kr. Sjá https://example.com/x og jon@example.com\n" });
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /: 0 hits/);
});

test("every planted value is found, also when deleted from the latest commit", () => {
  const planted = [fake.key, fake.mail, fake.phone, fake.kt, fake.url].join("\n") + "\n";
  const { dir, g } = repoWith({ "a.txt": planted });
  fs.writeFileSync(path.join(dir, "a.txt"), "hreint\n");
  g("commit", "-q", "-am", "remove");
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  for (const label of [
    "openai or anthropic key",
    "e-mail address",
    "phone number with country code",
    "kennitala",
    "web address not on the public-source list",
  ]) {
    assert.match(r.stdout, new RegExp(`\\[${label}\\]`), `missed ${label}:\n${r.stdout}`);
  }
});

test("new secret patterns and local home paths are all caught", () => {
  const lines = [
    fake.stripe,
    fake.resend,
    fake.sendgrid,
    fake.hf,
    fake.npm,
    fake.openrouter,
    fake.homeLinux,
    fake.homeMac,
    fake.homeWin,
  ].join("\n") + "\n";
  const { dir } = repoWith({ "leaks.txt": lines });
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  for (const label of [
    "stripe live key",
    "resend key",
    "sendgrid key",
    "huggingface token",
    "npm token",
    "openrouter key",
    "local home path",
  ]) {
    assert.match(r.stdout, new RegExp(`\\[${label}\\]`), `missed ${label}:\n${r.stdout}`);
  }
  const homeHits = r.stdout.split("\n").filter((l) => l.includes("[local home path]"));
  assert.equal(homeHits.length, 3, `expected 3 local home path hits:\n${r.stdout}`);
});

test("staged tracked edits are caught even when reverted in the working tree", () => {
  const { dir, g } = repoWith({ "a.txt": "hreint\n" });
  fs.writeFileSync(path.join(dir, "a.txt"), fake.mail + "\n");
  g("add", "a.txt");
  // Revert working tree so the leak lives strictly in the git index (staged blob).
  fs.writeFileSync(path.join(dir, "a.txt"), "hreint\n");
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /staged:a\.txt:1 \[e-mail address\]/);
});

test("unstaged working-tree edits on tracked files are caught", () => {
  const { dir } = repoWith({ "a.txt": "hreint\n" });
  fs.writeFileSync(path.join(dir, "a.txt"), fake.stripe + "\n");
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /unstaged:a\.txt:1 \[stripe live key\]/);
});

test("multiple hits of the same pattern on one line are all reported", () => {
  const line = `${fake.mail} and ${fake.mail2} plus ${fake.homeLinux} and ${fake.homeMac}\n`;
  const { dir } = repoWith({ "a.txt": line });
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  const mailHits = r.stdout.split("\n").filter((l) => l.includes(":a.txt:1 [e-mail address]"));
  const pathHits = r.stdout.split("\n").filter((l) => l.includes(":a.txt:1 [local home path]"));
  assert.equal(mailHits.length, 2, `expected 2 email hits on line 1:\n${r.stdout}`);
  assert.equal(pathHits.length, 2, `expected 2 home path hits on line 1:\n${r.stdout}`);
});

test("binary blobs and binary working-tree files are skipped cleanly", () => {
  const binData = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x01]),
    Buffer.from(`${fake.mail} ${fake.stripe} ${fake.homeLinux}`),
  ]);
  const { dir } = repoWith({ "img.bin": binData });
  fs.writeFileSync(path.join(dir, "untracked.bin"), binData);
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /: 0 hits/);
});

test("commit messages are scanned, and listed terms from a private file", () => {
  const { dir } = repoWith({ "a.txt": "Gestur frá Fyrirtækinu Dæmi.\n" }, "fix for " + fake.mail);
  const terms = path.join(dir, "..", path.basename(dir) + "-terms.txt");
  fs.writeFileSync(terms, "# private\nFyrirtækinu Dæmi\n");
  const r = spawnSync(process.execPath, [scan, "--extra", terms], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /commit \w+ message:1 \[e-mail address\]/);
  assert.match(r.stdout, /\[listed term "Fy\*+"\] \(term hidden\)/);
  assert.doesNotMatch(r.stdout, /Fyrirtækinu/, "a listed term is never printed");
});

test("missing or nonexistent --extra exits 2", () => {
  const { dir } = repoWith({ "a.txt": "hreint\n" });
  const missingArg = spawnSync(process.execPath, [scan, "--extra"], { cwd: dir, encoding: "utf8" });
  assert.equal(missingArg.status, 2);
  assert.ok(missingArg.stderr.trim().length > 0);

  const emptyEq = spawnSync(process.execPath, [scan, "--extra="], { cwd: dir, encoding: "utf8" });
  assert.equal(emptyEq.status, 2);
  assert.ok(emptyEq.stderr.trim().length > 0);

  const nonexistent = spawnSync(process.execPath, [scan, "--extra", path.join(dir, "missing-terms.txt")], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(nonexistent.status, 2);
  assert.ok(nonexistent.stderr.trim().length > 0);
});

test("corpus count lines in rules/evidence.json and rules/dropped.json are exempted, non-count phones still caught", () => {
  const count = "56" + "72253";
  const evidenceBody = `{\n "all": ${count},\n "recent": ${count},\n "note": "evidence hringdu í 567 ${"2253"}"\n}\n`;
  const droppedBody = `{\n "all": ${count},\n "recent": ${count},\n "note": "dropped hringdu í 567 ${"2253"}"\n}\n`;
  const { dir, g } = repoWith({
    "a.txt": `"all": ${count},\n`,
    "rules/evidence.json": evidenceBody,
    "rules/dropped.json": droppedBody,
  });
  // Also test an unstaged clean count update in rules/dropped.json does not trigger a phone hit.
  fs.writeFileSync(path.join(dir, "rules", "dropped.json"), `{\n "all": ${count},\n "recent": ${count}\n}\n`);
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  const phone = r.stdout.split("\n").filter((l) => l.includes("[icelandic phone number]"));
  assert.equal(phone.length, 3, r.stdout);
  assert.ok(phone.some((l) => /rules\/evidence\.json:4 /.test(l)), "the note line in evidence.json is still caught");
  assert.ok(phone.some((l) => /rules\/dropped\.json:4 /.test(l)), "the note line in dropped.json is still caught");
  assert.ok(phone.some((l) => /:a\.txt:1 /.test(l)), "the same count line in another file is still caught");
  assert.ok(!phone.some((l) => /unstaged:rules\/dropped\.json/.test(l)), "unstaged count lines in dropped.json are exempted");
  // Clean commit of count-only dropped.json also works with staged blob.
  g("add", "rules/dropped.json");
  const r2 = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  const stagedPhone = r2.stdout.split("\n").filter((l) => l.includes("staged:rules/dropped.json"));
  assert.equal(stagedPhone.length, 0, r2.stdout);
});

test("scan edge cases: untracked text, spaces in paths, deleted tracked files, SendGrid trailing hyphen, bare '=' extra, exempt-path anchoring", () => {
  const sendgridHyphen = "SG" + "." + "c".repeat(22) + "." + "d".repeat(21) + "-";
  const count = "56" + "72253";
  const sameCountBody = `{\n  "all": ${count}\n}\n`;
  const { dir, g } = repoWith({
    "rules/evidence.json": sameCountBody,
    "copy of counts.json": sameCountBody,
    "to delete.txt": "hreint\n",
  });
  // Delete tracked file on disk + stage deletion of another file: scan must not crash.
  fs.unlinkSync(path.join(dir, "to delete.txt"));
  // Untracked text file with spaces in name containing trailing-hyphen SendGrid key.
  fs.writeFileSync(path.join(dir, "untracked note.txt"), `key ${sendgridHyphen} end\n`);
  // Extra terms file containing bare "=" must not match every character; directory --extra exits 2.
  const terms = path.join(dir, "..", path.basename(dir) + "-edge-terms.txt");
  fs.writeFileSync(terms, "# comment\n=\n=   \n");

  const r = spawnSync(process.execPath, [scan, "--extra", terms], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /untracked:untracked note\.txt:1 \[sendgrid key\]/);
  assert.match(r.stdout, /:copy of counts\.json:2 \[icelandic phone number\]/, "identical blob at non-exempt path is still scanned");
  assert.doesNotMatch(r.stdout, /\[listed term/, "bare '=' line in --extra must be ignored");

  const dirExtra = spawnSync(process.execPath, [scan, "--extra", dir], { cwd: dir, encoding: "utf8" });
  assert.equal(dirExtra.status, 2);
  g("rm", "-q", "to delete.txt");
  const rDeleted = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(rDeleted.status, 1);
  assert.match(rDeleted.stdout, /untracked:untracked note\.txt:1 \[sendgrid key\]/);
});

test("pure 64-char SHA-256 lines in evals/v2/dataset.lock.json skip numeric false positives while non-hash lines still scan", () => {
  const hashWithDigits = "a".repeat(20) + ("760" + "1963") + "b".repeat(10) + ("3112" + "935201") + "c".repeat(17);
  assert.equal(hashWithDigits.length, 64);
  const lockBody = `{\n  "systemTemplateHash": "${hashWithDigits}",\n  "entries": [\n    [\n      "id",\n      "${hashWithDigits}"\n    ]\n  ],\n  "note": "phone 567 ${"2253"}"\n}\n`;
  const { dir } = repoWith({
    "evals/v2/dataset.lock.json": lockBody,
    "other.json": `"${hashWithDigits}"\n`,
  });
  const r = spawnSync(process.execPath, [scan], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout);
  const lockHits = r.stdout.split("\n").filter((l) => l.includes("evals/v2/dataset.lock.json"));
  assert.equal(lockHits.length, 1, `expected only the note line in dataset.lock.json to hit:\n${r.stdout}`);
  assert.match(lockHits[0], /:9 \[icelandic phone number\]/);
  assert.match(r.stdout, /:other\.json:1 \[/, "non-lock file with the same hex string is still scanned");
});
