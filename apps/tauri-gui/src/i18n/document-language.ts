/**
 * The document's own language and direction, from the UI language: the
 * browser hyphenates, picks fonts and quotation marks, and spells out form
 * controls by `<html lang>`, and mirrors block flow by `<html dir>`.
 */

import type { UiCatalogLocale } from "./ui-locales.js";

type TextDirection = "ltr" | "rtl";

interface DirectionalLocale extends Intl.Locale {
  getTextInfo?: () => { direction?: string };
  textInfo?: { direction?: string };
}

// Scripts written right to left (ISO 15924), for webviews whose `Intl.Locale`
// predates text info.
const RTL_SCRIPTS: ReadonlySet<string> = new Set([
  "Arab",
  "Hebr",
  "Thaa",
  "Syrc",
  "Nkoo",
  "Adlm",
  "Rohg",
  "Mand"
]);

/** The base direction of a language, from CLDR via `Intl.Locale`. */
export function localeDirection(tag: string): TextDirection {
  let locale: DirectionalLocale;
  try {
    locale = new Intl.Locale(tag).maximize();
  } catch {
    return "ltr";
  }
  const declared = (locale.getTextInfo?.() ?? locale.textInfo)?.direction;
  if (declared === "rtl" || declared === "ltr") return declared;
  return locale.script !== undefined && RTL_SCRIPTS.has(locale.script) ? "rtl" : "ltr";
}

/** Sets `lang` and `dir` on the document element for the launch's UI language. */
export function applyDocumentLanguage(
  root: { lang: string; dir: string },
  locale: UiCatalogLocale
): void {
  root.lang = locale;
  root.dir = localeDirection(locale);
}
