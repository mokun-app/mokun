import type { SandboxRootSource } from "../../sandbox-roots.js";
import { artifactsRootOf } from "../../../workspace/chat-session-layout.js";
import {
  type WhiteboardChanges,
  type WhiteboardEditResult
} from "../../../whiteboard/whiteboard-edit.js";
import { mergeWhiteboardSpec } from "../../../whiteboard/whiteboard-edit-merge.js";
import { ignoredSpecKeyNotes } from "../../../whiteboard/whiteboard-input-notes.js";
import { cutNotes, titleCuts } from "../../../whiteboard/whiteboard-field-cuts.js";
import { outlineWhiteboard, whiteboardHints } from "../../../whiteboard/whiteboard-lint.js";
import { applyWhiteboardOps, coerceWhiteboardOps } from "../../../whiteboard/whiteboard-ops.js";
import {
  splitMindMapInput,
  type MindMapSplit
} from "../../../whiteboard/whiteboard-mindmap-split.js";
import { ownedElements } from "../../../whiteboard/whiteboard-owners.js";
import { findFrameRef } from "../../../whiteboard/whiteboard-refs.js";
import {
  normalizeWhiteboardSpec,
  whiteboardSpecRelPath,
  type NormalizedWhiteboardSpec,
  type WhiteboardSpec
} from "../../../whiteboard/whiteboard-spec.js";
import { markUnchangedWrite, unchangedWriteMessage } from "../../tool-effects.js";
import {
  latestSpecArtifactPath,
  loadWhiteboardSpec,
  saveWhiteboardContent,
  WhiteboardRevisionConflict
} from "../../artifact/artifact-save.js";
import {
  artifactNamingOnDisk,
  coerceArtifactSpec,
  resolveArtifactPath,
  resolveSpecArtifactRequestedPath
} from "../../artifact/artifact-resolve.js";

/**
 * `create_whiteboard_artifact`.
 *
 * A board is shared with the user, who edits it live on the canvas. So:
 * - a NEW board takes `whiteboard` (flat shorthand welcome);
 * - an EXISTING board is edited on its saved state (with the user's edits) —
 *   `ops` for targeted changes, or `whiteboard` merged without deleting
 *   anything the model left out;
 * - the result is a compact outline with ids (not the spec JSON), plus layout
 *   hints — never a QA verdict the model cannot act on.
 */
export async function handleCreateWhiteboardArtifact(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  checkpointManager?: { recordBeforeWrite(filePath: string): void }
): Promise<string> {
  const hasSpec =
    args.whiteboard !== undefined && args.whiteboard !== null && args.whiteboard !== "";
  const rawWhiteboard = hasSpec ? coerceArtifactSpec(args.whiteboard, "whiteboard") : undefined;
  // `{mindmap: …}` items in the board become add ops, applied after it through the ops path.
  const mindMaps = rawWhiteboard ? splitMindMapInput(rawWhiteboard) : undefined;
  const whiteboardInput = mindMaps?.rest;
  // The split lifts arrow lists a model keeps under its own key; the normalizer no longer sees that key.
  const liftNotes = rawWhiteboard ? ignoredSpecKeyNotes(rawWhiteboard, "lifted") : [];
  const ops = coerceWhiteboardOps(args.ops);
  if (!whiteboardInput && ops.length === 0) {
    return JSON.stringify({
      success: false,
      error:
        'Send `whiteboard` to create a board, or `ops` to change one (e.g. [{op:"add", frame:"Ideas", text:"…"}]).'
    });
  }
  // Ops change an existing board: without a path they edit the board saved last, never a new empty one.
  const namesPath = typeof args.path === "string" && args.path.trim().length > 0;
  const latest =
    !whiteboardInput && !namesPath
      ? await latestSpecArtifactPath(artifactsRootOf(workspaceRoot), "whiteboard")
      : null;
  const pathArgs = latest ? { ...args, path: latest } : args;
  const preview = whiteboardInput ? normalizeWhiteboardSpec(whiteboardInput) : null;
  const fallbackTitle =
    typeof args.title === "string" && args.title.trim()
      ? args.title.trim()
      : (preview?.spec.title ?? "Whiteboard");
  const { abs, rel } = resolveArtifactPath(
    workspaceRoot,
    resolveSpecArtifactRequestedPath(
      pathArgs,
      fallbackTitle,
      artifactNamingOnDisk(workspaceRoot, roots)
    ),
    roots
  );

  // The user edits this board live: the edit is applied to the board as saved
  // and saved only onto that revision. A canvas save in between is a conflict
  // at the one save site — the edit is re-applied onto the newer board.
  let attempt = 0;
  for (;;) {
    const existing = await loadWhiteboardSpec(abs);
    const edit = buildEdit(existing?.spec, {
      whiteboardInput,
      preview,
      mindMaps,
      ops,
      fallbackTitle,
      liftNotes
    });
    const mode = existing ? "updated" : "created";
    try {
      const { saved, spec, revision } = await saveWhiteboardContent(
        workspaceRoot,
        abs,
        rel,
        edit.spec,
        {
          mode,
          title: args.title,
          sourcePrompt: args.source_prompt,
          changeSummary: args.change_summary,
          checkpointManager,
          baseRevision: existing?.revision ?? null
        }
      );
      // The revision hashes the saved spec text: the same revision is the same board.
      const boardUnchanged = existing !== null && existing.revision === revision;
      return resultJson({
        rel,
        mode,
        saved,
        spec,
        revision,
        edit,
        whiteboardInput,
        ops,
        boardUnchanged
      });
    } catch (error) {
      attempt += 1;
      if (!(error instanceof WhiteboardRevisionConflict) || attempt >= MAX_SAVE_ATTEMPTS)
        throw error;
    }
  }
}

/** Re-applying onto a board that keeps changing under the edit gives up after this many tries. */
const MAX_SAVE_ATTEMPTS = 4; // @provenance cap

function buildEdit(
  existing: WhiteboardSpec | undefined,
  input: {
    whiteboardInput: Record<string, unknown> | undefined;
    preview: NormalizedWhiteboardSpec | null;
    mindMaps: MindMapSplit | undefined;
    ops: unknown[];
    fallbackTitle: string;
    liftNotes: string[];
  }
): WhiteboardEditResult {
  const { whiteboardInput, preview } = input;
  let edit: WhiteboardEditResult;
  if (existing) {
    edit = whiteboardInput ? mergeWhiteboardSpec(existing, whiteboardInput) : unchanged(existing);
  } else {
    const start = structuredClone(
      preview?.spec ?? normalizeWhiteboardSpec({ title: input.fallbackTitle }).spec
    );
    edit = {
      spec: start,
      changes: {
        ...unchanged(start).changes,
        framesAdded: start.frames.length,
        elementsAdded: ownedElements(start).length
      },
      errors: [...(preview?.rejected ?? [])],
      // The call's `title` names a new board; the preview of the spec has not read it.
      dropped: [...(preview?.dropped ?? []), ...cutNotes("board", titleCuts(input.fallbackTitle))]
    };
  }
  // Maps pulled out of the board input (and what was linked to them) apply after it, named as the input named them.
  const maps = input.mindMaps;
  if (maps && (maps.ops.length > 0 || maps.notes.length > 0)) {
    const applied = applyWhiteboardOps(edit.spec, maps.ops, maps.labels);
    edit = {
      spec: applied.spec,
      changes: addChanges(edit.changes, applied.changes),
      errors: [...edit.errors, ...applied.errors],
      dropped: [...edit.dropped, ...maps.notes, ...applied.dropped]
    };
  }
  if (input.ops.length > 0) {
    const applied = applyWhiteboardOps(edit.spec, input.ops);
    edit = {
      spec: applied.spec,
      changes: addChanges(edit.changes, applied.changes),
      errors: [...edit.errors, ...applied.errors],
      dropped: [...edit.dropped, ...applied.dropped]
    };
  }
  return input.liftNotes.length > 0
    ? { ...edit, dropped: [...input.liftNotes, ...edit.dropped] }
    : edit;
}

function resultJson(result: {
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

function unchanged(spec: WhiteboardSpec): WhiteboardEditResult {
  return {
    spec,
    changes: {
      framesAdded: 0,
      framesUpdated: 0,
      framesRemoved: 0,
      elementsAdded: 0,
      elementsUpdated: 0,
      elementsRemoved: 0
    },
    errors: [],
    dropped: []
  };
}

function addChanges(a: WhiteboardChanges, b: WhiteboardChanges): WhiteboardChanges {
  return {
    framesAdded: a.framesAdded + b.framesAdded,
    framesUpdated: a.framesUpdated + b.framesUpdated,
    framesRemoved: a.framesRemoved + b.framesRemoved,
    elementsAdded: a.elementsAdded + b.elementsAdded,
    elementsUpdated: a.elementsUpdated + b.elementsUpdated,
    elementsRemoved: a.elementsRemoved + b.elementsRemoved
  };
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
