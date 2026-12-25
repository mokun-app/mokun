/**
 * A narrow edit (`patch_artifact` replacements, `workspace_replace` old / new
 * strings) applied to a page as far as its arguments have streamed, so the
 * draft shows the change before the call lands. Pure: the page text comes in,
 * the edited text goes out; the tool's own write stays the only write.
 *
 * An edit applies only on evidence: its `old` text must be complete (another
 * key already follows it) and occur exactly once (`replace_all`: at least once)
 * in the text the earlier edits left. A miss makes the call fail atomically,
 * so the draft withdraws instead of guessing.
 */

import { parseJsonLenient } from "../agent/dialect/json-repair.js";
import { replaceLiteral } from "../utils/literal-string.js";
import { isRecord } from "../utils/unknown-record.js";
import { repairPartialHtml } from "./design-draft-html.js";
import { trimTrailing } from "../utils/char-trim.js";

/** One edit as far as it has streamed. */
export interface StreamedEdit {
  old: string;
  /** The replacement streamed so far (empty until it starts). */
  next: string;
  /** `old` is closed: a later key or edit has started. */
  oldComplete: boolean;
  /** `next` is closed: a later key or edit has started. */
  nextComplete: boolean;
  replaceAll: boolean;
}

export type StreamedEditResult =
  | { status: "applied"; content: string }
  /** No edit can be shown yet (nothing complete, or the first replacement has not started). */
  | { status: "pending" }
  /** A complete `old` is missing or ambiguous: the call will fail, nothing is shown. */
  | { status: "unmatched" };

/**
 * The edits of possibly unfinished tool arguments that belong to one page:
 * `replacements[]` (`patch_artifact`), `edits[]` or a bare edit object, or the
 * flat `old_string` / `new_string` pair (`workspace_replace`). `isThisPage`
 * decides on an edit's own `path`, else the call's. Key order is the stream
 * order: a key is closed once another key follows it.
 */
export function streamedEditsOf(
  args: Record<string, unknown>,
  isThisPage: (rawPath: string) => boolean
): StreamedEdit[] {
  const listed = args.replacements ?? args.edits;
  const rows: unknown[] = Array.isArray(listed)
    ? listed
    : isRecord(listed)
      ? [listed]
      : typeof args.old_string === "string"
        ? [args]
        : [];
  const edits: StreamedEdit[] = [];
  rows.forEach((row, index) => {
    if (!isRecord(row) || typeof row.old_string !== "string") return;
    const rawPath = typeof row.path === "string" ? row.path : args.path;
    if (typeof rawPath !== "string" || !isThisPage(rawPath)) return;
    const keys = Object.keys(row);
    const later = index < rows.length - 1;
    edits.push({
      old: row.old_string,
      next: typeof row.new_string === "string" ? row.new_string : "",
      oldComplete: later || keys.at(-1) !== "old_string",
      nextComplete: later || (keys.includes("new_string") && keys.at(-1) !== "new_string"),
      replaceAll: row.replace_all === true
    });
  });
  return edits;
}

/** The arguments without an escape the stream has started but not finished (a lone trailing backslash). */
function withoutDanglingEscape(rawArgs: string): string {
  const trailing = rawArgs.length - trimTrailing(rawArgs, "\\").length;
  return trailing % 2 === 1 ? rawArgs.slice(0, -1) : rawArgs;
}

/** Possibly unfinished write arguments as an object; null until they parse. */
export function streamedArguments(rawArgs: string): Record<string, unknown> | null {
  const parsed = parseJsonLenient(withoutDanglingEscape(rawArgs), {
    extractFromProse: false,
    expectRoot: "object"
  });
  return parsed.ok ? (parsed.value as Record<string, unknown>) : null;
}

const SCRIPT_ELEMENT = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;

/** Whether any occurrence of `old` overlaps a `<script>` element: half a program must never run. */
function touchesScript(content: string, old: string): boolean {
  const ranges = [...content.matchAll(SCRIPT_ELEMENT)].map(
    (match) => [match.index, match.index + match[0].length] as const
  );
  if (ranges.length === 0) return false;
  for (let at = content.indexOf(old); at >= 0; at = content.indexOf(old, at + old.length)) {
    if (ranges.some(([start, end]) => at < end && at + old.length > start)) return true;
  }
  return false;
}

function occurrences(content: string, old: string): number {
  return content.split(old).length - 1;
}

/**
 * `base` with the streamed edits applied in order. The replacement still
 * streaming is repaired as a fragment (a cut-off tag is trimmed) and waits
 * until it has started; one inside a script waits until it is complete.
 */
export function applyStreamedEdits(
  base: string,
  edits: readonly StreamedEdit[]
): StreamedEditResult {
  let content = base;
  let applied = 0;
  for (const edit of edits) {
    if (!edit.oldComplete || edit.old === "") break;
    const count = occurrences(content, edit.old);
    if (count === 0 || (count > 1 && !edit.replaceAll)) return { status: "unmatched" };
    const next = edit.nextComplete ? edit.next : repairPartialHtml(edit.next);
    if (!edit.nextComplete && (next === "" || touchesScript(content, edit.old))) break;
    content = replaceLiteral(content, edit.old, next, edit.replaceAll);
    applied++;
  }
  return applied > 0 ? { status: "applied", content } : { status: "pending" };
}
