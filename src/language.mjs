// Is this reply Icelandic, Danish or English?
//
// Many Icelanders type on a foreign keyboard without þ, ð, æ or ö
// ("Hvad kostar herbergid og hvenaer er innritun?"). A detector that relies on
// those letters calls that Danish, because "hvad", "og" and "er" are Danish too,
// and then the assistant answers an Icelander in Danish. This guesser scores
// words that are Icelandic and NOT Danish or English, with and without the
// Icelandic letters, and leaves shared words out. A heuristic made for checking
// short customer replies, not a general language identifier.

/** Fold Icelandic letters (þ->th, ð->d, æ->ae, ö->o) and strip diacritics. */
export function foldIcelandic(w) {
  return String(w ?? "")
    .toLowerCase()
    .replace(/þ/g, "th")
    .replace(/ð/g, "d")
    .replace(/æ/g, "ae")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

const fold = foldIcelandic;

// Common in Icelandic replies across everyday speech, hospitality, shops,
// clinics, tours and support, and not words in Danish or English.
// Written with Icelandic letters; the folded spelling counts too unless listed
// in SHARED_WHEN_FOLDED.
const IS = `
ég þú það þetta þessi ekki hvað hvar hvenær hvernig kostar kosta herbergi herbergið herbergin innritun útritun
morgunmatur morgunmat takk bless já nei laust laus lausir bílastæði ókeypis nótt nóttina verð verðið verðinu
innifalinn innifalin innifalið eru hér svo við sjá sjáðu hafðu samband starfsfólk starfsfólkið veit þig þér hundar
velkomnir prófað spjallinu halló getur gæti má koma minn mína hundinn rútan rútunni flugvellinum allt húsið húsinu
manna manns eins tveggja frá með upplýsingar læt vita hefur

fyrir eftir undir yfir þegar þar því þó þá þeir þau þær þeim þeirra okkur okkar ykkur ykkar þín þinn þitt mitt mín
eða sem bara líka mjög gott góðan góða góð góðu daginn morgun kvöld áfram aftur alltaf aldrei ekkert enginn engin
einhver eitthvað allir allar öll bæði hæ sæll sæl kveðja opið lokað opnar lokar opnunartími opnunartíma opnunartímar
daglega dagar daga mánudag mánudaga mánudags þriðjudag þriðjudags miðvikudag miðvikudags fimmtudag fimmtudags
föstudag föstudaga föstudags laugardag laugardags sunnudag sunnudags klukkan tími tíma mínútur klukkustund íslensku
íslenska ensku hjálpa aðstoða aðstoð endilega miður afsakið afsakaðu lagi leiðinni gjarnan vilt viltu ertu veistu
þarf þarft þarftu þurfum þurfa kemst komum komið kemur fara fá færð fáum spyrja spurðu svara svarar svör hjá innan utan tekur
taka mál málið

vara varan vörur vörum vöruna vörunni pöntun pöntunin pöntunar pantanir panta sendingar sendingin sendingu
sendingarkostnaður afhending afhendingu afhendingar skilafrestur skila skipti endurgreiðsla endurgreitt borga greiða
greiðsla greiðslur greiðslukort kortið reikningur afsláttur tilboð verslun verslunin netverslun karfa stærð stærðir
litur ábyrgð tilbúin tilbúið tilbúinn

ferð ferðir ferðin ferðina brottför heimkoma leiðsögumaður leiðsögumanni leiðsögn jökull norðurljós norðurljósaferð
gullni hringurinn sæti bóka bókað bókaðu bókun bókanir afpöntun afpanta veður búnaður fatnaður aldurstakmark
þátttakendur hópur hópa hópar hópum rúta

læknir lækni læknis hjúkrunarfræðingur heilsugæsla heilsugæslan heilsugæslu tímabókun komugjald lyfseðill lyfseðli
lyfseðil lyfseðlar endurnýjun biðtími móttaka vakt vaktþjónusta sjúkratryggingar börn fullorðnir aðgengi

fyrirtæki fyrirtækið þjónusta þjónustuver notandi notanda notendur reikning reikningi reikninginn aðgangur aðgang
innskráning innskráningu innskráningin lykilorð lykilorði lykilorðið lykilorðinu uppsetning áskrift áskriftina
áskriftar uppsögn uppsagnarfrestur síða síðan síðunni síðu vefur vefnum vefsins vefsíða vefsíðu vefsíðunni netfang heimilisfang símanúmer
skilaboð skilaboðum tölvupóst tölvupóstur tölvupósti villuboð villu villan villur stillingar stjórnborð stjórnborði
stjórnborðinu kerfi kerfið appið snjallsími prufutími samningur gleymdi gleymt gleyma
`.trim().split(/\s+/);

// Words whose folded forms collide with Danish, English or other common words;
// only their accented / Icelandic-letter spellings count for Icelandic.
const SHARED_WHEN_FOLDED = new Set([
  "fra", "med", "her", "ma", "hvad", "vid",
  "ja", "thin", "min", "god", "fa", "born", "tho", "mal", "their",
]);
const IS_WORDS = new Set(IS);
const IS_FOLDED = new Set(IS.map(fold).filter((w) => !SHARED_WHEN_FOLDED.has(w)));

const DA = new Set(`
ikke jeg det hvornår hvor meget koster værelset værelse værelser tak morgenmad indtjekning udtjekning fra kan du har
med her gerne velkommen nat pris prisen også på af venligst åben åbningstider åbningstiderne lukket spørgsmål
bestille hvordan mange hej værelserne morgenmaden bord morgen levering mandag tirsdag onsdag torsdag fredag
`.trim().split(/\s+/));

// "a" and "i" are handled separately in detectLanguage so ASCII Icelandic
// ("a" for "á", "i" for "í") is not misread as English.
const EN = new Set(`
the is are and how what much room rooms price you your do does have has can we our free parking right outside yes no
it of for per night welcome goodbye single double there at from in an this that will be breakfast included check
sorry to with on by or as if so not but they them their he she my me us just please thank thanks hello hi here open
close closed book booking tour tours day days time hours need want would could should let know help visit visiting
only also more all any some available hotel guest guests pool staff team pickup shipping order clinic appointment
support account password return cancel am was were
`.trim().split(/\s+/));

const TITLE_CASE = /^\p{Lu}\p{Ll}+$/u;
const SENTENCE_START = /(?:^\s*["'«„(\[-]*$|[.!?:\n]\s*["'«„(\[]*$)/u;

/** Scores for is, da and en, and the best guess ("unknown" when nothing scores). */
export function detectLanguage(text) {
  const score = { is: 0, da: 0, en: 0 };
  for (const m of text.matchAll(/\p{L}+/gu)) {
    const raw = m[0];
    const w = raw.toLowerCase();
    const midSentenceProper = TITLE_CASE.test(raw) && !SENTENCE_START.test(text.slice(0, m.index));

    if (/[þð]/.test(w)) {
      score.is += midSentenceProper && !IS_WORDS.has(w) ? 1 : 4;
    }
    if (/[øå]/.test(w)) {
      score.da += midSentenceProper && !DA.has(w) ? 1 : 4;
    }

    if (IS_WORDS.has(w) || IS_FOLDED.has(w)) score.is += 2;
    if (DA.has(w)) score.da += 2;

    if (w === "i") {
      // English pronoun "I" is uppercase; lowercase "i" is ASCII Icelandic "í" or Danish "i".
      if (raw === "I") score.en += 2;
    } else if (w === "a") {
      // Lower weight so ASCII Icelandic "a" ("á") does not overpower Icelandic cues.
      score.en += 1;
    } else if (EN.has(w)) {
      score.en += 2;
    }
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const lang = best[0][1] < 1 ? "unknown" : best[0][1] === best[1][1] ? "unknown" : best[0][0];
  return { lang, score };
}

// Abbreviations that never end a sentence on their own.
const NO_SPLIT_ABBREV = new Set(["kl", "t.d", "þ.e", "th.e", "m.a", "nr", "ca", "dr", "hr", "fr", "bls"]);
// Trailing unit/list abbreviations: stay inside the sentence before lowercase or
// digits ("2.500 kr. t.d. fyrir...", "o.fl. á morgun"), but allow a sentence
// break before a capitalized new sentence ("24.900 kr. Parking is free.").
const UNIT_ABBREV = new Set(["kr", "o.fl", "o.s.frv", "stk", "mín", "min", "sek"]);

function splitSentencesWithOffsets(text) {
  const parts = [];
  let start = 0;
  const pushTrimmed = (rawStart, rawEnd) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/u.test(text[s])) s++;
    while (e > s && /\s/u.test(text[e - 1])) e--;
    if (e > s) parts.push({ sentence: text.slice(s, e), start: s, end: e });
  };
  for (const m of text.matchAll(/([.!?])([ \t]+)|\n+/gu)) {
    const end = m.index + (m[1] ? 1 : 0);
    const nextStart = m.index + m[0].length;
    if (m[1] === ".") {
      const before = text.slice(Math.max(start, m.index - 20), m.index);
      const after = text.slice(nextStart);
      const nextChar = after.match(/^["'«„(\[]*([\p{L}\p{N}])/u)?.[1] ?? "";

      const abbrev = before.match(/(?<![\p{L}\p{N}])((?:\p{L}+\.)*\p{L}+)$/u)?.[1]?.toLowerCase();
      if (abbrev && NO_SPLIT_ABBREV.has(abbrev)) continue;
      if (abbrev && UNIT_ABBREV.has(abbrev) && /[\p{Ll}\p{N}]/u.test(nextChar)) continue;

      // Ordinal numbers such as "3. desember", "1. maí", "2. til 5. desember", "2. - 5. desember".
      if (/(?:^|[^\p{L}\p{N}.,:])\d+$/u.test(before) && (/[\p{Ll}\p{N}]/u.test(nextChar) || /^[-–]/u.test(after))) continue;
    }
    pushTrimmed(start, end);
    start = nextStart;
  }
  pushTrimmed(start, text.length);
  return parts;
}

/** Sentences of at least minWords words whose guess is a language other than the expected one. */
export function foreignSentences(text, expected, { minWords = 3 } = {}) {
  return splitSentencesWithOffsets(text)
    .filter((p) => (p.sentence.match(/\p{L}+/gu) ?? []).length >= minWords)
    .map((p) => ({ sentence: p.sentence, start: p.start, end: p.end, ...detectLanguage(p.sentence) }))
    .filter((r) => r.lang !== "unknown" && r.lang !== expected);
}

const ASCII_IS_LETTERS_RE = /[þðæöáéíóúý]/i;
const ASCII_IS_DISTINCT_FOLDED = new Set(
  IS.filter((w) => ASCII_IS_LETTERS_RE.test(w))
    .map(foldIcelandic)
    .filter((w) => !SHARED_WHEN_FOLDED.has(w) && !DA.has(w) && !EN.has(w)),
);
// Extra folded everyday verb/question forms that commonly appear in ASCII Icelandic typing.
for (const w of ["opnid", "thid", "eda", "bokad", "ferd", "hvenaer", "hvad", "eg", "thu", "thad", "thetta"]) {
  ASCII_IS_DISTINCT_FOLDED.add(w);
}

/**
 * Detect whether text is Icelandic typed without Icelandic letters/diacritics
 * (e.g. "get eg bokad ferd a morgun eda hvenaer opnid thid?", "Vid opnum a morgun.").
 * Returns false for properly accented Icelandic, Danish and English.
 */
export function detectAsciiIcelandic(text) {
  const safe = typeof text === "string" ? text : "";
  if (!safe.trim()) return { isAsciiIcelandic: false, score: 0, cueWords: [] };

  const detected = detectLanguage(safe);
  const words = [...safe.matchAll(/\p{L}+/gu)].map((m) => m[0]);
  const hasNativeIsLetters = words.some((w) => ASCII_IS_LETTERS_RE.test(w));
  if (hasNativeIsLetters) {
    return { isAsciiIcelandic: false, score: 0, cueWords: [] };
  }

  const cueWords = [];
  const seen = new Set();
  let isContextHits = 0;
  for (const raw of words) {
    const lower = raw.toLowerCase();
    if (ASCII_IS_DISTINCT_FOLDED.has(lower)) {
      if (!seen.has(lower)) {
        seen.add(lower);
        cueWords.push(lower);
      }
      isContextHits++;
    } else if (IS_WORDS.has(lower) || IS_FOLDED.has(lower) || lower === "vid" || lower === "a" || lower === "i") {
      isContextHits++;
    }
  }

  const hasEnoughCues =
    cueWords.length >= 2 ||
    (cueWords.length >= 1 && isContextHits >= 3) ||
    (detected.lang === "is" && words.some((w) => w.toLowerCase() === "vid" || w.toLowerCase() === "a") && isContextHits >= 3);
  const isAsciiIcelandic =
    detected.lang === "is" && detected.score.is > detected.score.da && detected.score.is > detected.score.en && hasEnoughCues;

  return {
    isAsciiIcelandic,
    score: isAsciiIcelandic ? detected.score.is : 0,
    cueWords,
  };
}
