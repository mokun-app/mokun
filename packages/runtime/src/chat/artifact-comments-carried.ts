/**
 * A sent comment pin is carried out when a turn that was handed its element
 * writes the page: the pin is resolved, with a stamp of the page as it was
 * before. A page that reads that way again (the change was undone) reopens it.
 */

import { createHash } from "node:crypto";
import path from "node:path";

import { sameFile, type DesignSelection } from "../design/design-selection-write-scope.js";
import { reanchorComments } from "./artifact-comment-anchors.js";
import { readPageSource, readStoredComments, updateArtifactComments } from "./artifact-comments.js";

const pageStamp = (html: string): string => createHash("sha256").update(html).digest("hex");

/** Resolve the sent pins of `pageAbs` whose element (as it was in `before`) is one of `selectors`. */
function resolveCarriedComments(
  pageAbs: string,
  before: string,
  selectors: readonly string[]
): void {
  const file = readStoredComments(pageAbs);
  const ids = reanchorComments(before, file.comments)
    .filter((pin) => pin.sentAt && !pin.resolved && selectors.includes(pin.anchor.selector))
    .map((pin) => pin.id);
  if (ids.length === 0) return;
  updateArtifactComments(pageAbs, file.revision, [
    { op: "mark_done", ids, from: pageStamp(before) }
  ]);
}

/** Reopen the pins whose change was taken back: the page is what it was before it. */
export function reopenUndoneComments(pageAbs: string): void {
  const file = readStoredComments(pageAbs);
  if (!file.comments.some((pin) => pin.doneFrom)) return;
  const html = readPageSource(pageAbs);
  if (html === null) return;
  const stamp = pageStamp(html);
  const undone = file.comments.filter((pin) => pin.doneFrom === stamp);
  if (undone.length === 0) return;
  updateArtifactComments(
    pageAbs,
    file.revision,
    undone.map((pin) => ({ op: "update", id: pin.id, resolved: false }))
  );
}

/** After a write batch of a turn: for each written page whose selection the submit carried. */
export function markCommentsCarriedOut(input: {
  workspaceRoot: string;
  writes: ReadonlyArray<{ path: string }>;
  selections: readonly DesignSelection[];
  /** The text of a file before the run's first change; null: none. */
  readPreImage: ((abs: string) => string | null) | undefined;
}): void {
  if (input.selections.length === 0) return;
  for (const write of input.writes) {
    const abs = path.resolve(input.workspaceRoot, write.path);
    const selection = input.selections.find((entry) => sameFile(entry.pageAbs, abs));
    if (!selection) continue;
    const before = input.readPreImage?.(abs) ?? null;
    if (before !== null) resolveCarriedComments(abs, before, selection.selectors);
  }
}
