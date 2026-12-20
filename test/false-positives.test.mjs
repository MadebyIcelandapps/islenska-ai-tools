import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { analyze } from "../src/pipeline.mjs";

const bank = JSON.parse(fs.readFileSync(new URL("./fixtures/benign-icelandic.json", import.meta.url), "utf8"));

const DEMO_NAMES = [
  { name: "Kári", pattern: "veikt-kk-i" },
  { name: "Saga", pattern: "veikt-kvk-a" },
  { name: "Hraun", pattern: "sterkt-hk-0" },
  { name: "Ólafur", pattern: "sterkt-kk-ur" },
  { name: "North Bay", invariant: true },
];

test("benign Icelandic regression bank has at least 150 synthetic sentences, produces 0 diagnostics (errors or warnings) and stays unchanged under applySafeFixes", () => {
  assert.ok(bank.sentences.length >= 150, `expected >= 150 benign sentences, got ${bank.sentences.length}`);
  const failures = [];
  for (const item of bank.sentences) {
    const res = analyze(item.text, {
      profile: "objective",
      format: item.format ?? "plain",
      names: DEMO_NAMES,
    });
    const fixed = res.applySafeFixes();
    if (res.diagnostics.length > 0 || fixed !== item.text) {
      failures.push({ id: item.id, text: item.text, fixed, diagnostics: res.diagnostics });
    }
  }
  assert.deepEqual(failures, [], `False positives or mutations found in benign bank:\n${JSON.stringify(failures, null, 2)}`);
});

test("every named Track 2 and review linguistic trap produces 0 diagnostics and stays unchanged across objective, customer-reply and web-copy", () => {
  const namedTraps = [
    "Vilt þú bóka herbergi?",
    "Góð spurning! Ferðin tekur tvo tíma.",
    "Gott val! Ég skrái það.",
    "Við notum band til að draga saman pokann.",
    "Límdu inn myndina í albúmið.",
    "Talaðu við okkur á íslensku.",
    "Við sökum hann um þjófnað.",
    "Límið er þornað.",
    "Límdu myndina á blaðið.",
    "Domaine de la Romanée-Conti er franskt vín.",
    "Heimilisfangið er rangt.",
    "Kannaðu hvort hurðin sé læst.",
    "Ég hleyp í garðinum.",
    "Gesturinn er kominn í húsið.",
    "Þú minnir mig á fundinn.",
    "Kakan þykir góð.",
    "Bæði dagar og nætur voru bjartar.",
    "Bókunin féll niður. Það var leitt.",
    "Bókunin er í kerfinu. Það virkar aftur.",
    "Inn- og útritun fer fram í móttöku.",
    "Þetta er vegna bókunar kerfisins.",
    "Bókunin verður staðfest á morgun.",
    "Ég tala í símanum.",
    "Ég bíð eftir tveimur gestum.",
    "Eftir tvo daga kemur svar.",
    "Með tvo hunda í garðinum.",
    "Ég setti bókina á borðið í herberginu.",
    "Hann er í húsinu á kvöldin.",
    "Báðir mennirnir komu.",
    "Hann er í bílnum.",
    "Við leitum að svarinu.",
  ];
  for (const profile of ["objective", "customer-reply", "web-copy"]) {
    for (const text of namedTraps) {
      const res = analyze(text, { profile, names: DEMO_NAMES });
      assert.deepEqual(res.diagnostics, [], `profile ${profile} raised false diagnostic on "${text}": ${JSON.stringify(res.diagnostics)}`);
      assert.equal(res.applySafeFixes(), text, `profile ${profile} mutated "${text}"`);
    }
  }
});
