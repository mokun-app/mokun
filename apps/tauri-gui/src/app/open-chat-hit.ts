/**
 * What opening a chat search hit does — the one routing the ⌘K palette and the
 * Archive page share: a chat of the served project is selected in place, a
 * chat of another chat project is shown through that project, and from the
 * Code or Design tab the Chat tab opens the project first (those runtimes
 * cannot serve the chat). Built on `focusChatInProject`, the Library's
 * "Go to chat".
 */

import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { aimAtMessage } from "../features/chat/transcript-aim.js";
import { paletteOpenPlan, type SearchHit } from "../features/search/search-palette-model.js";
import { focusChatInProject } from "./use-library-commands.js";

export interface OpenChatContext {
  chatStore: ChatStore;
  /** The Chat tab is on screen (not Code, not Design). */
  inChatTab: boolean;
  /** The chat project the Chat tab serves (null: none). */
  activeProjectId: string | null;
  displayedSessionId: string | null;
  projects: readonly ChatProjectSummary[];
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  /** Back to the chat from a destination page. */
  leave: () => void;
  toChatTab: () => void;
}

/** Serve chat project `projectId` in the Chat tab. */
export function showProject(context: OpenChatContext, projectId: string): void {
  const project = context.projects.find((entry) => entry.id === projectId);
  if (!project?.workspaceRoot) return;
  context.toChatTab();
  context.leave();
  context.openChatProject(project.workspaceRoot, project.name);
}

/** Chat `sessionId` of `projectId`: focused where the chat runtime serves it now, else its project opens. */
export function focusChat(context: OpenChatContext, sessionId: string, projectId: string): void {
  if (!context.inChatTab) {
    showProject(context, projectId);
    return;
  }
  void focusChatInProject(
    {
      chatStore: context.chatStore,
      activeProjectId: context.activeProjectId,
      projects: context.projects,
      selectSession: context.selectSession,
      openChatProject: context.openChatProject,
      leave: context.leave
    },
    sessionId,
    projectId
  );
}

/** Open a chat hit (live or archived) the way the palette and the Archive page both do. */
export function openChatHit(context: OpenChatContext, hit: SearchHit): void {
  const plan = paletteOpenPlan(hit, {
    activeProjectId: context.inChatTab ? context.activeProjectId : null,
    displayedSessionId: context.displayedSessionId
  });
  if (hit.messageId) aimAtMessage(hit.sessionId ?? hit.id, hit.messageId);
  if (plan.kind === "chat") {
    context.leave();
    void context.selectSession(plan.sessionId);
  } else if (plan.kind === "project-chat") {
    focusChat(context, plan.sessionId, plan.projectId);
  }
}
