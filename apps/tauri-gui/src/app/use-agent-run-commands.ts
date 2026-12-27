/**
 * Starting a saved agent and pausing: the commands of the Agents page that do not write a
 * definition. A start goes where the agent's runtime is (`agent-chat-space-run.ts`).
 */

import { useCallback } from "react";
import type { AgentsApi } from "../application/agents-api.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { AgentWriteScope } from "../domain/agent-editor.js";
import type { AgentListing, AgentView } from "../domain/agents.js";
import {
  belongsToChatSpace,
  chatSpaceNotice,
  startRouted,
  type StartPorts
} from "./agent-chat-space-run.js";
import { agentProjectId, runProjectIdOf } from "./agent-run-target.js";
import type { AgentsCommands } from "./use-agents-commands.js";

export function useRunAndOpen(input: {
  ports: StartPorts;
  listing: AgentListing | null;
  /** The Code tab: a code runtime is in front. */
  triggersHidden: boolean;
  load: () => Promise<AgentListing | null>;
  openChat: (sessionId: string, target: string | null) => Promise<string | null>;
  projects: () => readonly ChatProjectSummary[];
}): (
  agent: Pick<AgentView, "name" | "source" | "projectId"> & { title?: string },
  test: boolean
) => Promise<string | null> {
  const { ports, listing, triggersHidden, load, openChat, projects } = input;
  return useCallback(
    async (
      agent: Pick<AgentView, "name" | "source" | "projectId"> & { title?: string },
      test: boolean
    ): Promise<string | null> => {
      const routed = await startRouted(
        ports,
        { name: agent.name, projectId: agentProjectId(agent, listing), test },
        {
          codeInFront: triggersHidden,
          chatSpaceAgent: belongsToChatSpace(agent, listing?.projectId ?? null)
        },
        agent.title ?? agent.name
      );
      if (routed.kind === "failed") return routed.error;
      void load();
      // The chat-space runtime keeps the run; opening its chat here would end it.
      if (routed.kind === "chatSpace") return chatSpaceNotice(routed, agent.title ?? agent.name);
      return openChat(routed.sessionId, runProjectIdOf(agent, listing, projects()));
    },
    [ports, listing, triggersHidden, load, openChat, projects]
  );
}

export function usePauseCommands(input: {
  api: AgentsApi;
  listing: AgentListing | null;
  load: () => Promise<AgentListing | null>;
}): Pick<AgentsCommands, "onSetPaused" | "onSetAllPaused"> {
  const { api, listing, load } = input;
  const onSetPaused = useCallback(
    async (agent: AgentView, paused: boolean): Promise<string | null> => {
      const scope: AgentWriteScope = agent.source === "user" ? "user" : "project";
      const result = await api.setPaused({
        name: agent.name,
        scope,
        projectId: agentProjectId(agent, listing),
        paused
      });
      if (!result.ok) return result.error;
      await load();
      return null;
    },
    [api, listing, load]
  );

  const onSetAllPaused = useCallback(
    async (paused: boolean): Promise<string | null> => {
      const result = await api.setAllPaused(paused);
      if (!result.ok) return result.error;
      await load();
      return null;
    },
    [api, load]
  );
  return { onSetPaused, onSetAllPaused };
}
