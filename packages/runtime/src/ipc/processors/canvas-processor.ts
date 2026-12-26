import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_CANVAS_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { chatFileToolPath, resolveChatFileAcrossRoots } from "../../chat/chat-files.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { buildWhiteboardDocument } from "../../whiteboard/whiteboard-document.js";
import { WHITEBOARD_EDITOR_BUNDLE } from "../../whiteboard/whiteboard-editor-bundle.generated.js";
import { normalizeWhiteboardSpec } from "../../whiteboard/whiteboard-spec.js";
import { resolveArtifactPath } from "../../tools/artifact/artifact-resolve.js";
import {
  saveWhiteboardContent,
  WhiteboardRevisionConflict
} from "../../tools/artifact/artifact-whiteboard-save.js";
import { boardIdFor, loadWhiteboardSpec } from "../../tools/artifact/artifact-whiteboard-read.js";
import { truncate } from "../../utils/text-utils.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface CanvasProcessorContext {
  deps: IpcServerDeps;
}

const EXPORT_EXTENSIONS = new Set([".png", ".pdf", ".json", ".html"]);
const EXPORT_MAX_BYTES = 40 * 1024 * 1024; // @provenance cap

function failure(error: unknown, fallback: string): IpcActionResult {
  return {
    handled: true,
    result: { success: false, error: unknownErrorMessage(error, fallback) }
  };
}

/** `name` reduced to a safe basename with an allowed export extension. */
export function safeExportName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const cleaned = path.basename(name.trim()).replace(/[^\p{L}\p{N}\p{M}_.\- ]+/gu, "-");
  const written = path.extname(cleaned);
  const base = truncate(cleaned.slice(0, cleaned.length - written.length), 120, "") + written;
  if (!base || base.startsWith(".") || !EXPORT_EXTENSIONS.has(written.toLowerCase())) return null;
  return base;
}

/** Where a board is saved: the root its subjects are named from, and the board in both spellings. */
interface BoardTarget {
  saveRoot: string;
  abs: string;
  rel: string;
}

/**
 * The editor's save, recorded as a change of the user's own. The editor holds
 * the WHOLE document (its deletions are intentional), so it replaces the saved
 * spec — but only the revision it started from. A board changed meanwhile
 * (checked inside the one save site, atomically with the write) throws a
 * revision conflict carrying the current spec; the editor merges and saves again.
 */
async function saveBoardForUser(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  { saveRoot, abs, rel }: BoardTarget,
  args: Record<string, unknown>
): Promise<IpcActionResult> {
  const current = await loadWhiteboardSpec(abs);
  const baseRevision =
    typeof args.baseRevision === "string" && args.baseRevision ? args.baseRevision : undefined;
  const change = deps.checkpointManager?.userChange(
    {
      label: "Edit the whiteboard",
      change: "edit",
      coalesceKey: `whiteboard:${abs}`,
      duringRun: deps.store.getState().generating
    },
    { writeRoots: [saveRoot] }
  );
  const { saved, spec, revision, cuts } = await saveWhiteboardContent(
    saveRoot,
    abs,
    rel,
    args.spec,
    {
      mode: current ? "updated" : "created",
      // The save names its subjects from `saveRoot`, not the manager's root.
      checkpointManager: change
        ? { recordBeforeWrite: (subject) => void change.record(path.resolve(saveRoot, subject)) }
        : undefined,
      baseRevision
    }
  );
  change?.settle();
  return {
    handled: true,
    result: {
      success: saved.success,
      path: saved.path,
      spec,
      revision,
      ...(cuts.length > 0 ? { cuts } : {})
    }
  };
}

/**
 * Chat: the board is a file of the session root or the project library;
 * `rel` is the spelling the tools use for it. Code: `artifacts/` of the root.
 */
function boardTargetOf(
  workspaceRoot: string,
  projectRoots: string[],
  sessionId: string | undefined,
  requestedPath: string
): BoardTarget {
  if (sessionId && projectRoots.length > 0) {
    const file = resolveChatFileAcrossRoots(projectRoots, sessionId, requestedPath);
    if (file.area === "session" && !file.ref.startsWith("artifacts/")) {
      throw new Error("a board lives under artifacts/ or the project library");
    }
    const saveRoot = chatSessionRoot(file.projectRoot, sessionId);
    return { saveRoot, abs: file.abs, rel: chatFileToolPath(file) };
  }
  return { saveRoot: workspaceRoot, ...resolveArtifactPath(workspaceRoot, requestedPath) };
}

async function loadBoard(abs: string, args: Record<string, unknown>): Promise<IpcActionResult> {
  const board = await loadWhiteboardSpec(abs);
  if (!board) return { handled: true, result: { success: false, notWhiteboard: true } };
  if (typeof args.ifRevisionNot === "string" && args.ifRevisionNot === board.revision) {
    return {
      handled: true,
      result: { success: true, unchanged: true, revision: board.revision }
    };
  }
  return {
    handled: true,
    result: { success: true, spec: board.spec, revision: board.revision }
  };
}

async function renderBoardEditor(abs: string, rel: string): Promise<IpcActionResult> {
  const board = await loadWhiteboardSpec(abs);
  if (!board) return { handled: true, result: { success: false, notWhiteboard: true } };
  const html = buildWhiteboardDocument(board.spec, {
    boardId: await boardIdFor(abs, rel),
    bundle: WHITEBOARD_EDITOR_BUNDLE,
    hostMode: true,
    revision: board.revision
  });
  return { handled: true, result: { success: true, html, revision: board.revision } };
}

/** An export written beside the board: the editor's bytes, or the board as an editable page. */
async function exportBoard(
  abs: string,
  rel: string,
  args: Record<string, unknown>
): Promise<IpcActionResult> {
  let name: string | null;
  let bytes: Buffer;
  if (args.format === "html") {
    const board = args.spec
      ? { spec: normalizeWhiteboardSpec(args.spec).spec }
      : await loadWhiteboardSpec(abs);
    if (!board) return { handled: true, result: { success: false, error: "not a whiteboard" } };
    name = safeExportName(`${path.basename(abs, path.extname(abs))}-editable.html`);
    bytes = Buffer.from(
      buildWhiteboardDocument(board.spec, {
        boardId: await boardIdFor(abs, rel),
        bundle: WHITEBOARD_EDITOR_BUNDLE
      }),
      "utf8"
    );
  } else {
    name = safeExportName(args.name);
    const data = typeof args.data === "string" ? args.data : "";
    bytes = args.encoding === "base64" ? Buffer.from(data, "base64") : Buffer.from(data, "utf8");
  }
  if (!name)
    return {
      handled: true,
      result: { success: false, error: "export name must end in .png, .pdf, .json, or .html" }
    };
  if (bytes.length === 0 || bytes.length > EXPORT_MAX_BYTES) {
    return {
      handled: true,
      result: { success: false, error: "export is empty or too large" }
    };
  }
  const folder = path.join(path.dirname(abs), "exports");
  await mkdir(folder, { recursive: true });
  const target = path.join(folder, name);
  await writeFile(target, bytes);
  const logical = path.posix.join(path.posix.dirname(rel), "exports", name);
  return { handled: true, result: { success: true, path: logical, absolutePath: target } };
}

/**
 * Whiteboard IPC — the host side of the one editor core every client runs:
 * load (with revision), the Mac editor page, revision-checked save through the
 * ONE runtime save site (`saveWhiteboardContent`), and exports written next to
 * the board. Clients never write board files themselves.
 */
export async function handleCanvasAction(
  context: CanvasProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_CANVAS_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  const args = (params ?? {}) as Record<string, unknown>;
  const sessionId = typeof args.sessionId === "string" ? args.sessionId : undefined;
  const requestedPath = typeof args.path === "string" ? args.path : "";
  if (!requestedPath)
    return { handled: true, result: { success: false, error: "path is required" } };

  const projectRoots = sessionId ? (deps.resolveChatProjectRoots?.(sessionId) ?? []) : [];
  let target: BoardTarget;
  try {
    target = boardTargetOf(deps.workspaceRoot, projectRoots, sessionId, requestedPath);
  } catch (error) {
    return failure(error, "invalid path");
  }
  const { saveRoot, abs, rel } = target;

  switch (method) {
    case "loadWhiteboard":
      return loadBoard(abs, args);

    case "renderWhiteboardEditor":
      return renderBoardEditor(abs, rel);

    case "saveWhiteboard": {
      try {
        return await saveBoardForUser(deps, { saveRoot, abs, rel }, args);
      } catch (error) {
        if (error instanceof WhiteboardRevisionConflict) {
          const { spec, revision } = error.current;
          return { handled: true, result: { success: false, conflict: true, revision, spec } };
        }
        return failure(error, "whiteboard save failed");
      }
    }

    case "exportWhiteboard": {
      try {
        return await exportBoard(abs, rel, args);
      } catch (error) {
        return failure(error, "whiteboard export failed");
      }
    }
  }

  return { handled: false };
}
