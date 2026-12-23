/**
 * The app's chrome strings, in the launch's UI language (`ui-locales.ts`).
 * One i18next instance, initialized synchronously at import so any module —
 * component or pure presenter — can read a string. Runtime display text
 * (step labels, notices, stop lines) never goes through here: the runtime
 * sends it already in this language (`contracts/ui-locale.json`).
 */

import i18next from "i18next";
import { UI_CATALOGS } from "./catalogs/index.js";
import {
  BASE_UI_LOCALE,
  UI_CATALOG_LOCALES,
  launchLanguages,
  preferredLanguages,
  readUiLanguageChoice,
  resolveUiLocale,
  type UiCatalogLocale,
  type UiLanguageChoice
} from "./ui-locales.js";

/**
 * Dev-server preview of an unshipped catalog (`?uiLocale=de`), for layout
 * checks before a language ships. Never in a build: `import.meta.env.DEV`.
 */
function devPreviewLocale(): string | undefined {
  if (!import.meta.env?.DEV) return undefined;
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
  return new URLSearchParams(search).get("uiLocale") ?? undefined;
}

const previewLocale = devPreviewLocale();

/** The Settings pick this launch started with (a new pick applies at the next launch). */
export const launchUiLanguageChoice: UiLanguageChoice =
  import.meta.env?.MODE === "test" ? "system" : readUiLanguageChoice();

/**
 * The language this launch draws its chrome in — also sent to the runtime.
 * Tests always render the base language, whatever the machine's language;
 * the other catalogs are pinned by `catalogs.test.ts`.
 */
export const activeUiLocale: UiCatalogLocale =
  import.meta.env?.MODE === "test"
    ? BASE_UI_LOCALE
    : previewLocale
      ? resolveUiLocale([previewLocale], UI_CATALOG_LOCALES)
      : resolveUiLocale(launchLanguages(launchUiLanguageChoice, preferredLanguages()));

const CJK_LETTER = /[\u3041-\u3096\u30a1-\u30fa\u30fc\u4e00-\u9fff]/;

/**
 * In Japanese and Chinese, `{{device}}` ends in Latin on Windows/Mac ("この PC",
 * "这台 Mac") and in CJK on Linux ("このコンピュータ", "这台电脑"). Insert the
 * half-width CJK–Latin space when the interpolated device ends in Latin before
 * kana/kanji, so templates need not branch by OS.
 */
export function spaceCjkDeviceBoundary(text: string, device: string): string {
  if (!device || !/[A-Za-z0-9]$/.test(device)) return text;
  let out = "";
  let from = 0;
  for (;;) {
    const at = text.indexOf(device, from);
    if (at < 0) return out + text.slice(from);
    const end = at + device.length;
    const next = text[end];
    out += text.slice(from, end);
    if (next && CJK_LETTER.test(next)) out += " ";
    from = end;
  }
}

const instance = i18next.createInstance();
instance.use({
  type: "postProcessor",
  name: "cjkDeviceSpace",
  process(value: string) {
    if (activeUiLocale !== "ja" && activeUiLocale !== "zh-Hans") return value;
    const device = instance.options.interpolation?.defaultVariables?.device;
    return typeof device === "string" ? spaceCjkDeviceBoundary(value, device) : value;
  }
});
void instance.init({
  lng: activeUiLocale,
  // Completeness is pinned by test; a slip still shows English, never a key.
  fallbackLng: BASE_UI_LOCALE,
  resources: Object.fromEntries(
    Object.entries(UI_CATALOGS).map(([locale, catalog]) => [locale, { translation: catalog }])
  ),
  initAsync: false,
  postProcess: ["cjkDeviceSpace"],
  // React escapes text itself; catalogs never carry markup.
  // `{{device}}` falls back to the current platform's "this PC / this Mac /
  // this computer" (`setUiDevice`), so a string needs no caller to pass it.
  interpolation: { escapeValue: false, defaultVariables: { device: "" } },
  returnNull: false
});

/** A chrome string by key (typed against the base catalog, `i18next.d.ts`). */
export const uiText = instance.t.bind(instance);

/**
 * `{{device}}` before the native capability report names the platform
 * (`setUiPlatform` → `setUiDevice`), so text built early already reads "this PC"
 * on Windows. Tests render the Mac wording.
 */
function seedDeviceKey():
  | "app.domain.platform.deviceWindows"
  | "app.domain.platform.deviceMac"
  | "app.domain.platform.deviceLinux" {
  if (import.meta.env?.MODE === "test") return "app.domain.platform.deviceMac";
  const agent = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? "";
  if (/windows/i.test(agent)) return "app.domain.platform.deviceWindows";
  return /mac/i.test(agent) ? "app.domain.platform.deviceMac" : "app.domain.platform.deviceLinux";
}

/** The platform's word for this machine; every string with `{{device}}` follows it. */
export function setUiDevice(device: string): void {
  const defaults = instance.options.interpolation?.defaultVariables;
  if (defaults) defaults.device = device;
}

setUiDevice(instance.t(seedDeviceKey()));
