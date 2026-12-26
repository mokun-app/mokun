/**
 * Writes the speaker notes of one slide of a deck page: the slide's
 * `[data-notes]` elements (the ones `readDeckSlideNotes` reads) become one
 * element whose lines are paragraphs, or none for empty text. Nothing outside
 * those elements changes.
 */

import { refuse } from "./design-error.js";
import type { DesignEditResult } from "./design-edits.js";
import {
  deckSlideElements,
  elementEnd,
  insideNotes,
  isNotes
} from "../tools/artifact/design-deck-notes.js";
import { allElements } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree } from "../utils/html-tree.js";

const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One `<p>` per non-blank line; empty without any. */
function paragraphs(notes: string): string {
  return notes
    .split(/\r\n|[\n\r]/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => `<p>${escapeText(line)}</p>`)
    .join("");
}

export function editDeckNotes(
  html: string,
  edit: { slide: number; notes: string }
): DesignEditResult {
  const root = parseHtmlTree(html);
  const slides = deckSlideElements(root);
  if (!allElements(root).some((el) => el.attrs.has("data-deck"))) return refuse("deck_not_found");
  const slide = Number.isInteger(edit.slide) ? slides[edit.slide] : undefined;
  if (!slide) return refuse("deck_slide_not_found");
  const owned = allElements(slide).filter(
    (el) => el !== slide && isNotes(el) && !insideNotes(el, slide)
  );
  const body = paragraphs(edit.notes);
  if (owned.length === 0) {
    if (body === "") return { ok: true, html };
    const at = slide.contentEnd;
    return {
      ok: true,
      html: `${html.slice(0, at)}<aside data-notes>${body}</aside>\n${html.slice(at)}`
    };
  }
  const [first, ...rest] = owned as [(typeof owned)[number], ...typeof owned];
  // Back to front so earlier offsets stay valid.
  const spans: Array<[number, number, string]> = rest.map((el) => [
    el.start,
    elementEnd(html, el),
    ""
  ]);
  spans.push(
    body === ""
      ? [first.start, elementEnd(html, first), ""]
      : [first.contentStart, first.contentEnd, body]
  );
  let out = html;
  for (const [from, to, text] of spans.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, from) + text + out.slice(to);
  }
  return { ok: true, html: out };
}
