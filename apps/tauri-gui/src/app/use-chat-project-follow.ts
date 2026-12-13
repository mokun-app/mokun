/**
 * The Chat tab's active project follows the open chat: a runtime that serves
 * every chat project at once focuses a chat of any of them, so the settings
 * panes, the library and the agents follow the project of the chat on screen.
 * It acts once per (chat, project) pair — a project the user picked on its
 * own (its settings) is not pulled back to the old chat.
 */

import { useEffect, useRef } from "react";
import type { ChatProjectSummary, SessionSummary } from "../application/session-store.js";
import { projectToFollow } from "../features/sessions/chat-project-tree.js";

export function useChatProjectFollow(input: {
  enabled: boolean;
  selectedSessionId: string | null;
  sessions: readonly SessionSummary[];
  projects: readonly ChatProjectSummary[];
  /** The folder the window serves. */
  workspaceRoot: string;
  openChatProject: (root: string, name: string) => void;
}): void {
  const { enabled, selectedSessionId, sessions, projects, workspaceRoot, openChatProject } = input;
  const row = selectedSessionId ? sessions.find((s) => s.id === selectedSessionId) : undefined;
  const key = row?.projectId ? `${row.id}\u0000${row.projectId}` : null;
  const followed = useRef<string | null>(null);
  const latest = useRef({ row, projects, workspaceRoot, openChatProject });
  latest.current = { row, projects, workspaceRoot, openChatProject };
  useEffect(() => {
    if (!enabled || key === null || followed.current === key) return;
    const current = latest.current;
    // Without the project index there is nothing to match yet; the next change of the list retries.
    if (current.projects.length === 0) return;
    followed.current = key;
    const project = projectToFollow(current.row ?? null, current.projects, current.workspaceRoot);
    if (project?.workspaceRoot) current.openChatProject(project.workspaceRoot, project.name);
  }, [enabled, key, projects.length]);
}
