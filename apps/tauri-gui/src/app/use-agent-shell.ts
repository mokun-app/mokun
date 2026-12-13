/**
 * The agent parts of the native shell on Windows and Linux: outside links (`mokun://agent/run`),
 * the host time zone and the tray with its quit question. They share the project the window
 * serves and whether a code project is in front.
 */

import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import type { useCodeKeepAlive } from "./use-code-keep-alive.js";
import { useAgentDeepLink } from "./use-agent-deep-link.js";
import { useHostTimeZone } from "./use-host-time-zone.js";
import { useTraySync } from "./use-tray-sync.js";

export function useAgentShell(input: {
  enabled: boolean;
  chatStore: ChatStore;
  view: ShellChatView;
  workspaceRoot: string;
  projects: readonly ChatProjectSummary[];
  codeInFront: boolean;
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  destinations: Pick<ChatDestinationCommands, "leave" | "openAgentEditor">;
  codeKeepAlive: ReturnType<typeof useCodeKeepAlive>;
}) {
  const { chatStore, view, workspaceRoot, projects, destinations, codeKeepAlive } = input;
  const activeProjectId =
    projects.find((project) => project.workspaceRoot === workspaceRoot)?.id ?? null;
  const shared = {
    enabled: input.enabled,
    chatStore,
    view,
    projects,
    activeProjectId,
    codeInFront: input.codeInFront,
    selectSession: input.selectSession,
    openChatProject: input.openChatProject,
    leave: destinations.leave
  };
  const agentLink = useAgentDeepLink({
    ...shared,
    workspaceRoot,
    reviewAgent: destinations.openAgentEditor
  });
  useHostTimeZone({ chatStore, ready: view.connection === "ready" });
  const quitPrompt = useTraySync({
    ...shared,
    extraKeepAlive: codeKeepAlive.active,
    backgroundTray: codeKeepAlive.chatTray,
    openAgentCheck: (name) => destinations.openAgentEditor(name, { showCheck: true }),
    notify: agentLink.showNotice
  });
  return { agentLink, quitPrompt };
}
