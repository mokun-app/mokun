import path from "node:path";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_CHAT_FILE_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { disconnectCopy } from "../../chat/artifact-copies-index.js";
import { pageLineageRoot } from "../../tools/artifact/artifact-lineage-entries.js";
import {
  listChatFiles,
  listProjectArtifacts,
  resolveChatFileAcrossRoots
} from "../../chat/chat-files.js";
import {
  listChatArtifactPreviews,
  listProjectArtifactPreviews
} from "../../chat/chat-artifact-previews.js";
import { chatProjectLibraryRoot } from "../../workspace/chat-session-layout.js";
import { keepAction, mergeCopiesAction, removeEntryAction } from "./chat-keep-actions.js";
import { projectRootOfArgs } from "./project-root-args.js";
import { isValidSessionId } from "../../workspace/session-id.js";
import { designFailure } from "../../design/design-error.js";
import {
  designDeckNotesAction,
  designPageAction,
  designPageTokensAction,
  getDesignBoardAction,
  hideDesignPageAction,
  showHiddenDesignPagesAction
} from "./chat-files-design-actions.js";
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

/** Detach a copied page from the page it was copied from. */
function disconnectCopyAction(
  deps: IpcServerDeps,
  projectRoots: readonly string[],
  sessionId: string,
  args: Record<string, unknown>
): IpcActionResult {
  const ref = typeof args.ref === "string" ? args.ref : "";
  const file = resolveChatFileAcrossRoots(projectRoots, sessionId, ref);
  const root = pageLineageRoot(file, sessionId);
  if (!root) return failure(null, "the page is not a copy");
  disconnectCopy(root);
  deps.notifyWorkspaceFilesChanged?.([file.abs]);
  return { handled: true, result: { success: true } };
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
      case "getDesignPageTokens":
        return designPageTokensAction(context.deps, sessionId, requested);
      case "getDesignDeckNotes":
        return designDeckNotesAction(context.deps, sessionId, requested);
      case "getDesignPageThumbnail":
      case "getDesignDeckThumbnail":
      case "listArtifactComments":
      case "updateArtifactComments":
        return await designPageAction(context.deps, method, sessionId, requested, args);
      case "promoteChatArtifact":
        return keepAction(context.deps, projectRoots, sessionId, requested);
      case "disconnectArtifactCopy":
        return disconnectCopyAction(context.deps, projectRoots, sessionId, args);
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
