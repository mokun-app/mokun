/**
 * Which engine speaks a text, decided by script — never by words. Chinese
 * (letters mostly Han, no kana) goes to `kokoro-zh`; everything else to
 * Supertonic with the caller's language mapped to one of its input codes.
 */

import type { SpeechEngineId } from "./speech-types.js";

/** Supertonic 3's language inputs; `na` lets the model infer the language from the text. */
export const SUPERTONIC_LANGUAGES: readonly string[] = [
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "tr",
  "uk",
  "vi"
];

export const SUPERTONIC_LANGUAGE_AGNOSTIC = "na";

export interface SpeechRoute {
  engine: SpeechEngineId;
  /** The engine's language input; only Supertonic reads it. */
  lang: string;
}

const HAN_RE = /\p{Script=Han}/u;
const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL_RE = /\p{Script=Hangul}/u;
const LETTER_RE = /\p{L}/u;

/** Lower-cased primary language subtag of a BCP-47 tag (`pt-BR` → `pt`), or `undefined`. */
export function primaryLanguage(tag: string | undefined): string | undefined {
  const primary = tag?.trim().split(/[-_]/u)[0]?.toLowerCase();
  return primary ? primary : undefined;
}

/** The Supertonic language input for a BCP-47 tag; unknown or absent → language-agnostic. */
export function supertonicLanguage(tag: string | undefined): string {
  const primary = primaryLanguage(tag);
  return primary !== undefined && SUPERTONIC_LANGUAGES.includes(primary)
    ? primary
    : SUPERTONIC_LANGUAGE_AGNOSTIC;
}

/** Letters mostly Han and no kana or Hangul: written Chinese, not Japanese or Korean. */
export function isChineseScript(text: string): boolean {
  let han = 0;
  let letters = 0;
  for (const char of text) {
    if (KANA_RE.test(char) || HANGUL_RE.test(char)) return false;
    if (!LETTER_RE.test(char)) continue;
    letters++;
    if (HAN_RE.test(char)) han++;
  }
  return han > 0 && han * 2 > letters;
}

export function routeSpeech(text: string, lang?: string): SpeechRoute {
  const primary = primaryLanguage(lang);
  const japaneseOrKorean = primary === "ja" || primary === "ko";
  if (!japaneseOrKorean && isChineseScript(text)) return { engine: "kokoro-zh", lang: "zh" };
  return { engine: "supertonic", lang: supertonicLanguage(lang) };
}
