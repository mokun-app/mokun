/** The speech-model terms of one display language (English when the catalog lacks it). */

import type { DisplayLocale } from "../../../utils/display-locale.js";
import { SPEECH_TERMS_DE } from "./speech-terms-de.js";
import { SPEECH_TERMS_EN, type SpeechTermsText } from "./speech-terms-en.js";
import { SPEECH_TERMS_ES } from "./speech-terms-es.js";
import { SPEECH_TERMS_FR } from "./speech-terms-fr.js";
import { SPEECH_TERMS_JA } from "./speech-terms-ja.js";
import { SPEECH_TERMS_ZH_HANS } from "./speech-terms-zh-hans.js";

export type { SpeechTermsText };

const TABLES: Readonly<Record<DisplayLocale, SpeechTermsText>> = {
  en: SPEECH_TERMS_EN,
  de: SPEECH_TERMS_DE,
  es: SPEECH_TERMS_ES,
  fr: SPEECH_TERMS_FR,
  "zh-Hans": SPEECH_TERMS_ZH_HANS,
  ja: SPEECH_TERMS_JA
};

export function speechTermsFor(locale: DisplayLocale): SpeechTermsText {
  return TABLES[locale];
}
