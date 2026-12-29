/**
 * Write-scope evidence for a refine request that carries a selection of a page:
 * "make this bolder" is a change of the picked elements (`selectionScope`), so
 * after the turn wrote the page, everything outside their spans in the page
 * file should still be what it was. The comparison is the page before the
 * submit (the checkpoint plane's pre-image) against the page now, as hunks of
 * markup tokens; a hunk reaching outside the spans — a whole-page rewrite is
 * one hunk — is reported into history once and traced. Report only: nothing is
 * blocked or reverted, because a narrow edit sometimes does need a rule outside
 * the selection.
 *
 * The selection is the structured fact the request processor stored on the
 * reference chip (`StoreAttachmentReference.selectors`), never the user's words.
 */

import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { StoreAttachmentReference } from "../attachments/attachment-types.js";
import { diffHunks } from "../tools/workspace-write/diff.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { selectionRanges } from "./design-selection-context.js";
import { pickerSelectorOf } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";

/** The elements of one page file a request named, whole selection. */
export interface DesignSelection {
  pageAbs: string;
  selectors: string[];
}

/**
 * Selections of page files carried by the references of one submit, one per
 * page: several references to the same page (one per comment pin, or picks
 * attached one by one) are one selection, their selectors joined in order.
 * Other references name no page file or a capped selection.
 */
export function designSelectionsOf(
  references: Iterable<StoreAttachmentReference | undefined>
): DesignSelection[] {
  const byPage = new Map<string, DesignSelection>();
  for (const reference of references) {
    if (!reference?.selectors?.length || !reference.url.startsWith("file:")) continue;
    let pageAbs: string;
    try {
      pageAbs = fileURLToPath(reference.url);
    } catch (error) {
      noteSuppressedError("design-selection-write-scope.url", error, "probe");
      continue;
    }
    const selection = byPage.get(pageAbs) ?? { pageAbs, selectors: [] };
    for (const selector of reference.selectors) {
      if (!selection.selectors.includes(selector)) selection.selectors.push(selector);
    }
    byPage.set(pageAbs, selection);
  }
  return [...byPage.values()];
}

/** Markup split into tags, comments and text runs: a partition of the string, so token offsets are source offsets. */
const MARKUP_TOKEN = /<!--[\s\S]*?-->|<[^>]*>|[^<]+|</g;

function markupTokens(html: string): { tokens: string[]; offsets: number[] } {
  const tokens = html.match(MARKUP_TOKEN) ?? [];
  const offsets: number[] = [];
  let at = 0;
  for (const token of tokens) {
    offsets.push(at);
    at += token.length;
  }
  offsets.push(at);
  return { tokens, offsets };
}

/** One change that reaches outside the selection, located by the innermost element of the earlier page that held it. */
export interface OutsideChange {
  where: string;
  /** Characters the change replaced or added. */
  chars: number;
}

export type SelectionWriteScope =
  | { kind: "unlocated" }
  | { kind: "inside" }
  | {
      kind: "outside";
      changes: OutsideChange[];
      /** Characters changed outside the selection. */
      changedChars: number;
      /** Characters of the earlier page outside the selection. */
      outsideChars: number;
    };

function outsideSpans(
  start: number,
  end: number,
  ranges: ReadonlyArray<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  let at = start;
  for (const range of ranges) {
    if (range.end <= at) continue;
    if (range.start >= end) break;
    if (range.start > at) spans.push({ start: at, end: range.start });
    at = Math.max(at, range.end);
  }
  if (at < end) spans.push({ start: at, end });
  return spans;
}

function innermostElementAt(root: HtmlElement, pos: number): HtmlElement {
  let current = root;
  for (;;) {
    const next = current.children.find(
      (child): child is HtmlElement =>
        child.kind === "element" &&
        child.contentEnd >= child.contentStart &&
        child.start <= pos &&
        pos <= child.contentEnd
    );
    if (!next) return current;
    current = next;
  }
}

/**
 * Whether the page now differs from the page before only inside the selected
 * elements' spans. An insertion on a span's edge counts as inside (wrapping or
 * appending to the selection); anything else touching the text between spans,
 * or before or after them, is an outside change.
 */
export function selectionWriteScope(
  before: string,
  after: string,
  selectors: readonly string[]
): SelectionWriteScope {
  const ranges = selectionRanges(before, selectors);
  if (!ranges) return { kind: "unlocated" };
  const old = markupTokens(before);
  const next = markupTokens(after);
  const tree = parseHtmlTree(before);
  const changes: OutsideChange[] = [];
  let changedChars = 0;
  for (const hunk of diffHunks(old.tokens, next.tokens)) {
    const start = old.offsets[hunk.oldStart]!;
    const end = old.offsets[hunk.oldEnd]!;
    const added = next.offsets[hunk.newEnd]! - next.offsets[hunk.newStart]!;
    const spans =
      end > start
        ? outsideSpans(start, end, ranges)
        : ranges.some((range) => range.start <= start && start <= range.end)
          ? []
          : [{ start, end }];
    if (spans.length === 0) continue;
    const element = innermostElementAt(tree, spans[0]!.start);
    const chars = Math.max(
      spans.reduce((sum, span) => sum + span.end - span.start, 0),
      added
    );
    changedChars += chars;
    changes.push({
      where: element === tree ? "the top of the page file" : pickerSelectorOf(tree, element),
      chars
    });
  }
  if (changes.length === 0) return { kind: "inside" };
  const selected = ranges.reduce((sum, range) => sum + range.end - range.start, 0);
  return { kind: "outside", changes, changedChars, outsideChars: before.length - selected };
}

/** Places named in the notice; the rest is counted. @provenance cap */
const LISTED_PLACES = 5;

function noticeFor(
  subject: string,
  selection: DesignSelection,
  scope: SelectionWriteScope
): string {
  if (scope.kind !== "outside") return "";
  const places = [...new Set(scope.changes.map((change) => change.where))];
  const listed = places.slice(0, LISTED_PLACES).map((place) => `\`${place}\``);
  const more = places.length - listed.length;
  const share = Math.min(
    100,
    Math.round((100 * scope.changedChars) / Math.max(1, scope.outsideChars))
  );
  return (
    `[PAGE CHECK] The user picked ${selection.selectors.length === 1 ? "an element" : `${selection.selectors.length} elements`} of ${subject} ` +
    `(${selection.selectors.map((selector) => `\`${selector}\``).join(", ")}) and asked for a change of the selection only. ` +
    `Your write also changed the page outside it, about ${share}% of the rest of the file, at ${listed.join(", ")}${more > 0 ? ` and ${more} more` : ""}. ` +
    "A narrow edit of just the selected markup leaves the rest byte-identical; " +
    "if the request really needed a change elsewhere (a shared rule, a new element), say so in the answer. This check does not block anything."
  );
}

export function sameFile(left: string, right: string): boolean {
  const real = (file: string): string => {
    try {
      return realpathSync.native(file);
    } catch (error) {
      noteSuppressedError("design-selection-write-scope.realpath", error, "probe");
      return path.resolve(file);
    }
  };
  return path.resolve(left) === path.resolve(right) || real(left) === real(right);
}

const reportedByRun = new WeakMap<object, Set<string>>();

/**
 * After a write batch: for each page written whose selection this submit
 * carried, compare it with its pre-image. `readPreImage` is the checkpoint
 * plane's text of the file before the submit's first change (null: none).
 */
export function runSelectionWriteScopeCheck(input: {
  workspaceRoot: string;
  writes: ReadonlyArray<{ path: string }>;
  selections: readonly DesignSelection[];
  readPreImage: ((abs: string) => string | null) | undefined;
  /** Scopes the "reported once" memory (the loop context). */
  runKey: object;
  report: (message: string) => void;
  onChecked: (
    subject: string,
    outcome: "clean" | "findings" | "unavailable",
    findings: number
  ) => void;
}): void {
  if (input.selections.length === 0) return;
  const reported = reportedByRun.get(input.runKey) ?? new Set<string>();
  reportedByRun.set(input.runKey, reported);
  const pages = new Set(
    input.writes
      .filter((write) => /\.html?$/i.test(write.path))
      .map((write) => path.resolve(input.workspaceRoot, write.path))
  );
  for (const abs of pages) {
    const selection = input.selections.find((entry) => sameFile(entry.pageAbs, abs));
    if (!selection || reported.has(abs)) continue;
    const subject = path.relative(input.workspaceRoot, abs).split(path.sep).join("/");
    const scope = scopeOfWrite(abs, selection, input.readPreImage);
    if (scope.kind === "unlocated") {
      input.onChecked(subject, "unavailable", 0);
    } else if (scope.kind === "inside") {
      input.onChecked(subject, "clean", 0);
    } else {
      reported.add(abs);
      input.onChecked(subject, "findings", scope.changes.length);
      input.report(noticeFor(subject, selection, scope));
    }
  }
}

function scopeOfWrite(
  abs: string,
  selection: DesignSelection,
  readPreImage: ((abs: string) => string | null) | undefined
): SelectionWriteScope {
  const before = readPreImage?.(abs) ?? null;
  if (before === null) return { kind: "unlocated" };
  let after: string;
  try {
    after = readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-selection-write-scope.read", error, "best-effort");
    return { kind: "unlocated" };
  }
  return selectionWriteScope(before, after, selection.selectors);
}
