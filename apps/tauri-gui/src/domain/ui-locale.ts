/**
 * The UI locale the design actions report as their `locale` param: the language
 * this app draws its chrome in (`activeUiLocale`, also the connection's
 * `X-Mokun-Ui-Locale`), so a page, a catalog picture and the runtime's display
 * text agree with what the user reads (`contracts/ui-locale.json`). The client
 * only reports the tag; the runtime picks the words.
 */

import { formattingLocale, preferredLanguages } from "../i18n/ui-locales.js";
import { activeUiLocale } from "../i18n/ui-text.js";

/** The `Intl` locale for every date, time and number the UI shows. */
export const formatLocale: string = formattingLocale(activeUiLocale, preferredLanguages());

/** `{ locale }` for a request's params. */
export function localeParam(): { locale: string } {
  return { locale: activeUiLocale };
}
