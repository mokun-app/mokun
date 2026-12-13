/**
 * Where an agent's run lives and how its chat is opened: the project an
 * agent's commands address (its own `projectId`, else the served listing's),
 * the chat space a run is put in, and focusing that chat. Shared by the Agents
 * page, the tray and outside links.
 */

import type { ChatProjectSummary } from "../application/session-store.js";
import { placeOf, type AgentDraft } from "../domain/agent-editor.js";
import type { AgentListing, AgentView } from "../domain/agents.js";
import type { AgentsCommandsInput } from "./use-agents-commands.js";
import { focusChatInProject } from "./use-library-commands.js";

/** The project an agent's commands address: its own (`AgentSummaryWire.projectId`), else the listing's. */
export function agentProjectId(
  agent: Pick<AgentView, "projectId">,
  listing: Pick<AgentListing, "projectId"> | null
): string | null {
  return agent.projectId ?? listing?.projectId ?? null;
}

/** The chat project a run of `agent` lives in: app-wide agents run in the shared chat space. */
export function runProjectIdOf(
  agent: Pick<AgentView, "source" | "projectId">,
  listing: AgentListing | null,
  projects: readonly ChatProjectSummary[]
): string | null {
  if (agent.source === "user") {
    return projects.find((project) => project.isSharedChatSpace)?.id ?? listing?.projectId ?? null;
  }
  return agentProjectId(agent, listing);
}

/** The chat project a draft's runs live in: its home project, else the shared chat space. */
export function draftProjectId(
  draft: Pick<AgentDraft, "scope" | "homeProjectId">,
  projects: readonly ChatProjectSummary[]
): string | null {
  const home = placeOf(draft).homeProjectId;
  return home ?? projects.find((project) => project.isSharedChatSpace)?.id ?? null;
}

export type RunChatOpener = Pick<
  AgentsCommandsInput,
  "chatStore" | "activeProjectId" | "projects" | "selectSession" | "openChatProject" | "leave"
>;

/** Opens a run's chat: in the served project directly, else through the project switch. */
export async function openRunChat(
  input: RunChatOpener,
  sessionId: string,
  target: string | null
): Promise<string | null> {
  if (target === null || target === input.activeProjectId) {
    input.leave();
    await input.selectSession(sessionId);
    return null;
  }
  return focusChatInProject(
    {
      chatStore: input.chatStore,
      activeProjectId: input.activeProjectId,
      projects: input.projects,
      selectSession: input.selectSession,
      openChatProject: input.openChatProject,
      leave: input.leave
    },
    sessionId,
    target
  );
}
