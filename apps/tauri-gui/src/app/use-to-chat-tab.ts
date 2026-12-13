/**
 * "Switch to the Chat tab": what the palette's and the Archive page's actions
 * do before they open a Chat-tab destination or a chat project from the Code
 * or Design tab.
 */

import type { Dispatch, SetStateAction } from "react";
import { useCallback, useRef } from "react";
import { persistSurface, type AppShellState } from "../application/app-shell-store.js";
import type { ShellChatView } from "../application/chat-store.js";
import { shellClientSurfaceSelected } from "../application/design-shell.js";
import type { ChatProjectSummary } from "../application/session-store.js";

export interface ToChatTabInput {
  shell: Pick<AppShellState, "surface" | "designTab">;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  view: ShellChatView;
  /** The window's workspace (`ChatProjectFacts.appRoot`). */
  workspaceRoot: string;
  projects: readonly ChatProjectSummary[];
}

export function useToChatTab(input: ToChatTabInput): () => void {
  const latest = useRef(input);
  latest.current = input;
  return useCallback((): void => {
    const current = latest.current;
    if (current.shell.surface === "chat" && !current.shell.designTab) return;
    persistSurface("chat");
    current.setShell((prev) =>
      shellClientSurfaceSelected(prev, "chat", {
        liveRoot: current.view.stream.workspaceRoot,
        appRoot: current.workspaceRoot,
        projects: current.projects
      })
    );
  }, []);
}
