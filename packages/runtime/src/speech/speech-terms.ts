/**
 * The terms the user accepts before the first read-aloud or talk session: the
 * use restrictions the bundled speech models' licence passes on. The runtime
 * owns the text (display catalog, one table per language) and the version; a
 * client shows what `speechStatus` returns and reports back with
 * `speechAcceptTerms`.
 */

import {
  speechTermsFor,
  type SpeechTermsText
} from "../agent/presentation/display-catalog/speech-terms.js";
import type { DisplayLocale } from "../agent/presentation/display-locale.js";
import type { AppSettings } from "../settings/app-settings.js";

/** Raise it when the terms change in substance: everyone is asked again. */
export const SPEECH_TERMS_VERSION = 1;

export interface SpeechTermsWire {
  /** The version the runtime asks for. */
  version: number;
  /** Whether the stored acceptance covers it. */
  accepted: boolean;
  locale: DisplayLocale;
  title: string;
  /** Plain text: intro, heading, one `- ` line per restriction, closing. */
  text: string;
}

export function speechTermsAccepted(
  settings: Pick<AppSettings, "speechTermsAcceptedVersion">
): boolean {
  return (settings.speechTermsAcceptedVersion ?? 0) >= SPEECH_TERMS_VERSION;
}

export function renderSpeechTerms(table: SpeechTermsText): string {
  return [
    table.intro,
    "",
    table.restrictionsHeading,
    ...table.restrictions.map((line) => `- ${line}`),
    "",
    table.closing
  ].join("\n");
}

export function speechTermsWire(
  settings: Pick<AppSettings, "speechTermsAcceptedVersion">,
  locale: DisplayLocale
): SpeechTermsWire {
  const table = speechTermsFor(locale);
  return {
    version: SPEECH_TERMS_VERSION,
    accepted: speechTermsAccepted(settings),
    locale,
    title: table.title,
    text: renderSpeechTerms(table)
  };
}
