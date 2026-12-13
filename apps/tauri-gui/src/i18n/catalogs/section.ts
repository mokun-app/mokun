import type { UiCatalogLocale } from "../ui-locales.js";

/** A catalog subtree: nested strings. Keys are pinned against `en` by test. */
export interface UiCatalog {
  readonly [key: string]: string | UiCatalog;
}

/**
 * One UI area's strings in every catalog language, kept in one file so the
 * languages move together. `en` is the typed base; the others are checked
 * against it by `catalogs.test.ts` (plural keys per the language's CLDR
 * categories, same placeholders).
 */
export type SectionCatalogs<Base extends UiCatalog> = { readonly en: Base } & {
  readonly [L in Exclude<UiCatalogLocale, "en">]: UiCatalog;
};
