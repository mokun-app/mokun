/**
 * The still-open note of a delivered answer as a card: the wire carries it
 * as data in the connection's language and takes its markdown out of the
 * text, so a client draws one card (never the note's text, never a raw status
 * or tool name). The stored text keeps the base-language note for history.
 */

import type { OpenWorkNote } from "../../contracts/notice-types.js";
import {
  renderLegacyOpenWorkNote,
  renderOpenWorkNote,
  unverifiedCheckOf
} from "./open-work-note.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../../utils/display-locale.js";
import { resolveRailTitle } from "./tool-rail-titles.js";
import type {
  OpenWorkStatusWord,
  OpenWorkWords
} from "../../display-catalog/harness-block-catalog-types.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";

/** One line of the card; `status` is the language-free tone key, `statusLabel` its words. */
export interface OpenWorkCardItem {
  status: string;
  statusLabel: string;
  text: string;
}

/** The card as it rides on an assistant message (`openWorkCard`). */
export interface OpenWorkCard {
  heading: string;
  items: OpenWorkCardItem[];
  /** The rest of the list, counted. */
  more?: string;
}

const NOTE_SEPARATOR = "\n\n---\n\n";

/** What an unverified item names: the tool's title when the check is a tool, else its own id. */
function checkLabel(locale: DisplayLocale, check: string): string {
  const key = resolveRailTitle(check, "running");
  return (key && renderStepPhrase(locale, { key })) ?? check;
}

function openWorkItemText(locale: DisplayLocale, item: OpenWorkNote["items"][number]): string {
  const check = unverifiedCheckOf(item);
  return check ? checkLabel(locale, check) : item.content;
}

export function openWorkCardOf(
  words: OpenWorkWords,
  locale: DisplayLocale,
  note: OpenWorkNote
): OpenWorkCard {
  return {
    heading: words.heading,
    items: note.items.map((item) => ({
      status: item.status,
      statusLabel: Object.hasOwn(words.status, item.status)
        ? words.status[item.status as OpenWorkStatusWord]
        : item.status,
      text: openWorkItemText(locale, item)
    })),
    ...(note.more > 0 ? { more: words.more(note.more) } : {})
  };
}

/** `text` without `note`'s base rendering (and the rule above it), or undefined when it is not in `text`. */
export function stripOpenWorkNote(text: string, note: OpenWorkNote): string | undefined {
  for (const base of [renderOpenWorkNote(note), renderLegacyOpenWorkNote(note)]) {
    const at = text.indexOf(base);
    if (at < 0) continue;
    const before = text.slice(0, at);
    const after = text.slice(at + base.length);
    const answer =
      after.trim() === "" && before.endsWith(NOTE_SEPARATOR)
        ? before.slice(0, -NOTE_SEPARATOR.length)
        : before;
    return (answer + after).trim();
  }
  return undefined;
}

/** The catalog language a wire locale string reads. */
export function cardLocaleOf(locale: string): DisplayLocale {
  return isDisplayLocale(locale) ? locale : BASE_DISPLAY_LOCALE;
}
