/**
 * Invented vocabulary and sentence frames per language for the web-passage pack
 * (`packs-web-passages.ts`). Entities and attributes are fictional; the first
 * twelve entities and the first eight attributes serve the tune split, the rest
 * the held-out split, so no held-out page shares a name or a goal term with tune.
 */

import { LEXICON_AR } from "./packs-web-passages-lexicon-ar.js";
import { LEXICON_DE } from "./packs-web-passages-lexicon-de.js";
import { LEXICON_EN } from "./packs-web-passages-lexicon-en.js";
import { LEXICON_ES } from "./packs-web-passages-lexicon-es.js";
import { LEXICON_FR } from "./packs-web-passages-lexicon-fr.js";
import { LEXICON_JA } from "./packs-web-passages-lexicon-ja.js";
import { LEXICON_ZH } from "./packs-web-passages-lexicon-zh.js";

export type PassageLang = "en" | "de" | "fr" | "es" | "ja" | "zh" | "ar";

export interface PassageLexicon {
  /** Whether sentences are joined with a space (false for scripts written without spaces). */
  spaced: boolean;
  nouns: string[];
  /** 24 entities: 0-11 tune, 12-23 held-out. */
  entities: string[];
  /** 16 attributes: 0-7 tune, 8-15 held-out. */
  attributes: string[];
  /** Sentences with no entity or attribute. */
  neutral: string[];
  /** Sentences that name an entity but state no attribute. */
  aboutEntity: string[];
  /** Sentences that name an attribute but no entity. */
  aboutAttribute: string[];
  /** A pointer that names both goal terms and states no value. */
  mention: string;
  /** The answer sentence. */
  fact: string;
  /** Goal phrasings: keywords, a question. */
  goalKeywords: string;
  goalQuestion: string;
  /** Section heading of a report page and a generic FAQ question. */
  heading: string;
  question: string;
}

export const LEXICONS: Record<PassageLang, PassageLexicon> = {
  en: LEXICON_EN,
  de: LEXICON_DE,
  fr: LEXICON_FR,
  es: LEXICON_ES,
  ja: LEXICON_JA,
  zh: LEXICON_ZH,
  ar: LEXICON_AR
};
