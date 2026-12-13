/**
 * The chat half of "Hand off": the runtime call that copies a design into a
 * chat project's library, and the Chat tab opening on that project afterwards.
 */

import { useMemo, type Dispatch, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { persistSurface } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import { readHandOffOutcome, shellHandOffPageShown } from "../application/design-hand-off.js";
import { shellChatProjectOpened } from "../application/design-shell.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import type { DesignHandoffChat } from "./use-design-hand-off-choice.js";
import type { DesignTabInput } from "./use-design-tab.js";
import { useDesignHandoff, type DesignHandoffWorkspace } from "./use-design-handoff.js";

export function useDesignHandOffChat(input: {
  chatStore: ChatStore;
  projects: ChatProjectSummary[];
  /** Folder of the chat project the Chat tab shows. */
  chatProjectRoot: string | null;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** Serve a folder in the window (the same call the Projects page's "Open" makes). */
  openWorkspace?: ((root: string, name: string) => void) | undefined;
}): DesignHandoffChat {
  const { chatStore, projects, chatProjectRoot, setShell, openWorkspace } = input;
  return useMemo(
    () => ({
      projects,
      activeProjectRoot: chatProjectRoot,
      handOff: async (designId, targetProjectId) => {
        const outcome = await chatStore.executeRaw("handOffDesignToChatProject", {
          id: designId,
          targetProjectId
        });
        return outcome.kind === "ok"
          ? readHandOffOutcome(outcome.result, uiText("designFolders.handoff.failed"))
          : { success: false, error: outcome.message };
      },
      open: (project, openRef) => {
        persistSurface("chat");
        const show = (page: { sessionId: string; ref: string } | null): void => {
          setShell((prev) =>
            page
              ? shellHandOffPageShown(prev, project, projects, page)
              : shellChatProjectOpened(prev, project.workspaceRoot, projects)
          );
          if (project.workspaceRoot) openWorkspace?.(project.workspaceRoot, project.name);
        };
        if (!openRef) return show(null);
        // The chat that comes forward carries the Canvas: focus the project's chat first to learn which.
        void chatStore.executeRaw("openChatProject", { projectId: project.id }).then((outcome) => {
          const sessionId =
            outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result.sessionId : null;
          show(typeof sessionId === "string" ? { sessionId, ref: openRef } : null);
        });
      }
    }),
    [chatStore, projects, chatProjectRoot, setShell, openWorkspace]
  );
}

/**
 * The Design tab's own hand-off entry (sidebar rows and overview cards, which
 * name their design) and the workspace facts the open design's preview bar
 * entry shares: the code half plus the chat half.
 */
export function useDesignTabHandOff(
  input: Pick<
    DesignTabInput,
    "chatStore" | "shell" | "setShell" | "projects" | "handoff" | "handoffWorkspace"
  >,
  connectionId: string | null
): { handoff: ReturnType<typeof useDesignHandoff>; handoffWorkspace: DesignHandoffWorkspace } {
  const { chatStore, shell, setShell, projects } = input;
  const chat = useDesignHandOffChat({
    chatStore,
    projects,
    chatProjectRoot: shell.chatProjectRoot,
    setShell,
    openWorkspace: input.handoffWorkspace?.openChat ?? input.handoffWorkspace?.open
  });
  const handoffWorkspace: DesignHandoffWorkspace = { ...input.handoffWorkspace, chat };
  const handoff = useDesignHandoff({
    theme: shell.theme,
    projectId: null,
    connectionId,
    setShell,
    chatProjectRoots: projects.map((entry) => entry.workspaceRoot),
    port: input.handoff,
    workspace: handoffWorkspace
  });
  return { handoff, handoffWorkspace };
}
