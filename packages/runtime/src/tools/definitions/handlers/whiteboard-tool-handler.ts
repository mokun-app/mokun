import type { SandboxRootSource } from "../../sandbox-roots.js";
import { artifactsRootOf } from "../../../workspace/chat-session-layout.js";
import {
  type WhiteboardChanges,
  type WhiteboardEditResult
} from "../../../whiteboard/whiteboard-edit.js";
import { mergeWhiteboardSpec } from "../../../whiteboard/whiteboard-edit-merge.js";
import { ignoredSpecKeyNotes } from "../../../whiteboard/whiteboard-input-notes.js";
import { cutNotes, titleCuts } from "../../../whiteboard/whiteboard-field-cuts.js";
import { applyWhiteboardOps, coerceWhiteboardOps } from "../../../whiteboard/whiteboard-ops.js";
import {
  splitMindMapInput,
  type MindMapSplit
} from "../../../whiteboard/whiteboard-mindmap-split.js";
import { ownedElements } from "../../../whiteboard/whiteboard-owners.js";
import {
  normalizeWhiteboardSpec,
  type NormalizedWhiteboardSpec,
  type WhiteboardSpec
} from "../../../whiteboard/whiteboard-spec.js";
import {
  saveWhiteboardContent,
  WhiteboardRevisionConflict
} from "../../artifact/artifact-whiteboard-save.js";
import {
  latestSpecArtifactPath,
  loadWhiteboardSpec
} from "../../artifact/artifact-whiteboard-read.js";
import {
  artifactNamingOnDisk,
  coerceArtifactSpec,
  resolveArtifactPath,
  resolveSpecArtifactRequestedPath
} from "../../artifact/artifact-resolve.js";
import { resultJson } from "./whiteboard-tool-result.js";

/** Where the board lands, the title a new one gets, and the normalized board input. */
async function resolveBoardTarget(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  whiteboardInput: Record<string, unknown> | undefined
) {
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
  return { abs, rel, fallbackTitle, preview };
}

/**
 * The user edits this board live: the edit is applied to the board as saved and
 * saved only onto that revision. A canvas save in between is a conflict at the
 * one save site — the edit is re-applied onto the newer board.
 */
async function saveBoardEdit(
  workspaceRoot: string,
  args: Record<string, unknown>,
  file: {
    abs: string;
    rel: string;
    checkpointManager: { recordBeforeWrite(filePath: string): void } | undefined;
  },
  input: Parameters<typeof buildEdit>[1]
): Promise<string> {
  const { abs, rel, checkpointManager } = file;
  const { whiteboardInput, ops } = input;
  let attempt = 0;
  for (;;) {
    const existing = await loadWhiteboardSpec(abs);
    const edit = buildEdit(existing?.spec, input);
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
  const { abs, rel, fallbackTitle, preview } = await resolveBoardTarget(
    workspaceRoot,
    args,
    roots,
    whiteboardInput
  );

  return saveBoardEdit(
    workspaceRoot,
    args,
    { abs, rel, checkpointManager },
    { whiteboardInput, preview, mindMaps, ops, fallbackTitle, liftNotes }
  );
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
