/**
 * "Open in Design", the half every entry shares: the runtime copies a page
 * into a new design (`openInDesign` for a chat's page, `openRepoInDesign` for
 * an HTML page or the whole of the code workspace the window is connected to,
 * no path on the wire), then the Design tab comes forward on it. A design
 * from the same source that already exists is answered instead of a second
 * one (`existingDesignId`); the dialog offers it. A new Design project is the
 * Design tab's own `createDesignFolder` command; its refusal comes back to
 * the dialog, not the tab's error line.
 */

import { useCallback, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { persistSurface } from "../application/app-shell-store.js";
import { designPageId, type DesignPreviewUnit } from "../domain/design-catalog.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { shellOpenedInDesign } from "../application/design-shell.js";
import type { DesignFolderView } from "../domain/design-folder.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import type {
  OpenInDesignOutcome,
  OpenInDesignPort,
  OpenInDesignTarget
} from "../features/chat/OpenInDesignPanel.js";
import { useDesignFolderCommands } from "./use-design-folder-commands.js";

const NO_FOLDERS: readonly DesignFolderView[] = [];

/** Asks "Open in Design" for the code workspace (`seedPage`: a workspace-relative `/` path of an HTML page of it); the one dialog answers. */
export type OpenWorkspaceInDesign = (seedPage?: string) => void;

/** Brings the Design tab forward on design `projectId`, re-reading the project list first (the tab finds it there). */
function useShowDesign(input: {
  refreshProjects: () => Promise<void>;
  setShell: Dispatch<SetStateAction<AppShellState>>;
}): (projectId: string) => Promise<void> {
  const { refreshProjects, setShell } = input;
  return useCallback(
    async (projectId) => {
      await refreshProjects();
      persistSurface("design");
      setShell((prev) => shellOpenedInDesign(prev, projectId));
    },
    [refreshProjects, setShell]
  );
}

/**
 * "Open in Design" for a page the open design already holds is that page:
 * shows it on the preview and answers true; false leaves it to the dialog.
 */
export function showOwnDesignPage(
  open: {
    designTab: boolean;
    units: readonly DesignPreviewUnit[];
    selectPage: (pageId: string) => void;
    closeBoard: () => void;
  },
  target: OpenInDesignTarget
): boolean {
  if (!open.designTab || !("ref" in target)) return false;
  const page = open.units
    .flatMap((unit) => unit.pages)
    .find((entry) => entry.sessionId === target.sessionId && entry.ref === target.ref);
  if (!page) return false;
  open.closeBoard();
  open.selectPage(designPageId(page));
  return true;
}

/**
 * What a runtime call that opens a design answered: the refusal as the
 * runtime worded it (`fallback` when it gave none), the design that already
 * came from the same source, or the new design (`projectId`), which the
 * Design tab then shows.
 */
export function readOpenAnswer(
  outcome: ExecuteOutcome,
  fallback: string
): { answer: OpenInDesignOutcome; projectId: string | null } {
  const result = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
  const project = isRecord(result?.project) ? result.project : null;
  if (outcome.kind !== "ok") {
    return { answer: { kind: "refused", message: outcome.message }, projectId: null };
  }
  if (result?.success !== true || typeof project?.id !== "string") {
    const message = typeof result?.error === "string" && result.error ? result.error : fallback;
    return { answer: { kind: "refused", message }, projectId: null };
  }
  return typeof result.existingDesignId === "string"
    ? { answer: { kind: "existing", designId: result.existingDesignId }, projectId: null }
    : { answer: { kind: "opened" }, projectId: project.id };
}

/** The runtime call and its parameters for one open: a chat's page, or the code workspace's. */
function openRequest(
  target: OpenInDesignTarget,
  folderId: string | null,
  duplicate: boolean
): { method: "openInDesign" | "openRepoInDesign"; params: Record<string, unknown> } {
  const options = {
    ...(folderId ? { folderId } : {}),
    ...(duplicate ? { duplicate: true } : {})
  };
  return "workspace" in target
    ? {
        method: "openRepoInDesign",
        params: { ...(target.seedPage ? { seedPage: target.seedPage } : {}), ...options }
      }
    : {
        method: "openInDesign",
        params: { sessionId: target.sessionId, ref: target.ref, ...options }
      };
}

export function useOpenInDesign(input: {
  chatStore: ChatStore;
  folders: readonly DesignFolderView[] | undefined;
  refreshProjects: () => Promise<void>;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** The design the tab has open: a page it already holds is shown there. */
  open?: Parameters<typeof showOwnDesignPage>[0];
}): OpenInDesignPort {
  const { chatStore, refreshProjects } = input;
  const showDesign = useShowDesign({ refreshProjects, setShell: input.setShell });
  const folders = input.folders ?? NO_FOLDERS;
  const refusal = useRef<string | null>(null);
  const keepRefusal = useCallback((error: string | null): void => {
    refusal.current = error;
  }, []);
  const folderCommands = useDesignFolderCommands({
    chatStore,
    refreshProjects,
    setError: keepRefusal
  });
  const port = useMemo(
    () => ({
      folders,
      createFolder: async (name: string) => {
        const folderId = await folderCommands.create({ name });
        return folderId
          ? { folderId }
          : { error: refusal.current ?? uiText("designFolders.failure.created") };
      },
      open: async (
        target: OpenInDesignTarget,
        folderId: string | null,
        duplicate: boolean
      ): Promise<OpenInDesignOutcome> => {
        const { method, params } = openRequest(target, folderId, duplicate);
        const outcome = await chatStore.executeRaw(method, params);
        const { answer, projectId } = readOpenAnswer(
          outcome,
          uiText(
            "workspace" in target && !target.seedPage
              ? "designFolders.openInDesign.workspaceFailed"
              : "designFolders.openInDesign.failed"
          )
        );
        if (projectId) await showDesign(projectId);
        return answer;
      },
      openExisting: (designId: string) => void showDesign(designId)
    }),
    [chatStore, folders, folderCommands, showDesign]
  );
  const { open } = input;
  return open ? { ...port, showOwn: (target) => showOwnDesignPage(open, target) } : port;
}
