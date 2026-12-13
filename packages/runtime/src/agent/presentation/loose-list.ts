/**
 * The one tolerant reader of list arguments for the presentation cards
 * (follow-up chips, place card): local models send an array, a JSON-stringified
 * array, or one item per line.
 */

import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function looseList(value: unknown, site: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return value && typeof value === "object" ? [value] : [];
  const text = value.trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
    } catch (error) {
      noteSuppressedError(site, error, "probe");
    }
  }
  return text.split(/\r?\n/u);
}

/** One line of text: whitespace runs flattened, trimmed, cut at `max` without splitting a grapheme. */
export function oneLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/gu, " ").trim();
  return text.slice(0, graphemeCutIndex(text, max)).trimEnd();
}
