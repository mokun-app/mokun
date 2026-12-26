/**
 * Saving the whiteboard canvas: spec sidecar, board HTML and manifest pointer,
 * one writer per board at a time, checked against the revision the caller
 * built on. The read side rewrites the sidecar only when it adopts an
 * externally edited board (`artifact-whiteboard-read.ts`).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { openHarnessOwnedDir } from "../../utils/harness-fs.js";
import { truncate } from "../../utils/text-utils.js";
import { buildWhiteboardDocument } from "../../whiteboard/whiteboard-document.js";
import { WHITEBOARD_EDITOR_BUNDLE } from "../../whiteboard/whiteboard-editor-bundle.generated.js";
import {
  whiteboardFieldCuts,
  type WhiteboardSpecCut
} from "../../whiteboard/whiteboard-field-cuts.js";
import { whiteboardQualityReport } from "../../whiteboard/whiteboard-lint.js";
import {
  normalizeWhiteboardSpec,
  WHITEBOARD_LIMITS,
  whiteboardSpecRelPath,
  type WhiteboardSpec
} from "../../whiteboard/whiteboard-spec.js";
import { checkpointSubjectPath } from "../sandbox-roots.js";
import { requireArtifactManifest, whiteboardSpecAbsPath } from "./artifact-manifest.js";
import { assertBesideArtifact } from "./artifact-resolve.js";
import { saveArtifactContent } from "./artifact-save.js";
import {
  boardIdFor,
  loadWhiteboardSpec,
  specFileText,
  whiteboardRevision
} from "./artifact-whiteboard-read.js";

/**
 * The board changed since the caller loaded `baseRevision` (someone else
 * saved in between). `current` is what is on disk now — merge onto it and
 * save again; never overwrite it.
 */
export class WhiteboardRevisionConflict extends Error {
  constructor(readonly current: { spec: WhiteboardSpec; revision: string }) {
    super("whiteboard changed since it was loaded");
    this.name = "WhiteboardRevisionConflict";
  }
}

/** Saves of one board run one at a time, so the revision check and the write are one step. */
const boardWriteQueue = new Map<string, Promise<void>>();

async function oneWriterPerBoard<T>(abs: string, write: () => Promise<T>): Promise<T> {
  const before = boardWriteQueue.get(abs) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const mine = before.then(() => gate);
  boardWriteQueue.set(abs, mine);
  await before;
  try {
    return await write();
  } finally {
    release();
    if (boardWriteQueue.get(abs) === mine) boardWriteQueue.delete(abs);
  }
}

/**
 * The single write site for the whiteboard canvas: spec JSON +
 * HTML + manifest pointer, one checkpoint pair, one version snapshot holding
 * both files. Callers decide the FINAL spec (merge, ops, or the canvas's full
 * document); this function only normalizes, renders, and writes. Swift and the
 * model never write spec files directly.
 *
 * `baseRevision` is optimistic concurrency for every writer (canvas IPC and
 * the tool alike): the revision the caller built its spec on, or `null` for
 * "there was no board". A board saved meanwhile throws
 * `WhiteboardRevisionConflict` instead of being overwritten. Omitted: no check.
 */
export async function saveWhiteboardContent(
  workspaceRoot: string,
  abs: string,
  rel: string,
  specInput: unknown,
  options: {
    mode: "created" | "updated";
    title?: unknown;
    sourcePrompt?: unknown;
    changeSummary?: unknown;
    checkpointManager?: { recordBeforeWrite(filePath: string): void } | undefined;
    baseRevision?: string | null | undefined;
  }
): Promise<{
  saved: Awaited<ReturnType<typeof saveArtifactContent>>;
  spec: WhiteboardSpec;
  revision: string;
  /** Fields of the given spec that the saved board holds only in part. */
  cuts: WhiteboardSpecCut[];
}> {
  return oneWriterPerBoard(abs, async () => {
    if (options.baseRevision !== undefined) {
      const current = await loadWhiteboardSpec(abs);
      if (current && current.revision !== options.baseRevision)
        throw new WhiteboardRevisionConflict(current);
    }
    return writeWhiteboard(workspaceRoot, abs, rel, specInput, options);
  });
}

async function writeWhiteboard(
  workspaceRoot: string,
  abs: string,
  rel: string,
  specInput: unknown,
  options: Parameters<typeof saveWhiteboardContent>[4]
): Promise<Awaited<ReturnType<typeof saveWhiteboardContent>>> {
  const specAbs = whiteboardSpecAbsPath(abs);
  const specRel = whiteboardSpecRelPath(rel);
  await requireArtifactManifest(abs);
  // Checkpoint BOTH paths before either write (the checkpoint plane is
  // append-only per run, so recording the spec here and the HTML inside
  // saveArtifactContent snapshots both pre-images).
  options.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(specAbs, workspaceRoot));

  const cuts = whiteboardFieldCuts(specInput);
  const normalized = normalizeWhiteboardSpec(specInput).spec;
  if (typeof options.title === "string" && options.title.trim() && options.mode === "created") {
    normalized.title = truncate(options.title.trim(), WHITEBOARD_LIMITS.boardTitleChars, "");
  }

  // Version the PREVIOUS spec next to the previous HTML inside the same
  // version directory — restoring a version without its spec is a bug.
  const companionVersionFiles: string[] = [];
  try {
    await readFile(specAbs, "utf8");
    companionVersionFiles.push(specAbs);
  } catch {
    // ENOENT on the first save is the expected path — no previous spec exists.
    companionVersionFiles.length = 0;
  }

  // The file IS an editable board: static render + embedded spec + editor.
  const html = buildWhiteboardDocument(normalized, {
    boardId: await boardIdFor(abs, rel),
    bundle: WHITEBOARD_EDITOR_BUNDLE
  });
  const saved = await saveArtifactContent(workspaceRoot, abs, rel, html, {
    mode: options.mode,
    title: options.title,
    template: "whiteboard",
    sourcePrompt: options.sourcePrompt,
    changeSummary: options.changeSummary,
    checkpointManager: options.checkpointManager,
    companionVersionFiles,
    rendererQuality: whiteboardQualityReport(normalized),
    manifestSpec: {
      kind: "whiteboard",
      schemaVersion: 1,
      path: specRel
    }
  });

  const specText = specFileText(normalized);
  assertBesideArtifact(abs, specAbs);
  await openHarnessOwnedDir(path.dirname(abs), ".mokun/specs");
  await writeFileAtomicAsync(specAbs, specText, { durable: false });

  return {
    saved,
    spec: normalized,
    revision: whiteboardRevision(specText),
    cuts
  };
}
