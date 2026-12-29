/**
 * The design methods of the chat files IPC: the page a ref names, the design board, and one
 * page's tokens, notes, thumbnails and comment pins.
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { listProjectArtifactPreviews } from "../../chat/chat-artifact-previews.js";
import {
  artifactCommentsPath,
  parseArtifactCommentOps,
  parseArtifactCommentPinIds,
  readArtifactComments,
  updateArtifactComments,
  type ArtifactCommentsFile
} from "../../chat/artifact-comments.js";
import { reopenUndoneComments } from "../../chat/artifact-comments-carried.js";
import { artifactCommentsSend } from "../../chat/artifact-comments-send.js";
import {
  openDesignBoard,
  setDesignPageBoardHidden,
  showHiddenDesignPages
} from "../../projects/design-board-file.js";
import { boardFlows } from "../../design/design-board-flow.js";
import { isDesignDevice } from "../../contracts/design-devices.js";
import { designDeckThumbnail, designPageThumbnail } from "../../design/design-thumbnails.js";
import { readPageDesignTokens, readPageDesignTweaks } from "../../design/design-page-tokens.js";
import { readPageDeckSlideNotes } from "../../tools/artifact/design-deck-notes.js";
import { starterSlidesOf } from "../../design/design-starter-copy-check.js";
import { designFailure, refusalFailure } from "../../design/design-error.js";
import { resolveReviewPage, type ReviewPage } from "./design-page-access.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** The HTML page a design method names, or the typed failure that answers it. */
export function designPageFile(
  deps: IpcServerDeps,
  sessionId: string,
  requested: string
): ReviewPage | ReturnType<typeof designFailure> {
  if (!/\.html?$/i.test(requested)) return designFailure("invalid_params");
  try {
    return resolveReviewPage(deps, sessionId, requested);
  } catch (error) {
    noteSuppressedError("chat-files-design-actions.design-page", error, "probe");
    return designFailure("page_not_found");
  }
}

/** The design's board, laid out or brought up to date with the project's pages (`projects/design-board-file.ts`). */
export async function getDesignBoardAction(
  context: { deps: IpcServerDeps },
  projectRoots: readonly string[],
  sessionId: string,
  args: Record<string, unknown>
): Promise<IpcActionResult> {
  const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Design";
  const board = await openDesignBoard({
    projectRoots,
    sessionId,
    units: listProjectArtifactPreviews(projectRoots[0]!, { viewerSessionId: sessionId }).units,
    title
  });
  // An editor that has the board open pulls what this call placed.
  if (board.written) context.deps.notifyWorkspaceFilesChanged?.([board.absolutePath]);
  return {
    handled: true,
    result: {
      success: true,
      path: board.path,
      spec: board.spec,
      revision: board.revision,
      created: board.created,
      added: board.added,
      missing: board.missing,
      omitted: board.omitted,
      hidden: board.hidden,
      flows: boardFlows(board.spec)
    }
  };
}

/** Keep a design page off the board, or put it back (`projects/design-board-file.ts`). */
export async function hideDesignPageAction(
  deps: IpcServerDeps,
  projectRoots: readonly string[],
  sessionId: string,
  requested: string,
  args: Record<string, unknown>
): Promise<IpcActionResult> {
  const file = designPageFile(deps, sessionId, requested);
  if ("success" in file) return { handled: true, result: file };
  if (typeof args.hidden !== "boolean") {
    return { handled: true, result: designFailure("invalid_params") };
  }
  const page = await setDesignPageBoardHidden({
    projectRoots,
    sessionId,
    requested,
    hidden: args.hidden
  });
  return { handled: true, result: { success: true, page } };
}

/** Put every page kept off the project's board back. */
export async function showHiddenDesignPagesAction(
  projectRoot: string,
  sessionId: string
): Promise<IpcActionResult> {
  const pages = await showHiddenDesignPages(
    listProjectArtifactPreviews(projectRoot, { viewerSessionId: sessionId }).units
  );
  return { handled: true, result: { success: true, pages } };
}

/** What clients read of a Send: whether there is one, and which pins it carries. */
function sendNames(send: { ids: string[] } | null): { ids: string[] } | null {
  return send ? { ids: send.ids } : null;
}

/** A page's thumbnail and its comment pins, for a chat page or a code session's mockup. */
export async function designPageAction(
  deps: IpcServerDeps,
  method: string,
  sessionId: string,
  requested: string,
  args: Record<string, unknown>
): Promise<IpcActionResult> {
  const file = designPageFile(deps, sessionId, requested);
  if ("success" in file) return { handled: true, result: file };
  if (method === "getDesignDeckThumbnail") {
    const index = args.index;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
      return { handled: true, result: designFailure("invalid_params") };
    }
    return {
      handled: true,
      result: {
        success: true,
        jpegBase64: await designDeckThumbnail(
          file.abs,
          index,
          undefined,
          typeof args.hash === "string" ? args.hash : undefined
        )
      }
    };
  }
  if (method === "getDesignPageThumbnail") {
    const device = typeof args.device === "string" ? args.device : undefined;
    return {
      handled: true,
      result: {
        success: true,
        jpegBase64: await designPageThumbnail(
          file.abs,
          undefined,
          isDesignDevice(device) ? device : undefined
        )
      }
    };
  }
  // A per-pin Send names its pins; absent = every open pin.
  const pinIds = parseArtifactCommentPinIds(args.pinIds);
  const result = (pins: ArtifactCommentsFile, extra: Record<string, unknown> = {}) => ({
    handled: true,
    result: {
      success: true,
      ...extra,
      revision: pins.revision,
      comments: pins.comments,
      send: sendNames(artifactCommentsSend(file, pins, pinIds))
    }
  });
  if (method === "listArtifactComments") {
    // An undone change reopens the comments it had carried out.
    reopenUndoneComments(file.abs);
    return result(readArtifactComments(file.abs));
  }
  const base = typeof args.baseRevision === "number" ? args.baseRevision : -1;
  const updated = updateArtifactComments(file.abs, base, parseArtifactCommentOps(args.ops));
  if (updated.ok) {
    // Pins live under `.mokun/`, which the watcher skips: every client
    // (and every other view of this page) learns of the write through
    // `workspaceFilesRevision` and re-reads them.
    deps.notifyWorkspaceFilesChanged?.([artifactCommentsPath(file.abs)]);
    return result(updated.file);
  }
  return {
    handled: true,
    result: updated.conflict
      ? { ...result(updated.file).result, success: false, conflict: true }
      : refusalFailure(updated, { ...result(updated.file).result, conflict: false })
  };
}

export function designPageTokensAction(
  deps: IpcServerDeps,
  sessionId: string,
  requested: string
): IpcActionResult {
  const file = designPageFile(deps, sessionId, requested);
  if ("success" in file) return { handled: true, result: file };
  return {
    handled: true,
    result: {
      success: true,
      tokens: readPageDesignTokens(file.abs, file.projectRoot),
      tweaks: readPageDesignTweaks(file.abs, file.projectRoot)
    }
  };
}

export function designDeckNotesAction(
  deps: IpcServerDeps,
  sessionId: string,
  requested: string
): IpcActionResult {
  const file = designPageFile(deps, sessionId, requested);
  if ("success" in file) return { handled: true, result: file };
  const starter = starterSlidesOf(file.abs);
  const slides = readPageDeckSlideNotes(file.abs).map((slide) =>
    starter.has(slide.index) ? { ...slide, starter: true as const } : slide
  );
  return { handled: true, result: { success: true, slides } };
}
