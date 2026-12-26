/**
 * Language identification of TEXT (which language a document or answer is
 * written in) — never what the user means. Reply language is the system
 * prompt's "latest message wins" plus the model; there is no EN/DE-only
 * conversation-language detector, reply-preference regex or "unsupported gate
 * language" escape hatch.
 */
import type { LanguageSignal } from "./language-signal.js";
import { GERMANIC_LANGUAGE_SIGNALS } from "./language-signals-germanic.js";
import { OTHER_LATIN_LANGUAGE_SIGNALS } from "./language-signals-other.js";
import { ROMANCE_LANGUAGE_SIGNALS } from "./language-signals-romance.js";
import { truncate } from "./text-utils.js";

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
const LATIN_LANGUAGE_SIGNALS: Record<string, LanguageSignal> = {
  ...GERMANIC_LANGUAGE_SIGNALS,
  ...ROMANCE_LANGUAGE_SIGNALS,
  ...OTHER_LATIN_LANGUAGE_SIGNALS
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
