/**
 * The Agents page's Results inbox: `listAgentInbox` for the chosen filter
 * while the page is on screen, reloaded when the runtime's `agentsStatus`
 * scalar moves (a run finished, a result was opened). It lists every project
 * by default, the scope of the sidebar badge (`unreadCount` is global); the
 * "This project" chip narrows it to the served project. Which runs are unread,
 * quiet or problems is the runtime's; this only asks and hands the list over.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentsApi } from "../application/agents-api.js";
import type { AgentInboxFilter } from "../domain/agent-inbox.js";
import type { AgentRunView } from "../domain/agents.js";

export type AgentInboxScope = "all" | "project";

export interface AgentsInbox {
  filter: AgentInboxFilter;
  scope: AgentInboxScope;
  /** The chip is offered only when a chat project is served. */
  canNarrow: boolean;
  onScope: (scope: AgentInboxScope) => void;
  /** null until the first answer for the current filter. */
  runs: AgentRunView[] | null;
  error: string | null;
  onFilter: (filter: AgentInboxFilter) => void;
}

export function useAgentsInbox(
  api: AgentsApi,
  active: boolean,
  ready: boolean,
  statusValue: unknown,
  activeProjectId: string | null
): AgentsInbox {
  const [filter, setFilter] = useState<AgentInboxFilter>("all");
  const [chosen, setScope] = useState<AgentInboxScope>("all");
  const canNarrow = activeProjectId !== null;
  const scope: AgentInboxScope = canNarrow ? chosen : "all";
  const projectId = scope === "project" ? activeProjectId : null;
  const [runs, setRuns] = useState<AgentRunView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const id = ++request.current;
    const result = await api.inbox(filter, projectId);
    if (id !== request.current) return;
    if (result.ok) {
      setRuns(result.value);
      setError(null);
    } else {
      setError(result.error);
    }
  }, [api, filter, projectId]);

  // Another scope or filter is another list: start quiet.
  useEffect(() => {
    setRuns(null);
    setError(null);
  }, [filter, projectId, api]);

  useEffect(() => {
    if (!active || !ready) return;
    void load();
  }, [active, ready, load, statusValue]);

  return { filter, scope, canNarrow, onScope: setScope, runs, error, onFilter: setFilter };
}
