import type en from "../public/_locales/en/messages.json";

export type MessageKey = keyof typeof en;

// Chrome picks the catalog of the browser's UI language and falls back to English per key.
export function t(key: MessageKey, ...substitutions: string[]): string {
  return chrome.i18n.getMessage(key, substitutions) || key;
}
