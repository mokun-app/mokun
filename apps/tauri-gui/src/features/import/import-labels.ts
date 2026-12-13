/** How the import flow names things: an assistant, a set of counts, a month. */

import type { ImportApp } from "../../domain/import-preview.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

const APP_NAMES: Readonly<Record<Exclude<ImportApp, "other">, string>> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  copilot: "Copilot",
  "open-webui": "Open WebUI",
  librechat: "LibreChat",
  lmstudio: "LM Studio"
};

export function importAppName(app: ImportApp): string {
  return app === "other" ? uiText("importAssistants.otherApp") : APP_NAMES[app];
}

/** A list in the UI language: "a, b and c" (English reads without the serial comma). */
export function listOf(items: readonly string[]): string {
  const locale = activeUiLocale === "en" ? "en-GB" : activeUiLocale;
  return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(items);
}

export interface BroughtCounts {
  profile: boolean;
  memories: number;
  projects: number;
  chats: number;
}

/** "Profile, 5 memories and 3 projects": only what is there. */
export function countsLabel(counts: BroughtCounts): string {
  const parts: string[] = [];
  if (counts.profile) parts.push(uiText("importAssistants.counts.profile"));
  if (counts.memories > 0) {
    parts.push(uiText("importAssistants.counts.memories", { count: counts.memories }));
  }
  if (counts.projects > 0) {
    parts.push(uiText("importAssistants.counts.projects", { count: counts.projects }));
  }
  if (counts.chats > 0) {
    parts.push(uiText("importAssistants.counts.chats", { count: counts.chats }));
  }
  return listOf(parts);
}

/** A date as month and year in the UI language; an unreadable one is shown as written. */
export function monthYear(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  return new Intl.DateTimeFormat(activeUiLocale, { month: "long", year: "numeric" }).format(time);
}

/** The answer language of a style proposal in its own name ("de" → "German"). */
export function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([activeUiLocale], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
