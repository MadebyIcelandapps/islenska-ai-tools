import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../src/tokenize.mjs";
import { buildHeadIndex } from "../src/declension-v2.mjs";
import { inflectNumeral, buildCountableIndex, checkNumerals } from "../src/numerals.mjs";

const headsData = JSON.parse(fs.readFileSync(new URL("../rules/compound-heads.json", import.meta.url), "utf8"));
const countableData = JSON.parse(fs.readFileSync(new URL("../rules/countable-nouns.json", import.meta.url), "utf8"));
const govData = JSON.parse(fs.readFileSync(new URL("../rules/governors.json", import.meta.url), "utf8"));
const headIndex = buildHeadIndex(headsData);
const countableIndex = buildCountableIndex(countableData, headIndex);

test("src/numerals.mjs has zero node:* imports and inflectNumeral covers the exact 3x4 matrix for 1-4 and báðir", () => {
  const src = fs.readFileSync(new URL("../src/numerals.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|import\s*\(\s*["']node:/);

  assert.deepEqual(inflectNumeral(1, "kk", "nf"), ["einn"]);
  assert.deepEqual(inflectNumeral(1, "kvk", "þf"), ["eina"]);
  assert.deepEqual(inflectNumeral(1, "hk", "þgf"), ["einu"]);
  assert.deepEqual(inflectNumeral(2, "kk", "þf"), ["tvo"]);
  assert.deepEqual(inflectNumeral(2, "kvk", "nf"), ["tvær"]);
  assert.deepEqual(inflectNumeral(2, "hk", "þf"), ["tvö"]);
  assert.deepEqual(inflectNumeral(2, "kk", "þgf"), ["tveimur", "tveim"]);
  assert.deepEqual(inflectNumeral(3, "kvk", "þf"), ["þrjár"]);
  assert.deepEqual(inflectNumeral(3, "hk", "þgf"), ["þremur", "þrem"]);
  assert.deepEqual(inflectNumeral(4, "kk", "nf"), ["fjórir"]);
  assert.deepEqual(inflectNumeral(4, "kk", "þf"), ["fjóra"]);
  assert.deepEqual(inflectNumeral(4, "kvk", "nf"), ["fjórar"]);
  assert.deepEqual(inflectNumeral(4, "hk", "nf"), ["fjögur"]);
  assert.deepEqual(inflectNumeral("both", "hk", "nf"), ["bæði"]);
  assert.deepEqual(inflectNumeral("both", "kk", "þgf"), ["báðum"]);
});

test("catches Korp Q09-Q13 numeral errors, governed case errors, compounds and 21-34 agreement", () => {
  const badCases = [
    ["Það kostar tvo krónur.", "tvær"],
    ["Ferðin tekur fjögur dagar.", "fjórir"],
    ["Við eigum þrír herbergi.", "þrjú"],
    ["Ferðin stendur í þrjú vikur.", "þrjár"],
    ["Báðir börnin fengu morgunmat.", "Bæði"],
    ["Þetta gerðist fyrir tvo dögum.", "tveimur"],
    ["Við fengum svar tvo dögum síðar.", "tveimur"],
    ["Gangan tekur um tveir tímar.", "tvo"],
    ["Við keyptum tvo bókunarkerfi.", "tvö"],
    ["Ferðin varir í tuttugu og einn nætur.", "eina nótt"],
    ["Tuttugu og einn krónur voru í kassanum.", "ein króna"],
    ["Þrjátíu og tveir nætur á hótelinu.", "tvær"],
  ];
  for (const [text, expected] of badCases) {
    const hits = checkNumerals(tokenize(text), {
      countableIndex,
      headIndex,
      governors: govData.governors,
      modifiers: govData.modifiers,
    });
    assert.ok(hits.length >= 1, `expected numeral hit on "${text}", got []`);
    assert.equal(hits[0].severity, "error", `expected error on "${text}", got ${JSON.stringify(hits[0])}`);
    assert.ok(
      hits[0].replacement === expected || hits[0].suggest?.includes(expected),
      `expected "${expected}" for "${text}", got ${JSON.stringify(hits[0])}`,
    );
  }
});

test("protects valid numerals, tveim/þrem, teens, correlative bæði...og, idiomatic einn, ranges and digits", () => {
  const safeCases = [
    "Einn dagur, ein króna og eitt herbergi.",
    "Tveir dagar, tvær krónur og tvö herbergi.",
    "Þrír dagar, þrjár vikur og þrjú herbergi.",
    "Fjórir dagar, fjórar nætur og fjögur börn.",
    "Ferðin stendur í þrjár vikur og kostar 19.900 kr.",
    "Gangan tekur um tvo tíma.",
    "Þetta gerðist fyrir tveimur dögum og svarið barst tveim dögum síðar.",
    "Með þrem gestum og með báðum gestunum.",
    "Tuttugu og ein króna og þrjátíu og eitt herbergi.",
    "Í tuttugu og eina nótt og með þrjátíu og tveimur gestum.",
    "Ellefu dagar, tólf krónur, þrettán nætur og fjórtán herbergi.",
    "Bæði dagar og nætur voru bjartar.",
    "Bæði gestir og starfsfólk voru ánægð.",
    "Bæði börnin komu í morgun.",
    "Þau eru ein heima.",
    "Einn af gestunum spurði um verð.",
    "Einn daginn munum við fara.",
    "Biðtími er á milli tveggja og þriggja daga.",
    "Hún keypti tvennar buxur.",
    "Skilafrestur er 3 vikur og brottför er 21. desember.",
    "Tvær góðar vikur í sumar.",
    "Ég bíð eftir tveimur gestum.",
    "Eftir tvo daga kemur svar.",
    "Með tvo hunda í garðinum.",
    "Báðir mennirnir komu.",
    "tveir 123 dagur",
    "Það eru sjö dagar í einni viku.",
    "Það eru fjórtán dagar í tveimur vikum.",
    "Það eru tólf mánuðir í einu ári.",
  ];
  for (const text of safeCases) {
    const hits = checkNumerals(tokenize(text), {
      countableIndex,
      headIndex,
      governors: govData.governors,
      modifiers: govData.modifiers,
    });
    assert.deepEqual(hits, [], `false positive numeral hit on "${text}": ${JSON.stringify(hits)}`);
  }

  // Wrong nominative after "í" + time noun IS still caught and fixed to accusative.
  const nomTime = checkNumerals(tokenize("Við dvöldum í tveir dagar."), {
    countableIndex,
    headIndex,
    governors: govData.governors,
    modifiers: govData.modifiers,
  });
  assert.equal(nomTime.length, 1);
  assert.equal(nomTime[0].replacement, "tvo daga");

  // Wrong accusative after "bíð eftir" IS caught and repaired to dative.
  const waitAcc = checkNumerals(tokenize("Ég bíð eftir tvo gesti."), {
    countableIndex,
    headIndex,
    governors: govData.governors,
    modifiers: govData.modifiers,
  });
  assert.equal(waitAcc.length, 1);
  assert.equal(waitAcc[0].replacement, "tveimur gestum");

  // Wrong gender with mennirnir IS caught cleanly.
  const badirMenn = checkNumerals(tokenize("Bæði mennirnir komu."), {
    countableIndex,
    headIndex,
    governors: govData.governors,
    modifiers: govData.modifiers,
  });
  assert.equal(badirMenn.length, 1);
  assert.equal(badirMenn[0].replacement, "Báðir");
});
