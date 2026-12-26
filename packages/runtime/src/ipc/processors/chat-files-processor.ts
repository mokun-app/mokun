import path from "node:path";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_CHAT_FILE_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { disconnectCopy } from "../../chat/artifact-copies-index.js";
import { pageLineageRoot } from "../../tools/artifact/artifact-lineage.js";
import {
  listChatFiles,
  listProjectArtifacts,
  resolveChatFileAcrossRoots
} from "../../chat/chat-files.js";
import {
  listChatArtifactPreviews,
  listProjectArtifactPreviews
} from "../../chat/chat-artifact-previews.js";
import {
  artifactCommentsPath,
  parseArtifactCommentOps,
  parseArtifactCommentPinIds,
  readArtifactComments,
  updateArtifactComments,
  type ArtifactCommentsFile
} from "../../chat/artifact-comments.js";
import { artifactCommentsSend } from "../../chat/artifact-comments-send.js";
import { chatProjectLibraryRoot } from "../../workspace/chat-session-layout.js";
import { keepAction, mergeCopiesAction, removeEntryAction } from "./chat-keep-actions.js";
import { projectRootOfArgs } from "./project-root-args.js";
import { isValidSessionId } from "../../workspace/session-id.js";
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
import { designFailure, refusalFailure } from "../../design/design-error.js";
import { resolveReviewPage, type ReviewPage } from "./design-page-access.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ChatFilesProcessorContext {
  deps: IpcServerDeps;
}

function failure(error: unknown, fallback: string): IpcActionResult {
  return {
    handled: true,
    result: { success: false, error: unknownErrorMessage(error, fallback) }
  };
}

/** The code a design method answers when its page cannot be read; a write that failed is only unavailable. */
const DESIGN_PAGE_METHOD_FAILURE: Readonly<Record<string, "page_not_found" | "unavailable">> = {
  getDesignPageTokens: "page_not_found",
  getDesignDeckNotes: "page_not_found",
  getDesignPageThumbnail: "page_not_found",
  getDesignDeckThumbnail: "page_not_found",
  setDesignPageBoardHidden: "page_not_found",
  listArtifactComments: "page_not_found",
  updateArtifactComments: "unavailable"
};

/**
 * The design methods a code session answers for a mockup page
 * (`design-code-page.ts`); the rest of this processor is the chat's files.
 */
const CODE_PAGE_METHODS: ReadonlySet<string> = new Set([
  "getDesignPageThumbnail",
  "getDesignDeckThumbnail",
  "listArtifactComments",
  "updateArtifactComments"
]);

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
    noteSuppressedError("chat-files.design-page", error, "probe");
    return designFailure("page_not_found");
  }
}

/**
 * The Library page's listing (`listProjectArtifacts`). Project-addressed, not
 * session-addressed: `projectId` (else the project this runtime serves) or
 * every chat project (no design) for `scope: "all"`. Titles come from the session store.
 */
function listProjectArtifactsAction(
  deps: Pick<IpcServerDeps, "listAllSessions" | "listProjects" | "workspaceRoot">,
  args: Record<string, unknown>
): IpcActionResult {
  const scope = args.scope === "all" ? "all" : "project";
  const projectId = typeof args.projectId === "string" ? args.projectId.trim() : "";
  const all = deps.listProjects?.() ?? [];
  if (all.length === 0) return failure(null, "chat files are only available in chat mode");
  // Designs belong to Design mode: the all-projects listing is the chat projects'.
  const catalog = all.filter((project) => scope !== "all" || !project.design);
  const served = path.resolve(deps.workspaceRoot);
  const chosen =
    scope === "all"
      ? catalog
      : catalog.filter((project) =>
          projectId ? project.id === projectId : path.resolve(project.workspaceRoot) === served
        );
  if (chosen.length === 0) return failure(null, `unknown chat project ${projectId || served}`);
  try {
    const listing = listProjectArtifacts(
      chosen.map((project) => ({ projectId: project.id, projectRoot: project.workspaceRoot }))
    );
    const titles = new Map<string, string>();
    for (const session of deps.listAllSessions?.() ?? []) {
      const title = session.title?.trim();
      if (title) titles.set(session.id, title);
    }
    return {
      handled: true,
      result: {
        success: true,
        scope,
        projects: chosen.map((project) => ({
          id: project.id,
          name: project.name,
          libraryRoot: chatProjectLibraryRoot(project.workspaceRoot)
        })),
        entries: listing.entries.map((entry) => {
          const title = entry.sessionId ? titles.get(entry.sessionId) : undefined;
          return title ? { ...entry, sessionTitle: title } : entry;
        }),
        truncated: listing.truncated
      }
    };
  } catch (error) {
    return failure(error, "listProjectArtifacts failed");
  }
}

/** The design's board, laid out or brought up to date with the project's pages (`projects/design-board-file.ts`). */
async function getDesignBoardAction(
  context: ChatFilesProcessorContext,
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
async function hideDesignPageAction(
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
async function showHiddenDesignPagesAction(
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
async function designPageAction(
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
      result: { success: true, jpegBase64: await designDeckThumbnail(file.abs, index) }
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
  if (method === "listArtifactComments") return result(readArtifactComments(file.abs));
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

/**
 * Chat files IPC — listing, keep and remove for every client. The runtime
 * owns the session/library layout (`workspace/chat-session-layout.ts`); clients
 * never walk or write these folders themselves.
 */
export async function handleChatFilesAction(
  context: ChatFilesProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_CHAT_FILE_METHODS.has(method as IpcMethod)) return { handled: false };
  const args = (params ?? {}) as Record<string, unknown>;
  if (method === "listProjectArtifacts") return listProjectArtifactsAction(context.deps, args);
  if (method === "mergeChatLibraryCopies") {
    const root = projectRootOfArgs(context.deps, args);
    if (!root) return failure(null, "unknown chat project");
    try {
      return mergeCopiesAction(context.deps, root);
    } catch (error) {
      return failure(error, "mergeChatLibraryCopies failed");
    }
  }
  const sessionId = typeof args.sessionId === "string" ? args.sessionId.trim() : "";
  if (!isValidSessionId(sessionId)) return failure(null, "sessionId is required");
  const projectRoots = context.deps.resolveChatProjectRoots?.(sessionId) ?? [];
  const projectRoot = projectRoots[0];
  const requested = typeof args.path === "string" ? args.path : "";

  try {
    if (!projectRoot) {
      return CODE_PAGE_METHODS.has(method)
        ? await designPageAction(context.deps, method, sessionId, requested, args)
        : failure(null, "chat files are only available in chat mode");
    }
    switch (method) {
      case "listChatFiles":
        return {
          handled: true,
          result: { success: true, ...listChatFiles(projectRoot, sessionId) }
        };
      case "listChatArtifactPreviews": {
        const listing =
          args.scope === "project"
            ? listProjectArtifactPreviews(projectRoot, { viewerSessionId: sessionId })
            : listChatArtifactPreviews(projectRoot, sessionId);
        return { handled: true, result: { success: true, units: listing.units } };
      }
      case "getDesignBoard":
        return getDesignBoardAction(context, projectRoots, sessionId, args);
      case "setDesignPageBoardHidden":
        return await hideDesignPageAction(context.deps, projectRoots, sessionId, requested, args);
      case "showHiddenDesignPages":
        return await showHiddenDesignPagesAction(projectRoot, sessionId);
      case "getDesignPageTokens": {
        const file = designPageFile(context.deps, sessionId, requested);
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
      case "getDesignDeckNotes": {
        const file = designPageFile(context.deps, sessionId, requested);
        if ("success" in file) return { handled: true, result: file };
        return {
          handled: true,
          result: { success: true, slides: readPageDeckSlideNotes(file.abs) }
        };
      }
      case "getDesignPageThumbnail":
      case "getDesignDeckThumbnail":
      case "listArtifactComments":
      case "updateArtifactComments":
        return await designPageAction(context.deps, method, sessionId, requested, args);
      case "promoteChatArtifact":
        return keepAction(context.deps, projectRoots, sessionId, requested);
      case "disconnectArtifactCopy": {
        const ref = typeof args.ref === "string" ? args.ref : "";
        const file = resolveChatFileAcrossRoots(projectRoots, sessionId, ref);
        const root = pageLineageRoot(file, sessionId);
        if (!root) return failure(null, "the page is not a copy");
        disconnectCopy(root);
        context.deps.notifyWorkspaceFilesChanged?.([file.abs]);
        return { handled: true, result: { success: true } };
      }
      case "removeChatLibraryEntry":
        return removeEntryAction(context.deps, projectRoot, sessionId, requested);
    }
  } catch (error) {
    const code = DESIGN_PAGE_METHOD_FAILURE[method];
    if (code) {
      noteSuppressedError(`chat-files.${method}`, error, "best-effort");
      return { handled: true, result: designFailure(code) };
    }
    return failure(error, `${method} failed`);
  }
  return { handled: false };
}
