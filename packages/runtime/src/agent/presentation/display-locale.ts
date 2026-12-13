/**
 * The UI language a client renders its own chrome in
 * (`contracts/ui-locale.json`). Display text on the wire — step
 * labels, notices, stop lines — is resolved for that language by the runtime
 * from one catalog; clients keep no label tables. A client sends the language
 * of the chrome it actually draws, not the OS language, so runtime text never
 * mixes into a differently-languaged UI. Model-facing text stays English.
 */

import { languageTableKey } from "../../utils/language-tags.js";

/** HTTP / WebSocket-upgrade header carrying the client's UI language (BCP-47). */
export const UI_LOCALE_HEADER = "x-mokun-ui-locale";

/** The catalog's base language: what a client without a (known) UI language gets, byte for byte. */
export const BASE_DISPLAY_LOCALE = "en" as const;

/** Languages the runtime display catalog carries. A language is added by its catalog rows, never per client. */
export const DISPLAY_LOCALES = [BASE_DISPLAY_LOCALE, "de", "es", "fr", "zh-Hans", "ja"] as const;

export type DisplayLocale = (typeof DISPLAY_LOCALES)[number];

export function isDisplayLocale(value: string): value is DisplayLocale {
  return (DISPLAY_LOCALES as readonly string[]).includes(value);
}

/** Base-language keys `languageTableKey` checks; Chinese it decides itself (`zh` = Simplified). */
const DISPLAY_LOCALE_ROWS: Readonly<Record<string, true>> = Object.fromEntries(
  DISPLAY_LOCALES.map((locale) => [locale, true as const])
);

/** A well-formed BCP-47 language tag (`de`, `de-DE`, `zh-Hant-TW`, `pt_BR`). */
const LANGUAGE_TAG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * The catalog language for a client's UI language header: its table key when
 * the catalog carries that language, else the base. Absent or malformed input
 * is the base — old clients keep today's English bytes. Simplified Chinese
 * (`zh-Hans`, `zh-CN`, `zh-SG`, bare `zh`) reads `zh-Hans`; Traditional
 * (`zh-Hant`, `zh-TW`, `zh-HK`, `zh-MO`) is not catalogued and reads the base.
 */
export function resolveDisplayLocale(raw: unknown): DisplayLocale {
  const value: unknown = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return BASE_DISPLAY_LOCALE;
  const tag = value.trim().replace(/_/g, "-");
  if (!LANGUAGE_TAG_RE.test(tag)) return BASE_DISPLAY_LOCALE;
  const key = languageTableKey(tag, DISPLAY_LOCALE_ROWS);
  const locale = key === "zh" ? "zh-Hans" : key;
  return locale && isDisplayLocale(locale) ? locale : BASE_DISPLAY_LOCALE;
}
