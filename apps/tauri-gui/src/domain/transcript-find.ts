/**
 * In-thread find: message ids whose visible user/assistant text contains the
 * query (case-insensitive). Tool/system/control rows never match, and an empty
 * query has no hits. An answer's link destinations are not visible text. Port of Swift `Chat/TranscriptFind.swift`.
 */

import { pullRequestNewsText } from "./pull-request-news.js";
import { isUserVisible, readChatMessage } from "./presentation.js";

/** Cap on older-page fetches while hunting for a find match (Swift: 20). */
export const FIND_EXPAND_MAX_PAGES = 20;

/** `[label](url)` as written by the runtime for sources and files. */
const MARKDOWN_LINK = /\[([^\]\n]*)\]\((?:<[^<>\n]*>|[^()\s]*)\)/g;

export function findMatchMessageIds(messages: readonly unknown[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [];
  const ids: string[] = [];
  for (const raw of messages) {
    const message = readChatMessage(raw);
    if (!message || !isUserVisible(message)) continue;
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (message.text.length === 0) continue;
    // A news row draws its items, not the request the runtime wrote around them.
    const written = message.pullRequestNews
      ? pullRequestNewsText(message.pullRequestNews)
      : message.text;
    const shown = message.role === "assistant" ? written.replace(MARKDOWN_LINK, "$1") : written;
    if (shown.toLowerCase().includes(needle)) ids.push(message.id);
  }
  return ids;
}

/** Every place `text` holds `needle`, whatever the case, as `[start, end)` offsets. */
export function findRanges(text: string, needle: string): Array<[number, number]> {
  const wanted = needle.toLowerCase();
  const shown = text.toLowerCase();
  // Lowercasing can lengthen a text (İ); its offsets would then point beside the words.
  if (wanted.length === 0 || shown.length !== text.length) return [];
  const ranges: Array<[number, number]> = [];
  for (let at = shown.indexOf(wanted); at !== -1; at = shown.indexOf(wanted, at + wanted.length)) {
    ranges.push([at, at + wanted.length]);
  }
  return ranges;
}

/** Advance a match index by one step, wrapping within `count`. */
export function stepMatchIndex(index: number, count: number, direction: 1 | -1): number {
  if (count <= 0) return 0;
  return (index + direction + count) % count;
}

/**
 * Whether find should page older transcript history (Swift
 * `expandFindIntoOlderPages` gate). Empty query never expands.
 */
export function shouldExpandFindIntoOlderPages(input: {
  findPresented: boolean;
  query: string;
  matchCount: number;
  olderAvailable: boolean;
  pagesLoaded: number;
}): boolean {
  if (!input.findPresented) return false;
  if (input.query.trim().length === 0) return false;
  if (input.matchCount > 0) return false;
  if (!input.olderAvailable) return false;
  return input.pagesLoaded < FIND_EXPAND_MAX_PAGES;
}
