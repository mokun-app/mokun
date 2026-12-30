/**
 * Comments the user left on lines of a change, sent with the next message.
 * They become part of the message itself: they are the user's own words, and
 * the transcript, an edit of the message and a resumed turn then all have them.
 */

import { asScalarString, isRecord } from "../../utils/unknown-record.js";
import { truncate } from "../../utils/text-utils.js";

export interface CodeComment {
  /** As the change names the file. */
  path: string;
  line: number;
  /** The line's place in the change: `removed` lines are counted in the old file. */
  kind?: "added" | "removed" | "context";
  /** The commented line, so the comment still finds its place after the file moved on. */
  code?: string;
  text: string;
}

/** The commented line is quoted to be recognised, not to be read whole. @provenance design */
const QUOTED_CODE_CHARS = 200;

const SIGN: Record<NonNullable<CodeComment["kind"]>, string> = {
  added: "+ ",
  removed: "- ",
  context: "  "
};

export function parseCodeComments(value: unknown): CodeComment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): CodeComment[] => {
    if (!isRecord(entry)) return [];
    const path = asScalarString(entry.path).replace(/\s+/g, " ").trim();
    const text = asScalarString(entry.text).trim();
    const line = entry.line;
    if (!path || !text || typeof line !== "number" || !Number.isInteger(line) || line < 1)
      return [];
    const kind = entry.kind === "added" || entry.kind === "removed" ? entry.kind : "context";
    return [{ path, line, kind, code: asScalarString(entry.code), text }];
  });
}

function formatted({ path, line, kind = "context", code = "", text }: CodeComment): string {
  const quoted = truncate(code.trimEnd().split("\n", 1)[0] ?? "", QUOTED_CODE_CHARS, "…");
  return [`${path}:${line}`, ...(quoted.trim() ? [`> ${SIGN[kind]}${quoted}`] : []), text].join(
    "\n"
  );
}

/** `text` with the comments below it, in the order of the files and lines they sit on. */
export function withCodeComments(text: string, comments: readonly CodeComment[]): string {
  if (comments.length === 0) return text;
  const files = [...new Set(comments.map((comment) => comment.path))];
  const ordered = [...comments].sort(
    (a, b) => files.indexOf(a.path) - files.indexOf(b.path) || a.line - b.line
  );
  return [text.trimEnd(), ...ordered.map(formatted)].filter(Boolean).join("\n\n");
}
