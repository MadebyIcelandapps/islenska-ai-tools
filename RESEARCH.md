# Research: what already exists for Icelandic, and what this repo adds

Read on 2026-10-24 (pages fetched that day; links below). The rule for this repo:
we add what is missing, we never copy, and we respect every licence.

## What exists

| Who | What | Licence | Source |
| --- | --- | --- | --- |
| Miðeind | **GreynirEngine** (Python package `reynir`): parser for Icelandic, sentence trees, lemmas, case and inflection | MIT | https://github.com/mideind/GreynirEngine (the old GreynirPackage address now leads here) |
| Miðeind | **Tokenizer**: splits Icelandic text into sentences and tokens (dates, amounts, abbreviations) | MIT | https://github.com/mideind/Tokenizer |
| Miðeind | **GreynirCorrect** (`reynir-correct`): spelling and grammar correction for Icelandic | MIT (code). It "indirectly embeds" BÍN and uses Ritmyndir, a set of non-standard word forms | https://github.com/mideind/GreynirCorrect |
| Miðeind | **BinPackage** (`islenska`): BÍN as a Python package, look up and inflect any word | MIT (code); the BÍN data inside it stays CC BY-SA 4.0 | https://github.com/mideind/BinPackage |
| Miðeind | Icelandic eval sets on Hugging Face: icelandic-winogrande, icelandic-arc-challenge, icelandic_qa_scandeval, icelandic_wiki_qa, icelandic-inflection-easy and -all-flat, gec-test-set, translation sets; and the **Icelandic LLM Leaderboard** | per dataset (see each card) | https://huggingface.co/mideind , https://huggingface.co/spaces/mideind/icelandic-llm-leaderboard |
| Miðeind | IceBERT models, an Icelandic speech recogniser and more. Their org page says most of their software is GPLv3 or MIT | GPLv3 or MIT | https://huggingface.co/mideind |
| Árni Magnússon Institute | **BÍN / DIM** (Beygingarlýsing íslensks nútímamáls, Database of Icelandic Morphology): over 7.4 million entries, about 356,000 lemmas, chief editor Kristín Bjarnadóttir | **CC BY-SA 4.0**, with credit to the Institute and no claim of endorsement (as quoted by BinPackage) | https://bin.arnastofnun.is/ , terms: https://bin.arnastofnun.is/DMII/LTdata/conditions/ (English), https://bin.arnastofnun.is/gogn/mimisbrunnur/ (Icelandic) |
| Almannarómur | Centre for language technology and AI since 2014. Ran Máltækniáætlun 1 (2019 to 2022), which produced open building blocks for speech recognition, speech synthesis, machine translation, proofing and language resources. Máltækniáætlun 2 goes on with data collection and **testing how well language models handle Icelandic**. Gives Skerfur grants for putting Icelandic language technology to use | various | https://almannaromur.is/ |
| CLARIN-IS | Repository of Icelandic language resources (tagged and lemmatised corpora, machine translation, parsing and more), each item with its own licence | per item | https://repository.clarin.is/repository/xmlui/ |

Notes on the reading:
- The BÍN terms page is a JavaScript app and gave no text to our fetcher (plain request and headless Chrome both). The CC BY-SA 4.0 licence and the credit wording are quoted from the BinPackage README, which links to that page. Read the page itself in a browser before publishing.
- The leaderboard page could not be rendered at the time (server busy), so the benchmark list above comes from the Miðeind dataset list.

## What is missing, and what we add

The existing tools are strong at **grammar** (parsing, inflection, spelling) and at **benchmarks of general knowledge and reasoning** in Icelandic. What a business needs when an AI writes to its own customers in Icelandic is narrower and is not covered:

1. **Product and brand names in the right case.** BÍN knows common words and many personal names, but not a new brand like "Vaki". GreynirCorrect does not know that "prófa Vaki" should be "prófa Vaka". We add a small checker: you give a name and its four forms (or a weak-noun pattern) and it flags the nominative after a word that governs another case (prepositions such as frá, til, um, and verbs such as prófa). No BÍN data is shipped. Anyone who wants the forms of an existing word can look them up in BÍN themselves.
2. **House-style and banned-phrase rules for natural Icelandic product copy.** A configurable list (JSON) with reasons, scopes (all text or product copy only), an allow marker, and safe rewrites. Grammar checkers do not do this, because these rules are about tone and brand, not about errors.
3. **Answer evals for a customer-facing assistant in Icelandic**: the reply is in Icelandic when the guest wrote Icelandic (also when typed without Icelandic letters), every number in the reply can be traced to the facts given, the reply hands over to a person when the facts do not cover the question, no VAT talk in prices, no banned words, names declined right. The existing sets measure what a model knows; ours measure whether a reply is fit to send to a customer. They run on saved replies, so no model call is needed.

## What we do NOT do

- We do not ship BÍN data, Ritmyndir, or any part of Miðeind's code or data. We link to them.
- No eval example comes from a real customer, guest, email, company file or phone call. Every example is written from scratch for this repo.
- We do not claim to be a grammar checker. For grammar, use GreynirCorrect.

## Native evidence for the style rules (2026-10-25)

The style list (`rules/is/`) aims at modern everyday Icelandic: how people aged 20 to 40 write today on good business sites, in the news, on forums and in texts. Not formal or purist dictionary Icelandic, and not English said in Icelandic words.

**Where the candidates came from.** Corrections the product owner has made to Icelandic copy over two months (origin `owner`), our own Icelandic output: site, guest-desk replies and prompts, demo answers and a plant app (origin `ours`), and patterns machine-written Icelandic is known for (origin `ai`). No customer text is quoted in the repo; every example sentence is written for it.

**How each rule was checked.** Each `native` rule carries two corpus searches: the flagged form and the natural one. `scripts/native-evidence.mjs` counts both in the Icelandic Gigaword Corpus (Risamálheildin, Árni Magnússon Institute, https://igc.arnastofnun.is/) through its public Korp search at malheildir.arnastofnun.is, once for texts from 2018 and later and once for all years. The tests keep a `native` rule only while the natural form is at least twice as common since 2018 and has at least 10 hits. Rules with `basis: "house"` are the owner's brand decisions; `grammar` rules are standard spelling and grammar (for example "Ég vil", not "Ég vill").

**Which texts were counted, and the licence.** Only the corpus parts published under CC BY 4.0: news part 1 (Vísir, RÚV, Fréttablaðið, Mannlíf, up to 2023) and the social part (Bland, Hugi, Málefnin forums and Twitter, up to 2021); about 1.1 billion words. News part 2 (mbl.is, DV, Heimildin and others) is under the corpus's own licence, which does not allow republishing, so it was left out. The repo stores only counts (`rules/evidence.json`), never corpus text.

**What the counts overturned.** 48 of 214 candidates were dropped because recent Icelandic uses the flagged form as much as, or more than, the suggested one. For example "Hægt er að" (11,065 since 2018) beats "Það er hægt að" (3,756), "gjörðu svo vel" (353) beats "gerðu svo vel" (24), "ekki hika við" (455) and "að eigin vali" (493) are normal Icelandic, and "email" (5,096) is a loan word people really use. They are listed with their counts in `rules/dropped.json`.

**What the counts confirmed, a few examples (flagged against natural, since 2018).** "skrunaðu/skruna" 96 against "skrolla" 790; "sjálfa" as a noun 1 against "selfie" 730; "Talaðu við okkur" 9 against "Hafðu samband" 1,228; "per manneskju/nótt" 135 against "á mann/nótt" 26,717; "heyra frá þér" 71 against "heyra í þér" 150.

**Limits.** Counts compare word strings, not meanings, so a rule is only as good as its two searches; the forum part ends in 2021.

## Native rule-by-rule review (2026-12-19)

Every one of the 166 baseline Icelandic rules was reviewed rule by rule as modern everyday Icelandic and recorded in `rules/evidence.json` (`review.decisions`), with dropped rules moved to `rules/dropped.json` and all historical corpus counts left untouched.

- **Summary:** 95 KEEP, 61 FIX, 10 DROP, 13 ADDED (169 active Icelandic rules across all eight groups).
- **Dropped false alarms (10):** `eydublad-web` (`eyðublað` is normal for web and paper forms; the corpus ratio against `formið` was distorted by other meanings of `form`), `no-problem` (`ekki vandamál` falsely flagged normal predicates like "Það er ekki vandamál", 802 recent hits), `that-said` (`að því sögðu`, 1,646 recent hits in modern Icelandic), `sounds-like` (`það hljómar eins og`, 3,106 recent hits), `not-just-but` (`ekki bara ... heldur líka`, 6,779 recent hits), `jafnframt` (30,983 recent hits, parallel to already-dropped `einnig`), `hvad-vardar` (8,584 recent hits), `hyggjast` (8,152 recent hits), `einungis` (28,096 recent hits), and `ekur` (`aka/ekur` is standard everyday Icelandic for driving, backed only by 0/6 vs 16/63 on a narrow query).
- **Regex, example and severity fixes (61):** switched leading punctuation and whitespace captures to lookbehinds that also handle HTML-blanked leading spaces, indented lines and line breaks (`long-dash`, `youre-welcome`, `great-question`, `whether-you-are`, `where-relative`, `whose-relative`, `se-conditional`, `fragment-triplet`, `english-quotes`, and all ten `uncontracted-*` rules); trimmed trailing-space capture in `aeskja`; replaced broken copy-pasted examples across `05-contraction.json` and `vona-ad-*` in `06-grammar.json`; fixed `month-capital` (no false hits on `Ágústssyni`, `Ágústi`, `Ágústu`, or the personal name `við Ágúst`, while catching `í Ágúst`, `1. Ágúst`, and `3. Desember`), `language-capital` (catches sentence-start `Á Ensku og Þýsku.` and u-umlaut `Frönsku`/`Dönsku`/`Danskri`), `date-order` (days 1 to 31 including zero-padded `03`, ignores `50%`), `am-pm` (hours 1 to 12 including zero-padded `09:00`/`03pm`, ignores `100pm`/`99pm`), `thousands-comma` (also matches `króna`/`krónum`), `slash-gender` (allows `N/A` and `Q/A`), `bara-ja` (makes `bara` optional), `honesty-as-selling-point` (removed duplicate `einungis`), `would-love-to` (fixed `myndim` typo), `both-gender-double` (fixed `viss eða vissu` typo), `state-progressive` (dropped `eiga`), and `vinsamlegast` (example no longer double-hits `snudu-ther-til`); tuned borderline stiff/formal rules (`smaskilabod`, `worth-mentioning`, `heyra-fra`, `vertu-viss`, `gakktu-ur-skugga`, `sokum`, `thar-af-leidandi`, `med-tilliti-til`, `i-ljosi-thess`) to `warning`; and added safe one-to-one `replace` maps only where case governance stays valid (leaving `med-tilliti-til` warning-only).
- **Added AI-Icelandic grammar rules (13, all `basis: "grammar"`, `origin: "ai"`):** `mer-vantar`, `mer-dreymdi`, `thakka-thig`, `hjalpa-thig`, `treysta-thig`, `spyrja-ther`, `i-islandi`, `samband-til`, `i-stadin-typo`, `thessvegna-joined`, `afhverju-joined`, `engann-typo`, and `a-medan-ad`, each with safe rewrites and clean examples.
- **Engine split and fixes:** pure browser-safe core moved into `src/style-core.mjs` (zero `node:*` imports) and re-exported by `src/style.mjs`; `checkStyle` deduplicates shared IS/EN hits by `(rule, line, column, match)` keeping highest severity; `lang: "auto"` catches all active Icelandic bad examples and language-neutral punctuation on short lines while keeping English, Spanish and Danish controls at 0 Icelandic hits; `rewriteStyle` now rewrites only pattern-validated spans while respecting `allowMarker`, `fileName`, `lang` and masked addresses.
