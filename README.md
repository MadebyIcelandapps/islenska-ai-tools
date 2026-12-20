# islenska-ai-tools

Íslensk tól til að yfirfara texta sem mállíkön skrifa til viðskiptavina. / Icelandic tools for checking text an AI writes to customers.

Engin líkanaköll, engin ytri forritasöfn, bara Node 20 eða nýrra. / No model calls, no dependencies, just Node 20 or newer.

[Íslenska](#íslenska) · [English](#english) · [RESEARCH.md](RESEARCH.md): hvað er til fyrir / what already exists

---

## Íslenska

### Hvað er í pakkanum

| Tól | Hvað það gerir |
| --- | --- |
| **Vél 2: Íslensk málfræði og læsileiki** (`src/pipeline.mjs`, `src/syntax.mjs`, `src/numerals.mjs`, `src/cohesion.mjs`, `src/readability.mjs`) | Keyrir 100% án ytri forritasafna (`<= 70 KB` gzipped yfir net sem aðskildar skrár / `<= 64 KB` samanlagt). Finnur aukafallsfrumlög („Mig finnst“ -> „Mér finnst“, „Mér langar“ -> „Mig langar“), tvífallsforsetningar („Smelltu á tenglinum“ -> „tengilinn“), kyn og fall töluorða 1-4, 21-94 og *báðir* („tvo nætur“ -> „tvær nætur“), samsett orð skrifuð í sundur („bókunar kerfi“ -> „bókunarkerfi“), kynjasamræmi fornafna í málsgrein, ógildar dagsetningar/tölur og íslenskt LIX-læsileikamat. |
| **Valkvæð BÍN-uppfletting** (`src/bridges/bin-api.mjs`) | **Slökkt sjálfgefið** (`allowExternalData: false`). Engin BÍN-gögn (CC BY-SA 4.0) fylgja þessu MIT-verkefni. Þegar kveikt er á henni (`--bin` eða `allowExternalData: true`) flettir hún upp óþekktum orðum í lifandi BÍN-vefþjónustu Árnastofnunar með skyldubundinni heimild: *BÍN, Árnastofnun, CC BY-SA 4.0*. |
| **Fallbeyging nafna** (`src/declension.mjs`, `src/declension-v2.mjs`) | Finnur vörumerki eða nafn í röngu falli á eftir orði sem stýrir falli (186 stýriorð og 100 lýsingarorð/ákveðnar myndir á milli): „prófa Kári“ á að vera „prófa Kára“, „frá nýja Kári“ á að vera „frá nýja Kára“, „frá Saga“ (kvk.) á að vera „frá Sögu“, „frá Hraun“ (sterkt hk.) á að vera „frá Hrauni“. Styður bæði 9 klassísk mynstur, nýja u-hljóðvarps- og samsetningarhöfuðgreiningu (219 MIT-orðstofnar, engin gögn úr BÍN) og sérsniðnar 4 fallmyndir. |
| **Stílreglur og málvillur** (`src/style.mjs`, `rules/is/`, `rules/presets/`) | Þriggja laga skipting: **73 hlutlægar málvillureglur** eru kveiktar sjálfgefið (málfræði- og stafsetningarvillur, slettur og enskar þýðingarvillur eins og „Ég vill“, „mér langar“, „desember 3“, „per manneskju“, „innifela“). **75 valkvæðar stílreglur** eru slökktar sjálfgefið og aðeins viðvaranir þegar þær eru valdar sérstaklega (`--preset plain`, `--preset casual`, `--preset no-hype`): stofnanamál og gömul nýyrði (`plain`), styttar spurningar eins og `Vilt þú` -> `Viltu` (`casual`) og auglýsingatal (`no-hype`). Engar einkareglur eða vörumerkjareglur fylgja; hlaðið inn eigin reglum með `--rules minar-reglur.json` eða `loadRules(custom)`. Sjá `RESEARCH.md` og `rules/evidence.json` (58 felldar reglur í `rules/dropped.json`). |
| **Mat á svörum og samanburður** (`src/evals.mjs`, `src/scoreboard.mjs`, `evals/`) | 92 tilbúin matsdæmi á 5 sviðum (gistihús: 23, ferðir: 17, netverslun: 17, heilsugæsla: 17, tækniaðstoð: 18). Prófar vistuð svör (JSON eða JSONL): tungumál (líka án íslenskra stafa), hvort allar tölur komi úr staðreyndunum, afhendingu til starfsfólks þegar svar vantar, bann við fölskum bókunum, stílreglur og fallbeygingu. `islenska scoreboard` ber saman mörg mállíkön hlið við hlið í töflu, Markdown eða JSON. |
| **Tungumál og tölur** (`src/language.mjs`, `src/numbers.mjs`) | Greinir íslensku frá dönsku og ensku í stuttum svörum á daglegum sviðum (líka íslensku án séríslenskra stafa og stuttar enskar línur með íslenskum örnefnum), finnur erlendar setningar í blönduðum texta, og tengir saman 24.900 og 24,900, íslenska punktatíma (`kl. 15.00`, `10.00-14.00`), tímabil og dagsetningar á milli sniða (`3. desember 2026`, `03.12.2026`, `2026-12-03`). |
| **Vafraprófari** (`web/`) | Keyrir stílreglur, fallbeygingu og mat beint í vafra án bakenda og án netkalla. Byggður með `npm run build:web`. |

### Keyrsla í skipanalínu

```sh
node --test test/*.test.mjs                                      # öll próf
node bin/islenska.mjs --help                                     # hjálp (eða --version)
node bin/islenska.mjs check texti.html --profile web-copy --name Kári:veikt-kk-i --expect-lang is --facts stadreyndir.txt
node bin/islenska.mjs check texti.txt --bin                      # valkvæð BÍN-uppfletting hjá Árnastofnun (slökkt sjálfgefið)
node bin/islenska.mjs style texti.html --product --lang auto     # stílreglur (--rules, --json, --fix, --write, --strict, -)
node bin/islenska.mjs declension texti.txt --name Kári:veikt-kk-i --name Hraun:sterkt-hk-0
node bin/islenska.mjs eval evals/is-guest-replies.json svor.jsonl --json
node bin/islenska.mjs scoreboard evals/is-guest-replies.json gott=evals/replies-good.json slaemt=evals/replies-bad.json --format markdown
node scripts/scan.mjs                                            # leita að lyklum og persónuupplýsingum í allri sögunni
```

Allar textaskipanir (`check`, `style`, `declension`) styðja `-` fyrir staðalinntak (`stdin`), `--json` fyrir véllesanlegt úttak, `--fix` til að prenta lagfærðan texta, `--write` til að skrifa lagfæringar beint í skrár og `--strict` þannig að viðvaranir skili líka útgangskóða 1.

Útgangskóði 0 þýðir hreint, 1 þýðir villur (eða viðvaranir með `--strict`), 2 þýðir rangt notað eða ólesanleg skrá.

### Að bæta við reglu

Opnaðu skrá í `rules/is/` (ein skrá á flokk) og bættu við hlut með `id`, `why` (af hverju), `pattern` (JavaScript regex; `{LB}` og `{RB}` eru orðaskil sem virka á íslenska stafi), `suggest` (hvað á að segja í staðinn), `scope` (`all` eða `product`), `basis` (`native`, `grammar` eða `ai`), `origin` og `examples` með `bad` og `good`. Prófin keyra öll dæmin sjálf: slæmt dæmi verður að veiða regluna og gott dæmi má enga reglu veiða. Regla með `basis: "native"` þarf `evidence` (CQP-leit að slæma forminu og því eðlilega); keyrðu `node scripts/native-evidence.mjs` og þá telur hann bæði í Risamálheildinni og prófin krefjast þess að eðlilega formið sé minnst tvöfalt algengara frá 2018. Reglur sem talningin studdi ekki eru í `rules/dropped.json`. Eigin vörumerkjareglur eða sérstakar stílreglur má geyma utan pakkans og hlaða inn með `--rules minar-reglur.json` eða `loadRules(["is", "minar-reglur.json"])`.

Orð sem stýrir falli bætirðu í `rules/governors.json`. Merktu það `ambiguous` ef það hefur aðra merkingu þar sem nefnifall er rétt (eins og „við“ = „we“), þá verður það aðeins viðvörun.

Matsdæmi bætirðu í `evals/is-guest-replies.json`, með einu góðu svari í `evals/replies-good.json` og einu slæmu í `evals/replies-bad.json` sem á að falla á tilgreindu prófi.

### Gögn og leyfi

Kóðinn er undir MIT-leyfi (`LICENSE`). Matsgögnin í `evals/` eru undir CC BY 4.0 (`LICENSE-DATA`). Öll dæmi eru tilbúin: öll fimm fyrirtækin í matssettinu eru skálduð og engin lína kemur frá raunverulegum gesti, fyrirtæki, tölvupósti eða símtali. Engin gögn úr BÍN fylgja; sjá [RESEARCH.md](RESEARCH.md).

---

## English

### What is in it

| Tool | What it does |
| --- | --- |
| **Engine v2: Structural Icelandic grammar & readability** (`src/pipeline.mjs`, `src/syntax.mjs`, `src/numerals.mjs`, `src/cohesion.mjs`, `src/readability.mjs`) | Zero dependencies, fitting inside `<= 70 KB` gzipped separate-file delivery (`<= 64 KB` concatenated) for browsers. Catches oblique-subject mistakes (`Mig finnst` -> `Mér finnst`, `Mér langar` -> `Mig langar`), dual-case prepositions (`Smelltu á tenglinum` -> `tengilinn`), numeral 1-4 / 21-94 / `báðir` gender and case agreement (`tvo nætur` -> `tvær nætur`), split compounds (`bókunar kerfi` -> `bókunarkerfi`), paragraph pronoun-gender drift, impossible dates/clocks, and Icelandic-adjusted LIX readability + register scoring. |
| **Opt-in live BÍN API helper** (`src/bridges/bin-api.mjs`) | **Strictly OFF by default** (`allowExternalData: false`). Zero CC BY-SA 4.0 BÍN tables or GUIDs are bundled in this MIT repository. When explicitly opted in (`--bin` in CLI, checkbox in browser, or `allowExternalData: true` in code), looks up unknown words against Árnastofnun's live BÍN JSON API with mandatory attribution: *BÍN, Árnastofnun, CC BY-SA 4.0*. |
| **Name declension** (`src/declension.mjs`, `src/declension-v2.mjs`) | Finds a brand or name in the wrong case after a governing word (186 governors and 100 curated intervening modifiers): "prófa Kári" should be "prófa Kára", "frá nýja Kári" should be "frá nýja Kára", feminine "frá Saga" should be "frá Sögu", strong neuter "frá Hraun" should be "frá Hrauni". Supports 9 core patterns, u-umlaut/syncope/definite-article inflection with 219 hand-authored MIT compound heads (zero copied BÍN data), or explicit four-case forms. Fixes every unambiguous error automatically. |
| **Natural Icelandic style and AI-output rules** (`src/style.mjs`, `rules/is/`, `rules/presets/`) | Clean 3-layer split: **73 objective Icelandic error rules** are ON by default (grammar, case, spelling, locale formatting, mistranslations, clear English calques, and raw English jargon). **75 optional tone preset rules** are strictly OFF by default and warning-only when explicitly opted in via `--preset plain|casual|no-hype` or `loadPreset(...)`: formal officialese & everyday swaps (`plain`), contracted questions like `Vilt þú` -> `Viltu` (`casual`), and marketing clichés (`no-hype`). Zero personal or brand house rules are bundled; pass custom rules via `--rules path/to/custom.json` or `loadRules(custom)`. Full native review in `RESEARCH.md` and `rules/evidence.json` (58 archived rules in `rules/dropped.json`). |
| **Answer evals and model scoreboard** (`src/evals.mjs`, `src/scoreboard.mjs`, `evals/`) | 92 synthetic cases across 5 domains (guesthouses: 23, tours: 17, shops: 17, clinics: 17, support: 18). Scores saved replies (plain JSON, wrapped `{ replies }`, JSON array, or JSONL): language (including Icelandic typed without Icelandic letters), number tracing against facts, handover to staff when facts do not cover the question, no false booking claims, style rules and declension. `islenska scoreboard` compares multiple models side by side as a plain table, Markdown or JSON. |
| **Language and numbers** (`src/language.mjs`, `src/numbers.mjs`) | Tells Icelandic from Danish and English across everyday domains (including ASCII Icelandic and short English lines with Icelandic place names), flags foreign sentences in mixed text, and matches 24.900 against 24,900, Icelandic dot clocks (`kl. 15.00`, `10.00-14.00`), ranges and cross-format dates (`3. desember 2026`, `03.12.2026`, `2026-12-03`). |
| **Zero-backend browser tester** (`web/`) | Runs style, declension and eval checks directly in the browser with no server calls. Built with `npm run build:web`. |

### Run it from the CLI

```sh
node --test test/*.test.mjs                                      # every test
node bin/islenska.mjs --help                                     # help (or --version)
node bin/islenska.mjs check page.html --profile web-copy --name Kári:veikt-kk-i --expect-lang is --facts facts.txt
node bin/islenska.mjs check text.txt --bin                       # opt-in live BÍN API helper (OFF by default)
node bin/islenska.mjs style page.html --product --lang auto      # style rules (--rules, --json, --fix, --write, --strict, -)
node bin/islenska.mjs declension text.txt --name Kári:veikt-kk-i --name Hraun:sterkt-hk-0
node bin/islenska.mjs eval evals/is-guest-replies.json replies.jsonl --json
node bin/islenska.mjs scoreboard evals/is-guest-replies.json good=evals/replies-good.json bad=evals/replies-bad.json --format markdown
node scripts/scan.mjs                                            # secrets and personal data across git history and working tree
```

All text commands (`check`, `style`, `declension`) support `-` for stdin, `--json` for structured output, `--fix` to print rewritten text to stdout, `--write` to update files in-place, and `--strict` to exit 1 on warnings too. `declension` and `check` accept both pattern names (`--name Hraun:sterkt-hk-0`) and explicit 4-form specs (`--name Dæmi:Dæmi,Dæmi,Dæmi,Dæmis`).

Exit code 0 means clean, 1 means findings or failed eval cases, 2 means bad usage or an unreadable file.

### Use it from code (ESM + TypeScript)

Import everything from the root barrel or use focused subpath imports. Strict TypeScript declarations (`types/*.d.ts`) are included for every entry point.

```js
import {
  analyze,
  analyzeWithBridges,
  createBinApiAdapter,
  createKnownWordChecker,
  defaultResources,
  checkDeclension,
  fixDeclension,
  checkStyle,
  rewriteStyle,
  loadSuite,
  runSuite,
  compareModels,
  formatScoreboardMarkdown,
} from "islenska-ai-tools";

// Unified Engine v2 offline analysis (zero network calls, objective defaults):
const res = analyze("Mig finnst þetta gott. Við bókuðum tvo nætur í bókunar kerfi.");
res.applySafeFixes();
// "Mér finnst þetta gott. Við bókuðum tvær nætur í bókunarkerfi."

// Optional live BÍN API bridge (strictly OFF unless allowExternalData: true).
// analyzeWithBridges applies the offline known-word filter automatically so only unknown words are queried;
// pass knownLookup explicitly if calling bin.run() directly:
// const bin = createBinApiAdapter({
//   allowExternalData: true,
//   knownLookup: createKnownWordChecker(defaultResources()),
// });
// const enriched = await analyzeWithBridges(text, {}, [bin], { allowExternalData: true });
// Attribution required when BÍN is used: "BÍN, Árnastofnun, CC BY-SA 4.0".

// Subpath imports are also available:
// "islenska-ai-tools/pipeline", "/syntax", "/numerals", "/cohesion", "/readability",
// "/declension", "/declension-v2", "/style", "/profiles", "/evals", "/scoreboard",
// "/language", "/numbers", "/tokenize", "/bridges/bin-api", "/bridges/glossary"

checkDeclension("Takk fyrir að prófa Kári.", { names: [{ name: "Kári", pattern: "veikt-kk-i" }] });
// [{ line: 1, column: 21, found: "Kári", expected: ["Kára"], level: "error", ... }]

// Combine bundled Icelandic rules with your own house rules file:
// checkStyle(text, { rules: loadRules(["is", "./my-house-rules.json"]), scope: "product", lang: "auto" });
```

Supported declension patterns (`PATTERNS`):
- Weak: `veikt-kk-i` (`Kári`), `veikt-kvk-a` (`Saga`)
- Strong: `sterkt-kk-ur` (`Ólafur`), `sterkt-kk-0` (`Jón`), `sterkt-kk-ll` (`Páll`), `sterkt-kvk-0` (`Sól`), `sterkt-kvk-u` (`Guðrún`), `sterkt-hk-0` (`Hraun`), `sterkt-hk-i` (`Kerfi`)

### Add a rule

Open a file in `rules/is/` (one per group) and add an entry with `id`, `why`, `pattern` (JavaScript regex; `{LB}` and `{RB}` are word edges that work on Icelandic letters, where `\b` does not), `suggest` (what to say instead), `scope` (`all` or `product`), `basis` (`native`, `grammar` or `ai`), `origin` and `examples` with `bad` and `good`. The tests run every example: a bad one must hit the rule, a good one must hit no rule. A `native` rule needs `evidence` (a CQP search for the flagged form and the natural one); run `node scripts/native-evidence.mjs` to count both in the Icelandic Gigaword Corpus, and the tests require the natural form to be at least twice as common since 2018. Candidates the counts did not back are kept in `rules/dropped.json`. For private brand or house-style rules, keep your own JSON file outside this repo and pass `--rules path/to/custom.json` or `loadRules(["is", "path/to/custom.json"])`. Use `lang: "auto"` in `checkStyle` (or `--lang auto` in the CLI) to keep Icelandic rules off English lines.

Words that govern a case go in `rules/governors.json`. Mark one `ambiguous` when it has another use where the nominative is right (such as "við" = "we"); its hits are then warnings only.

Eval cases go in `evals/is-guest-replies.json`, with one good reply in `evals/replies-good.json` and one bad reply in `evals/replies-bad.json` that must fail on the check it names.

### Data and licences

Code: MIT (`LICENSE`). The eval data in `evals/`: CC BY 4.0 (`LICENSE-DATA`). The data has its own licence because it is used differently from code (copied into other test sets and datasets), and CC BY is the usual licence for that: anyone may reuse it with credit. It is not ShareAlike, which is fine because no BÍN data (CC BY-SA 4.0) is in it. Every example is synthetic: all five businesses are made up and no line comes from a real guest, patient, shopper, company, e-mail or call.

For grammar and spelling, use Miðeind's GreynirCorrect. For the forms of an existing Icelandic word, use BÍN from the Árni Magnússon Institute. See [RESEARCH.md](RESEARCH.md) for what exists and what this adds.

---

© 2026 Helgi Þór Jóhannsson (HTJ Studio).
