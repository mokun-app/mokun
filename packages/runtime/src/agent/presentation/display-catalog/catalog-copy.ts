import { CATALOG_COPY_DE } from "./catalog-copy-de.js";
import { CATALOG_COPY_ES } from "./catalog-copy-es.js";
import { CATALOG_COPY_FR } from "./catalog-copy-fr.js";
import { CATALOG_COPY_JA } from "./catalog-copy-ja.js";
import { CATALOG_COPY_ZH_HANS } from "./catalog-copy-zh-hans.js";
import type { CatalogCopy } from "./catalog-copy-types.js";
import { BASE_DISPLAY_LOCALE, type DisplayLocale } from "../../../utils/display-locale.js";

/** Every catalog language but the base: the base text stays where the catalog is defined. */
export const CATALOG_COPY: Readonly<Record<Exclude<DisplayLocale, "en">, CatalogCopy>> = {
  de: CATALOG_COPY_DE,
  es: CATALOG_COPY_ES,
  fr: CATALOG_COPY_FR,
  ja: CATALOG_COPY_JA,
  "zh-Hans": CATALOG_COPY_ZH_HANS
};

export function catalogCopy(locale: DisplayLocale): CatalogCopy | undefined {
  return locale === BASE_DISPLAY_LOCALE ? undefined : CATALOG_COPY[locale];
}
