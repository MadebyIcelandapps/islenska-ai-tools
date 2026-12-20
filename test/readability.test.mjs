import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../src/tokenize.mjs";
import { scoreReadability } from "../src/readability.mjs";

test("src/readability.mjs has zero node:* imports", () => {
  const src = fs.readFileSync(new URL("../src/readability.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);
});

test("Icelandic LIX reports both raw and icelandicAdjusted and applies short-text guard (< 30 words)", () => {
  const shortDoc = tokenize("Herbergið kostar 24.900 kr. á nótt.");
  const shortReport = scoreReadability(shortDoc, []);
  assert.equal(shortReport.readabilityLix.reliable, false);
  assert.ok(shortReport.overallScore >= 90, `short clean text should not be penalized by LIX, got ${shortReport.overallScore}`);

  const plainLong = tokenize(
    "Gistihúsið opnar kl. 15.00 alla daga og þú færð lykil í móttökunni. " +
      "Morgunmatur er borinn fram á morgnana og þú getur lagt bílnum ókeypis við húsið. " +
      "Ef þú þarft að breyta komutíma getur þú sent okkur stutt skilaboð hvenær sem er. " +
      "Við svörum þér fljótt og sjáum til þess að allt sé klárt þegar þú mætir.",
  );
  const plainReport = scoreReadability(plainLong, []);
  assert.equal(plainReport.readabilityLix.reliable, true);
  assert.ok(plainReport.readabilityLix.icelandicAdjusted <= plainReport.readabilityLix.raw);
  assert.ok(plainReport.subscores.plainness >= 70);
  assert.ok(plainReport.subscores.officialeseIndex < 25);
  assert.ok(["plain-public", "everyday"].includes(plainReport.register));
});

test("officialese prose raises officialeseIndex and classifies as formal-officialese", () => {
  const formal = tokenize(
    "Umsækjandi skal skila inn fullnægjandi greinargerð og framkvæma greiðslu áður en afgreiðsla fer fram. " +
      "Viðskiptavini ber að tilkynna breytingar skriflega og óskað er eftir staðfestingu á móttöku ofangreindra skilmála. " +
      "Í ljósi þess að samningurinn tekur gildi eftirleiðis verður tilkynnt um niðurstöðu að vinnslu lokinni. " +
      "Með tilliti til ákvæða reglugerðarinnar skal téð umsókn lögð fram tímanlega hjá hlutaðeigandi stofnun.",
  );
  const report = scoreReadability(formal, [], { profile: "skyrt-mal" });
  assert.ok(report.subscores.officialeseIndex >= 35, `expected high officialeseIndex, got ${report.subscores.officialeseIndex}`);
  assert.equal(report.register, "formal-officialese");
  assert.ok(report.explanations.length > 0);
});

test("AI-slop markers and uniform sentence burstiness raise aiSlopIndex", () => {
  const aiText = tokenize(
    "Frábær spurning! Ég er hér til að hjálpa þér á þessari spennandi vegferð í dag. " +
      "Okkar byltingarkennda heildarlausn býður upp á óaðfinnanlega þjónustu fyrir öll fyrirtæki á landinu. " +
      "Uppgötvaðu hvernig við valdeflum teymið þitt með nýstárlegri lausn á daglegum grundvelli hér. " +
      "Til að draga þetta saman getum við sagt að allt virki vel fyrir þig.",
  );
  const fakeDiags = [
    { ruleId: "great-question", category: "style-calque", severity: "error" },
    { ruleId: "here-to-help", category: "style-calque", severity: "error" },
    { ruleId: "basis", category: "style-calque", severity: "error" },
    { ruleId: "vegferd", category: "style-ad-speak", severity: "warning" },
    { ruleId: "heildarlausn", category: "style-ad-speak", severity: "warning" },
  ];
  const report = scoreReadability(aiText, fakeDiags);
  assert.ok(report.subscores.aiSlopIndex >= 35, `expected aiSlopIndex >= 35, got ${report.subscores.aiSlopIndex}`);
  assert.equal(report.register, "ai-translated");
  assert.ok(report.metrics.sentenceBurstinessCv !== null);
});

test("skyrt-mal profile emits clear explanations for long sentences and stacked compounds", () => {
  const dense = tokenize(
    "Þegar umsækjandi óskar eftir breytingu þarf viðkomandi að senda inn skriflega beiðni í gegnum bókunarbreytingavirkniúrræði fyrirtækisins áður en lokafrestur rennur út og staðfesta allar upplýsingar með undirskrift sinni á réttu eyðublaði.",
  );
  const report = scoreReadability(dense, [], { profile: "skyrt-mal" });
  assert.ok(report.metrics.longSentenceCount >= 1);
  assert.ok(report.subscores.sentenceClarity < 85);
  assert.ok(report.explanations.some((e) => e.metric === "sentenceClarity"));
});
