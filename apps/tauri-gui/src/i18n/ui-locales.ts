/**
 * Which language the app draws its own chrome in. The language is fixed for a
 * launch (like the Mac app, which follows `Bundle.preferredLocalizations`):
 * the language picked in Settings › Appearance, else the first of the user's
 * preferred languages that a shipped catalog serves, else English. The same tag goes to the runtime as `X-Mokun-Ui-Locale`
 * (`contracts/ui-locale.json`), so runtime display text never mixes into a
 * differently-languaged UI.
 */

/** Languages a client catalog exists for (`catalogs/`), each complete by test. */
export const UI_CATALOG_LOCALES = ["en", "de", "es", "fr", "zh-Hans", "ja"] as const;

export type UiCatalogLocale = (typeof UI_CATALOG_LOCALES)[number];

export const BASE_UI_LOCALE: UiCatalogLocale = "en";

/**
 * Languages the UI is offered in. A catalog language joins only once every
 * chrome string of the app goes through the catalog — before that, a user
 * would see a half-translated UI (the literal ratchet's table is empty;
 * `ui-literal-ratchet.test.ts` holds this list to the base until it is).
 */
export const SHIPPED_UI_LOCALES: readonly UiCatalogLocale[] = UI_CATALOG_LOCALES;

interface LocaleParts {
  language: string;
  script: string | undefined;
}

function localeParts(tag: string): LocaleParts | null {
  try {
    const locale = new Intl.Locale(tag.trim().replace(/_/g, "-")).maximize();
    return { language: locale.language, script: locale.script };
  } catch {
    return null;
  }
}

/**
 * The catalog language for the user's preferred languages, in order. A
 * catalog with a script (`zh-Hans`) matches only that script after likely-
 * subtag expansion, so `zh-CN` gets Simplified Chinese and `zh-TW` does not.
 */
export function resolveUiLocale(
  preferred: readonly string[],
  shipped: readonly UiCatalogLocale[] = SHIPPED_UI_LOCALES
): UiCatalogLocale {
  const catalogs = shipped.map((locale) => {
    const declared = new Intl.Locale(locale);
    return { locale, language: declared.language, script: declared.script };
  });
  for (const tag of preferred) {
    const parts = localeParts(tag);
    if (!parts) continue;
    const match = catalogs.find(
      (catalog) =>
        catalog.language === parts.language &&
        (catalog.script === undefined || catalog.script === parts.script)
    );
    if (match) return match.locale;
  }
  return BASE_UI_LOCALE;
}

/**
 * The tag dates and numbers are formatted in: the user's own tag (`de-CH`,
 * `en-GB`) when it is in the UI language, so the region's conventions survive;
 * otherwise the UI language itself — a German UI never shows `en-US` dates
 * because the OS happens to be American.
 */
export function formattingLocale(uiLocale: UiCatalogLocale, preferred: readonly string[]): string {
  const ui = new Intl.Locale(uiLocale);
  for (const tag of preferred) {
    const parts = localeParts(tag);
    if (
      parts?.language === ui.language &&
      (ui.script === undefined || ui.script === parts.script)
    ) {
      return tag.trim().replace(/_/g, "-");
    }
  }
  return uiLocale;
}

/** The user's preferred languages as the webview reports them. */
export function preferredLanguages(
  source: { languages?: readonly string[]; language?: string } | undefined = globalThis.navigator
): readonly string[] {
  if (source?.languages && source.languages.length > 0) return source.languages;
  return source?.language ? [source.language] : [];
}

/**
 * The language picked in Settings › Appearance: `system` follows the OS order
 * above. Client-local like the Mac's per-app `AppleLanguages` — a device
 * preference, not a runtime setting — and read once at launch.
 */
export type UiLanguageChoice = "system" | UiCatalogLocale;

export const UI_LANGUAGE_STORAGE_KEY = "mokun.uiLanguage";

interface ChoiceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function webviewStorage(): ChoiceStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The stored pick; anything unknown (an unshipped or retired language) is `system`. */
export function readUiLanguageChoice(
  storage: ChoiceStorage | null = webviewStorage(),
  shipped: readonly UiCatalogLocale[] = SHIPPED_UI_LOCALES
): UiLanguageChoice {
  const raw = storage?.getItem(UI_LANGUAGE_STORAGE_KEY);
  return shipped.find((locale) => locale === raw) ?? "system";
}

export function writeUiLanguageChoice(
  choice: UiLanguageChoice,
  storage: ChoiceStorage | null = webviewStorage()
): void {
  if (!storage) return;
  if (choice === "system") storage.removeItem(UI_LANGUAGE_STORAGE_KEY);
  else storage.setItem(UI_LANGUAGE_STORAGE_KEY, choice);
}

/** The preferred-language order a launch resolves: the pick first, then the OS order. */
export function launchLanguages(
  choice: UiLanguageChoice,
  preferred: readonly string[]
): readonly string[] {
  return choice === "system" ? preferred : [choice, ...preferred];
}

/**
 * A language's name in that language ("Deutsch", "日本語"), so a user can find
 * their own language in any UI language. From CLDR, never a word table.
 */
export function uiLanguageEndonym(locale: UiCatalogLocale): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
    const first = name.codePointAt(0);
    if (first === undefined) return locale;
    const head = String.fromCodePoint(first);
    return head.toLocaleUpperCase(locale) + name.slice(head.length);
  } catch {
    return locale;
  }
}
