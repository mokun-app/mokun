/**
 * Language identification of TEXT (which language a document or answer is
 * written in) — never what the user means. Reply language is the system
 * prompt's "latest message wins" plus the model; there is no EN/DE-only
 * conversation-language detector, reply-preference regex or "unsupported gate
 * language" escape hatch.
 */
import { truncate } from "../utils/text-utils.js";

/**
 * Script ranges that identify a language (or a language default) on their own.
 * Order matters: kana before Han (Japanese mixes both), Arabic-script variants
 * before plain Arabic.
 */
const SCRIPT_LANGUAGES: ReadonlyArray<readonly [RegExp, string, number]> = [
  // [script, language, minimum hits] — letters unique to one language need one hit.
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "ja", 1],
  [/\p{Script=Hangul}/u, "ko", 2],
  [/\p{Script=Han}/u, "zh", 2],
  [/[ٹڈڑںےۓ]/u, "ur", 1],
  // Persian letters (incl. Farsi yeh/keheh, which Arabic text does not use).
  [/[پچژگیک]/u, "fa", 1],
  [/\p{Script=Arabic}/u, "ar", 2],
  [/\p{Script=Hebrew}/u, "he", 2],
  [/[іїєґІЇЄҐ]/u, "uk", 1],
  [/\p{Script=Cyrillic}/u, "ru", 2],
  [/\p{Script=Greek}/u, "el", 2],
  [/\p{Script=Thai}/u, "th", 2],
  [/\p{Script=Devanagari}/u, "hi", 2],
  [/\p{Script=Bengali}/u, "bn", 2]
];

/**
 * High-frequency function words + distinctive letters of Latin-script
 * languages. Content-language identification for generated artifacts (never
 * user-intent classification): a function word scores 2, a characteristic letter 1.
 * Every language gets the same depth of evidence (~20 words) and the same bar —
 * no language has a private fallback.
 */
const LATIN_LANGUAGE_SIGNALS: Record<string, { words: string[]; letters?: RegExp }> = {
  en: {
    words: [
      "the",
      "and",
      "of",
      "to",
      "for",
      "with",
      "is",
      "are",
      "this",
      "per",
      "by",
      "from",
      "your",
      "you",
      "it",
      "that",
      "on",
      "at",
      "be",
      "was",
      "have",
      "not",
      "or",
      "my",
      "will",
      "as",
      "can",
      "what"
    ]
  },
  de: {
    words: [
      "und",
      "der",
      "die",
      "das",
      "für",
      "mit",
      "ist",
      "nicht",
      "von",
      "zu",
      "im",
      "pro",
      "ein",
      "eine",
      "einen",
      "auf",
      "auch",
      "als",
      "aus",
      "bei",
      "nach",
      "mir",
      "mich",
      "dem",
      "den",
      "des",
      "sich",
      "sind",
      "wird",
      "oder",
      "aber",
      "dass",
      "noch",
      "wie",
      "zum",
      "zur",
      "meine",
      "ich"
    ],
    letters: /[äöüß]/giu
  },
  fr: {
    words: [
      "le",
      "la",
      "les",
      "des",
      "du",
      "et",
      "pour",
      "avec",
      "une",
      "est",
      "sur",
      "par",
      "aux",
      "au",
      "je",
      "il",
      "nous",
      "vous",
      "pas",
      "que",
      "qui",
      "dans",
      "mais",
      "cette",
      "mon",
      "sont",
      "de",
      "un",
      "ce",
      "mes",
      "moi",
      "ma"
    ],
    letters: /[àâçèêëîïôœùû]/giu
  },
  es: {
    words: [
      "el",
      "los",
      "las",
      "del",
      "y",
      "para",
      "con",
      "una",
      "por",
      "es",
      "al",
      "como",
      "que",
      "no",
      "se",
      "lo",
      "mi",
      "pero",
      "más",
      "este",
      "esta",
      "yo",
      "muy",
      "son",
      "de",
      "en",
      "un",
      "mis",
      "tu",
      "su"
    ],
    letters: /[ñ¿¡]/giu
  },
  it: {
    words: [
      "il",
      "gli",
      "e",
      "di",
      "del",
      "della",
      "delle",
      "dei",
      "per",
      "con",
      "una",
      "nel",
      "alla",
      "che",
      "sono",
      "non",
      "mi",
      "ma",
      "questo",
      "questa",
      "anche",
      "più",
      "come",
      "io",
      "ho",
      "in",
      "un",
      "i",
      "miei",
      "mio"
    ],
    letters: /[àèìòù]/giu
  },
  pt: {
    words: [
      "os",
      "do",
      "da",
      "dos",
      "das",
      "para",
      "com",
      "uma",
      "não",
      "em",
      "por",
      "ao",
      "que",
      "se",
      "mais",
      "mas",
      "eu",
      "meu",
      "minha",
      "este",
      "esta",
      "são",
      "também",
      "de",
      "um",
      "meus",
      "seu"
    ],
    letters: /[ãõ]/giu
  },
  nl: {
    words: [
      "het",
      "een",
      "en",
      "van",
      "voor",
      "met",
      "op",
      "niet",
      "zijn",
      "naar",
      "bij",
      "de",
      "is",
      "dat",
      "ik",
      "je",
      "te",
      "ook",
      "maar",
      "wat",
      "mijn",
      "dit",
      "geen"
    ],
    letters: /ij/giu
  },
  pl: {
    words: [
      "i",
      "w",
      "na",
      "dla",
      "się",
      "jest",
      "oraz",
      "nie",
      "że",
      "z",
      "do",
      "to",
      "jak",
      "ale",
      "co",
      "mi",
      "ten",
      "ta",
      "być",
      "już",
      "tylko",
      "mój"
    ],
    letters: /[ąćęłńśźż]/giu
  },
  tr: {
    words: [
      "ve",
      "bir",
      "için",
      "ile",
      "bu",
      "olarak",
      "çok",
      "daha",
      "de",
      "da",
      "ne",
      "ama",
      "gibi",
      "var",
      "yok",
      "ben",
      "sen",
      "mi"
    ],
    letters: /[ğış]/giu
  },
  sv: {
    words: [
      "och",
      "att",
      "för",
      "med",
      "är",
      "på",
      "av",
      "som",
      "inte",
      "till",
      "jag",
      "du",
      "det",
      "en",
      "ett",
      "men",
      "om",
      "min",
      "har",
      "så"
    ],
    letters: /[åäö]/giu
  },
  da: {
    words: [
      "og",
      "at",
      "med",
      "er",
      "på",
      "af",
      "som",
      "ikke",
      "til",
      "det",
      "jeg",
      "du",
      "en",
      "et",
      "men",
      "om",
      "min",
      "har",
      "så",
      "den"
    ],
    letters: /[æø]/giu
  },
  nb: {
    words: [
      "og",
      "å",
      "med",
      "er",
      "på",
      "av",
      "som",
      "ikke",
      "til",
      "det",
      "jeg",
      "du",
      "en",
      "et",
      "men",
      "om",
      "min",
      "har",
      "så",
      "den"
    ],
    letters: /[æø]/giu
  },
  cs: {
    words: [
      "a",
      "v",
      "na",
      "se",
      "je",
      "pro",
      "že",
      "jako",
      "nebo",
      "podle",
      "za",
      "to",
      "ale",
      "jak",
      "co",
      "jsem",
      "jsou",
      "by",
      "už",
      "tak",
      "můj"
    ],
    letters: /[řůěčšžťďň]/giu
  },
  ro: {
    words: [
      "și",
      "la",
      "în",
      "pentru",
      "cu",
      "este",
      "sau",
      "din",
      "de",
      "nu",
      "ce",
      "un",
      "o",
      "mai",
      "dar",
      "sunt",
      "eu",
      "meu"
    ],
    letters: /[șțăî]/giu
  },
  hu: {
    words: [
      "és",
      "az",
      "hogy",
      "nem",
      "egy",
      "van",
      "meg",
      "vagy",
      "a",
      "ez",
      "de",
      "is",
      "már",
      "csak",
      "még",
      "mint",
      "én"
    ],
    letters: /[őű]/giu
  },
  fi: {
    words: [
      "ja",
      "on",
      "että",
      "ei",
      "ovat",
      "kanssa",
      "tai",
      "myös",
      "se",
      "mutta",
      "kuin",
      "olen",
      "minä",
      "sinä",
      "tämä",
      "vain",
      "jo"
    ],
    letters: /[äö]/giu
  },
  id: {
    words: [
      "dan",
      "yang",
      "untuk",
      "dengan",
      "di",
      "ini",
      "dari",
      "ke",
      "pada",
      "itu",
      "tidak",
      "saya",
      "akan",
      "bisa",
      "ada",
      "juga",
      "atau",
      "kami"
    ]
  },
  vi: {
    words: [
      "và",
      "của",
      "các",
      "cho",
      "với",
      "được",
      "là",
      "trong",
      "không",
      "có",
      "một",
      "những",
      "này",
      "tôi",
      "bạn",
      "đã",
      "sẽ",
      "cũng"
    ],
    letters: /[ơưđạảấầẩậắằẳặẹẻẽếềểễệịọỏốồổỗộớờởỡợụủứừửữự]/giu
  }
};

/**
 * ISO 639-1 code of the language `text` is written in, or undefined when the
 * evidence is weak. Non-Latin scripts decide by script; Latin text by
 * function-word and letter signals, the same evidence bar for every language.
 */
export function detectTextLanguage(text: string): string | undefined {
  const sample = truncate(text, 6_000, "");
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return undefined;
  for (const [pattern, language, minHits] of SCRIPT_LANGUAGES) {
    const hits = sample.match(new RegExp(pattern.source, "gu"))?.length ?? 0;
    if (hits >= minHits && (minHits === 1 || hits >= letters * 0.15)) return language;
  }
  const words = sample.toLowerCase().match(/\p{L}+/gu) ?? [];
  const scores = Object.entries(LATIN_LANGUAGE_SIGNALS).map(([language, signal]) => {
    const wordSet = new Set(signal.words);
    const hitWords = words.filter((word) => wordSet.has(word));
    const letterHits = signal.letters ? (sample.match(signal.letters) ?? []) : [];
    // Distinct signals: one collision word repeated ("je Monat … je Monat") is still one.
    const distinct = new Set([...hitWords, ...letterHits.map((letter) => letter.toLowerCase())])
      .size;
    return { language, score: hitWords.length * 2 + letterHits.length, distinct };
  });
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (!best || best.score < 2 || best.distinct < 2 || best.score < (second?.score ?? 0) + 1) {
    return undefined;
  }
  return best.language;
}
