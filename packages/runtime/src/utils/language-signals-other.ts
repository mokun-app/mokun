/**
 * Content-language evidence of the Slavic, Turkic, Uralic, Austronesian and Vietnamese languages written in Latin script
 * (read by `chat-language-quality.ts`).
 */
import type { LanguageSignal } from "./language-signal.js";

export const OTHER_LATIN_LANGUAGE_SIGNALS: Record<string, LanguageSignal> = {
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
