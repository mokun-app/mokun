/** The `create_whiteboard_artifact` result the model reads: the outline, hints, errors and counts. */

import { type WhiteboardEditResult } from "../../../whiteboard/whiteboard-edit.js";
import { outlineWhiteboard, whiteboardHints } from "../../../whiteboard/whiteboard-lint.js";
import { ownedElements } from "../../../whiteboard/whiteboard-owners.js";
import { findFrameRef } from "../../../whiteboard/whiteboard-refs.js";
import { whiteboardSpecRelPath, type WhiteboardSpec } from "../../../whiteboard/whiteboard-spec.js";
import { unchangedWriteMessage } from "../../write-result-contract.js";
import { markUnchangedWrite } from "../../write-result-contract.js";
import { saveWhiteboardContent } from "../../artifact/artifact-whiteboard-save.js";

export function resultJson(result: {
  rel: string;
  mode: "created" | "updated";
  saved: Awaited<ReturnType<typeof saveWhiteboardContent>>["saved"];
  spec: WhiteboardSpec;
  revision: string;
  edit: WhiteboardEditResult;
  whiteboardInput: Record<string, unknown> | undefined;
  ops: unknown[];
  boardUnchanged: boolean;
}): string {
  const { rel, mode, saved, spec, revision, edit, whiteboardInput, ops, boardUnchanged } = result;
  const hints = whiteboardHints(spec);
  const failedOps = edit.errors.filter((error) => error.startsWith("op ")).length;
  const errors = groupErrors(edit.errors);
  const dropped = groupErrors(edit.dropped);
  return JSON.stringify(
    markUnchangedWrite(
      {
        success: true,
        // Saved, but some of what was sent is not on the board: resend only those, fixed.
        ...(errors.length > 0 ? { status: "partial" } : {}),
        path: rel,
        mode,
        writtenPaths: [...saved.writtenPaths, whiteboardSpecRelPath(rel)],
        bytes: saved.bytes,
        revision,
        board: outlineWhiteboard(spec),
        changes: edit.changes,
        ...(hints.length > 0 ? { hints } : {}),
        ...(errors.length > 0 ? { errors } : {}),
        ...(dropped.length > 0 ? { dropped } : {}),
        quality: saved.quality,
        versionCreated: saved.versionCreated,
        message: resultMessage(
          mode,
          edit,
          hints.length,
          spec,
          dropped.length,
          boardUnchanged ? unchangedWriteMessage(rel) : undefined
        ),
        _fidelity: {
          requested: {
            frames: Array.isArray(whiteboardInput?.frames) ? whiteboardInput.frames.length : 0,
            ops: ops.length
          },
          delivered: {
            frames: deliveredFrames(whiteboardInput?.frames, spec),
            ops: ops.length - failedOps,
            ...elementCounts(spec)
          }
        }
      },
      boardUnchanged
    )
  );
}

/**
 * Sent frames the saved board holds (by id, else name): a removal counts
 * once the frame is gone, a frame with neither id nor name always (nothing
 * to look it up by). Measured on the saved spec, never copied from the input.
 */
function deliveredFrames(frames: unknown, spec: WhiteboardSpec): number {
  if (!Array.isArray(frames)) return 0;
  return frames.filter((frame) => {
    if (frame === null || typeof frame !== "object" || Array.isArray(frame)) return false;
    const raw = frame as Record<string, unknown>;
    // As the normalizer stores them: trimmed, names capped at 120 characters.
    const ref = [raw.id, raw.name]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0)
      ?.trim()
      .slice(0, 120);
    const onBoard = findFrameRef(spec.frames, ref) !== undefined;
    if (raw.remove === true || raw.delete === true) return !onBoard;
    return ref === undefined || onBoard;
  }).length;
}

/** Elements on the saved board, in total and per kind (`text: 9`, `sticky: 0` absent). */
function elementCounts(spec: WhiteboardSpec): Record<string, number> {
  const counts: Record<string, number> = { elements: 0 };
  for (const { element } of ownedElements(spec)) {
    counts.elements = (counts.elements ?? 0) + 1;
    counts[element.kind] = (counts[element.kind] ?? 0) + 1;
  }
  return counts;
}

/**
 * The same mistake on 27 elements is one lesson, not 27 lines: errors that
 * differ only in the element / op number collapse into one line naming them.
 */
function groupErrors(errors: string[]): string[] {
  const groups = new Map<
    string,
    { first: string; kind: string; rest: string; numbers: number[] }
  >();
  for (const error of errors) {
    const match = /^(element|op|mindmap) (\d+)(.*)$/s.exec(error);
    const key = match ? `${match[1]}\u0000${match[3]}` : error;
    const group = groups.get(key) ?? {
      first: error,
      kind: match?.[1] ?? "",
      rest: match?.[3] ?? "",
      numbers: []
    };
    if (match) group.numbers.push(Number(match[2]));
    groups.set(key, group);
  }
  return [...groups.values()].map(({ first, kind, rest, numbers }) => {
    if (numbers.length <= 1) return first;
    const listed =
      numbers.length > 6
        ? `${numbers.slice(0, 5).join(", ")} … ${numbers.at(-1)}`
        : numbers.join(", ");
    return `${numbers.length}× ${kind}s ${listed}${rest}`;
  });
}

function resultMessage(
  mode: "created" | "updated",
  edit: WhiteboardEditResult,
  hintCount: number,
  spec: WhiteboardSpec,
  droppedCount: number,
  unchangedLead?: string
): string {
  const parts: string[] = [];
  if (edit.errors.length > 0) {
    parts.push(
      `${edit.errors.length} item(s) you sent are NOT on the board — read errors, then send only those again, fixed, as ops (the rest is saved; do not recreate the board).`
    );
  }
  if (droppedCount > 0) {
    parts.push(
      `Saved, but not all as sent — read \`dropped\` (${droppedCount} note${droppedCount === 1 ? "" : "s"}); fix what you meant differently with ops.`
    );
  }
  parts.push(
    unchangedLead ??
      (mode === "created"
        ? "Board created."
        : "Board updated; everything you did not name was kept.")
  );
  if (hintCount > 0)
    parts.push("Hints end with the op that fixes them — optional polish, not blockers.");
  parts.push("Edit later with ops on the ids in `board`.");
  // A user comment stays open until resolved: say so while it is, so a handled one does not linger.
  const open = (spec.comments ?? []).filter(
    (comment) => comment.author === "user" && !comment.resolved
  );
  if (open.length > 0) {
    parts.push(
      `${open.length} open user comment${open.length === 1 ? "" : "s"} (${open
        .slice(0, 5)
        .map((comment) => comment.id)
        .join(", ")}): ` + `once you handled one, send {op:"resolve_comment", id}.`
    );
  }
  return parts.join(" ");
}
