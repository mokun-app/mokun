/**
 * Text cut off at a straight quote. A model that closes a typographic
 * quotation with an ASCII `"` — `Blatt „Übersicht" maßgeblich` — ends the JSON
 * string right there; a tool grammar then forces the next key, and everything
 * after the quote is gone while the arguments stay valid JSON. The call would
 * run with half a sentence. The trace is
 * language-neutral: a value that ENDS inside an opened quotation — an opening
 * mark (low-9 „, CJK 「『, guillemets, English “ when no „ is used) with a few
 * words after it and no closing mark.
 */

import { isRecord } from "../../utils/unknown-record.js";
import { trimEnds } from "../../utils/char-trim.js";

/** Normalization note: a string argument ends inside an opened quotation. */
export const TRUNCATED_QUOTE_NOTE = "truncated_quote:";

/** The quoted words after the opening mark — a cut lands right after them. */
const QUOTED_TAIL = /^[^\n"„“”«»「」『』]{1,60}$/;

function opensAtEnd(text: string, open: string, close: string): boolean {
  const at = text.lastIndexOf(open);
  return at >= 0 && QUOTED_TAIL.test(text.slice(at + 1)) && !text.slice(at + 1).includes(close);
}

/** True when `text` ends inside a quotation whose closing mark never came. */
export function endsInOpenQuotation(text: string): boolean {
  const trimmed = text.trimEnd();
  if (opensAtEnd(trimmed, "„", "“") && !trimmed.slice(trimmed.lastIndexOf("„")).includes("”"))
    return true;
  // English “…”: in German text “ is the CLOSING mark, so only without „.
  if (!trimmed.includes("„") && opensAtEnd(trimmed, "“", "”")) return true;
  if (opensAtEnd(trimmed, "「", "」") || opensAtEnd(trimmed, "『", "』")) return true;
  // Guillemets open either way («…» / »…«): an unpaired one that the text ends after.
  const guillemets = [...trimmed].filter((ch) => ch === "«" || ch === "»");
  if (guillemets.length % 2 === 1) {
    const last = guillemets[guillemets.length - 1]!;
    return QUOTED_TAIL.test(trimmed.slice(trimmed.lastIndexOf(last) + 1));
  }
  return false;
}

/** Pointers (`/ops/0/find/`) of every string argument, at any depth, that ends inside an open quotation. */
export function truncatedQuoteNotes(value: unknown, pointer = "/"): string[] {
  if (typeof value === "string")
    return endsInOpenQuotation(value) ? [`${TRUNCATED_QUOTE_NOTE}${pointer}`] : [];
  if (Array.isArray(value))
    return value.flatMap((item, index) => truncatedQuoteNotes(item, `${pointer}${index}/`));
  if (isRecord(value))
    return Object.entries(value).flatMap(([key, item]) =>
      truncatedQuoteNotes(item, `${pointer}${key}/`)
    );
  return [];
}

/** Argument paths a quote cut off (`ops/0/find`), from the notes. */
export function truncatedQuoteArguments(normalizations: readonly string[]): string[] {
  return normalizations
    .filter((note) => note.startsWith(TRUNCATED_QUOTE_NOTE))
    .map((note) => trimEnds(note.slice(TRUNCATED_QUOTE_NOTE.length), "/"));
}
