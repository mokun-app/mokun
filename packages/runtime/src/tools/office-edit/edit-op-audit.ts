/** What an `edit_document` op did not use: unread keys, and typed footnote markers written into running text. */

import { hasTypedNoteMarker } from "../office-qa-typed-notes.js";
import type { Raw } from "./edit-document-types.js";
import { FIND_KEYS } from "./edit-op-args.js";

/**
 * An op whose keys are recorded as its handler reads them. Keys never read
 * were not applied (`{op:"append_section", heading, footnote}` would lose
 * every note and report ok). Tracking reads keeps the op handlers the one key
 * table (aliases included).
 */
export function trackOpReads(op: Raw): { op: Raw; unread: () => string[] } {
  const read = new Set<string>(["op", "type", "action"]);
  const mark = (key: string | symbol) => {
    if (typeof key === "string") read.add(key);
  };
  const proxy = new Proxy(op, {
    get(target, key, receiver) {
      mark(key);
      return Reflect.get(target, key, receiver) as unknown;
    },
    has(target, key) {
      mark(key);
      return Reflect.has(target, key);
    },
    ownKeys(target) {
      const keys = Reflect.ownKeys(target);
      keys.forEach(mark);
      return keys;
    }
  });
  const carries = (value: unknown) =>
    value !== undefined &&
    value !== null &&
    value !== "" &&
    !(Array.isArray(value) && value.length === 0);
  return {
    op: proxy,
    unread: () => Object.keys(op).filter((key) => !read.has(key) && carries(op[key]))
  };
}

/** How this tool makes a real Word footnote — said when an edit types a note or sends a footnote an op does not take. */
export const WORD_FOOTNOTE_OPS =
  'Real Word footnotes: {op:"add_footnote", after:"<phrase in the text>", text:"<note>"} (Word numbers it); {op:"set_footnote", note:<n>, text} rewrites note [^n]; append_section paragraphs take {text, footnote}.';

/** Ops whose text lands among the notes, not in running text. */
export const FOOTNOTE_OPS = new Set<string>(["add_footnote", "set_footnote", "remove_footnote"]);

/** Op keys whose text is not running text the op writes: what to find / anchor on, and note text. */
const NOT_RUNNING_TEXT_KEYS = new Set<string>([
  ...FIND_KEYS,
  "on",
  "after",
  "anchor",
  "footnote",
  "footnotes"
]);

/** Whether an op writes a typed note marker ("[1]", "¹", "[^1]", "[^1]: …") into running text. */
export function writesTypedNoteMarker(value: unknown, key = ""): boolean {
  if (NOT_RUNNING_TEXT_KEYS.has(key)) return false;
  if (typeof value === "string") return hasTypedNoteMarker(value);
  if (Array.isArray(value)) return value.some((entry) => writesTypedNoteMarker(entry));
  if (value && typeof value === "object")
    return Object.entries(value).some(([k, v]) => writesTypedNoteMarker(v, k));
  return false;
}
