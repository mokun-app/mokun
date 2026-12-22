/**
 * A tool call's own wire markup inside a string argument. A model that closes
 * an element early (`</parameter>` mid-value) leaves the rest of its block
 * (`</function>`, the next `<parameter=…>` and that parameter's value) to the
 * server, which may keep all of it inside the string; the value would then be
 * written to a file with the markup in it.
 *
 * Structure decides, not wording: a value is cut when its END is a run of
 * dialect delimiters (from the dialect registry) that starts with a closer and
 * holds nothing but whitespace, further delimiters and the short bare value
 * line an opener may carry. Delimiters inside prose or code that go on after
 * them (a file documenting the call format) never end the value that way.
 */

import { allCallMarkup } from "../dialect/dialect-registry.js";
import { isRecord } from "../../utils/unknown-record.js";
import { trimEnds } from "../../utils/char-trim.js";

/** Normalization note: a string argument ends in a call block's delimiters. */
export const LEAKED_CALL_MARKUP_NOTE = "leaked_call_markup:";

/** @provenance design: the bare value an opener carries before the cut is a word or a line, never a paragraph. */
const MAX_VALUE_LINE = 120;
/** @provenance design: a cut block leaks a handful of elements; more is a document quoting the format. */
const MAX_LEAKED_DELIMITERS = 8;

interface Delimiter {
  index: number;
  end: number;
  closer: boolean;
  text: string;
}

function delimiterPattern(): RegExp {
  const { closers, openers } = allCallMarkup();
  const escaped = closers.map((closer) => closer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(
    [
      ...escaped.map((source) => `(?<c>${source})`),
      ...openers.map((o) => `(?<o>${o.source})`)
    ].join("|"),
    "g"
  );
}

function delimitersIn(text: string): Delimiter[] {
  const found: Delimiter[] = [];
  for (const match of text.matchAll(delimiterPattern())) {
    found.push({
      index: match.index,
      end: match.index + match[0].length,
      closer: match.groups?.c !== undefined,
      text: match[0]
    });
  }
  return found;
}

/** The gap before the next delimiter: blank, or (after an opener) one short bare value line. */
function gapAllowed(gap: string, afterOpener: boolean): boolean {
  const trimmed = gap.trim();
  if (trimmed === "") return true;
  return afterOpener && !trimmed.includes("\n") && trimmed.length <= MAX_VALUE_LINE;
}

/** Where the leaked markup starts in `text`, with its first token, or undefined. */
export function leakedCallMarkupAt(text: string): { index: number; token: string } | undefined {
  if (!text.includes("<")) return undefined;
  const found = delimitersIn(text);
  for (
    let start = Math.max(0, found.length - MAX_LEAKED_DELIMITERS);
    start < found.length;
    start += 1
  ) {
    const head = found[start]!;
    if (!head.closer) continue;
    const runs = found.slice(start).every((delimiter, at, run) => {
      const next = run[at + 1];
      return gapAllowed(
        text.slice(delimiter.end, next ? next.index : text.length),
        !delimiter.closer
      );
    });
    if (runs) return { index: head.index, token: head.text };
  }
  return undefined;
}

/** Pointers (`/content/`) of every string argument, at any depth, that ends in leaked call markup. */
export function leakedCallMarkupNotes(value: unknown, pointer = "/"): string[] {
  if (typeof value === "string")
    return leakedCallMarkupAt(value) ? [`${LEAKED_CALL_MARKUP_NOTE}${pointer}`] : [];
  if (Array.isArray(value))
    return value.flatMap((item, index) => leakedCallMarkupNotes(item, `${pointer}${index}/`));
  if (isRecord(value))
    return Object.entries(value).flatMap(([key, item]) =>
      leakedCallMarkupNotes(item, `${pointer}${key}/`)
    );
  return [];
}

/** Argument paths (`ops/0/content`) whose value ends in leaked call markup, from the notes. */
export function leakedCallMarkupArguments(normalizations: readonly string[]): string[] {
  return normalizations
    .filter((note) => note.startsWith(LEAKED_CALL_MARKUP_NOTE))
    .map((note) => trimEnds(note.slice(LEAKED_CALL_MARKUP_NOTE.length), "/"));
}
