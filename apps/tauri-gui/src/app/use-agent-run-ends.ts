/**
 * The settled unattended runs the window may notify about: the status of the runtime serving it
 * (a chat space or a code workspace) and, while a code project is in front, the background
 * chat-space runtime's. Both are the runtime's own list (`recentEnds`); a status that has not
 * arrived is null so its first answer can serve as the baseline.
 */

import { useMemo } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import { readAgentsStatus, type AgentRunEndView } from "../domain/agents.js";
import type { CapabilityState } from "../domain/capabilities.js";
import {
  useAttentionNotifications,
  type AgentRunEnds,
  type ChatTitleCatalog
} from "./use-attention-notifications.js";

/** Names the chat space's own runtime among the sources whose first status is a baseline. */
const CHAT_SPACE_SOURCE = "chat-space";

export function useAgentRunEnds(
  view: ShellChatView,
  backgroundEnds: readonly AgentRunEndView[] | null
): AgentRunEnds {
  const statusValue = view.stream.scalars.agentsStatus;
  // A runtime that has sent no status yet is not an empty one: its first real answer is the baseline.
  const ready = view.connection === "ready" && statusValue !== undefined;
  return useMemo(() => {
    if (!ready) return { foreground: null, background: backgroundEnds };
    const status = readAgentsStatus(statusValue);
    return {
      foreground: { source: status.workspace ?? CHAT_SPACE_SOURCE, ends: status.recentEnds },
      background: backgroundEnds
    };
  }, [ready, statusValue, backgroundEnds]);
}

/** Chat and agent-run notifications of the window: the runtime's own lists feed one hook. */
export function useAgentRunNotifications(
  view: ShellChatView,
  capability: CapabilityState,
  catalog: ChatTitleCatalog,
  backgroundEnds: readonly AgentRunEndView[] | null
): void {
  const agentRuns = useAgentRunEnds(view, backgroundEnds);
  useAttentionNotifications(view, capability, catalog, undefined, agentRuns);
}
