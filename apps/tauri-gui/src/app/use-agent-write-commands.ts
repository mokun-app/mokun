/**
 * The Agents page's commands that write or start: save (and the trust card
 * right after a save that left powers untrusted), test and dry runs, creating
 * with a simulation, delete, pause. Each addresses the agent's own project
 * (`agentProjectId`). The runtime owns every rule; this only sends and reloads.
 */

import { useCallback, useState } from "react";
import type { AgentsApi, SavePrecondition } from "../application/agents-api.js";
import { placeOf, type AgentPlace } from "../domain/agent-editor.js";
import { saveDraftAtHome } from "./agent-draft-save.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { draftToDefinition, type AgentDraft } from "../domain/agent-editor.js";
import type { AgentListing, AgentView } from "../domain/agents.js";
import type { StartPorts } from "./agent-chat-space-run.js";
import { agentProjectId, draftProjectId } from "./agent-run-target.js";
import { useDraftRunCommands } from "./use-agent-draft-runs.js";
import type { AgentsCommands } from "./use-agents-commands.js";
import { usePauseCommands, useRunAndOpen } from "./use-agent-run-commands.js";

/** What a save may be conditional on, and who hears that the runtime refused the condition. */
export interface SaveOptions extends SavePrecondition {
  /** The runtime refused the condition; the message returned from the save stands for the generic one. */
  onRefused?: (code: "agent_changed" | "agent_exists") => void;
  /** The save moved the file to another home before it failed: the editor's place is the new one. */
  onMoved?: (place: AgentPlace) => void;
}

export interface WriteCommandsInput {
  api: AgentsApi;
  listing: AgentListing | null;
  triggersHidden: boolean;
  /** Reloads the listing and resolves to it (null when it could not be read). */
  load: () => Promise<AgentListing | null>;
  /** The Code tab: a code runtime is in front, so a chat-space agent's run starts in the background one. */
  ports: StartPorts;
  projects: () => readonly ChatProjectSummary[];
  openChat: (sessionId: string, target: string | null) => Promise<string | null>;
  /** A deleted agent's remembered "links may start it" must not outlive it. */
  revokeLink: (agent: AgentView) => void;
}

type WriteCommands = Pick<
  AgentsCommands,
  | "onSave"
  | "onDelete"
  | "onTestRun"
  | "onSaveAndRun"
  | "onRunSaved"
  | "onDryRun"
  | "onCreateAndSimulate"
  | "onRunNow"
  | "onSetPaused"
  | "onSetAllPaused"
>;

export function useAgentWriteCommands(input: WriteCommandsInput): {
  commands: WriteCommands;
  trustReview: string | null;
  clearTrustReview: () => void;
} {
  const { api, listing, triggersHidden, load, ports, projects, openChat, revokeLink } = input;
  const projectId = listing?.projectId ?? null;
  // The Chat tab names a home for every automation; the code runtime's belong to its workspace.
  const homeChoice = !triggersHidden;
  const [trustReview, setTrustReview] = useState<string | null>(null);

  const onSave = useCallback(
    async (
      draft: AgentDraft,
      onSaved?: (digest?: string) => void,
      options: SaveOptions = {}
    ): Promise<string | null> => {
      const definition = draftToDefinition(draft, { triggersHidden });
      const { onRefused, onMoved, ...precondition } = options;
      const result = await saveDraftAtHome(api, {
        draft,
        definition,
        precondition,
        homeChoice,
        screenProjectId: projectId ?? undefined,
        onMoved
      });
      if (!result.ok) {
        if (result.errorCode === "agent_changed" || result.errorCode === "agent_exists") {
          onRefused?.(result.errorCode);
        }
        return result.error;
      }
      // The agent exists now, whatever the reload and the run do next. Its digest is the one the
      // editor holds from here on: the next save is conditional on it.
      const reloaded = await load();
      const place = placeOf(draft);
      const written = reloaded?.agents.find(
        (agent) =>
          agent.name === draft.handle &&
          agent.source === draft.scope &&
          (!homeChoice || agent.homeProjectId === place.homeProjectId)
      );
      onSaved?.(written?.trustDigest);
      // Powers nobody trusted yet: show the trust card at once instead of a silent "saved".
      const trust = result.value.trust;
      if (trust !== undefined && trust !== "trusted") setTrustReview(draft.handle);
      return null;
    },
    [api, projectId, triggersHidden, homeChoice, load]
  );

  const runAndOpen = useRunAndOpen({ ports, listing, triggersHidden, load, openChat, projects });

  const onSaveAndRun = useCallback(
    async (
      draft: AgentDraft,
      test: boolean,
      onSaved?: (digest?: string) => void,
      options?: SaveOptions
    ): Promise<string | null> => {
      const failure = await onSave(draft, onSaved, options);
      if (failure !== null) return failure;
      const home = homeChoice ? draftProjectId(draft, projects()) : null;
      return runAndOpen(
        {
          name: draft.handle,
          source: draft.scope,
          title: draft.title,
          ...(home ? { projectId: home } : {})
        },
        test
      );
    },
    [onSave, runAndOpen, homeChoice, projects]
  );

  const onTestRun = useCallback(
    (
      draft: AgentDraft,
      onSaved?: (digest?: string) => void,
      options?: SaveOptions
    ): Promise<string | null> => onSaveAndRun(draft, true, onSaved, options),
    [onSaveAndRun]
  );

  const { onDryRun, onCreateAndSimulate } = useDraftRunCommands({
    api,
    listing,
    triggersHidden,
    screenProjectId: projectId,
    load,
    projects,
    openChat,
    onSave
  });

  const onDelete = useCallback(
    async (agent: AgentView): Promise<string | null> => {
      const result = await api.remove({
        scope: agent.source === "user" ? "user" : "project",
        projectId: agentProjectId(agent, listing),
        name: agent.name
      });
      if (!result.ok) return result.error;
      revokeLink(agent);
      await load();
      return null;
    },
    [api, listing, load, revokeLink]
  );

  const { onSetPaused, onSetAllPaused } = usePauseCommands({ api, listing, load });

  return {
    commands: {
      onSave,
      onDelete,
      onTestRun,
      onSaveAndRun,
      onRunSaved: runAndOpen,
      onDryRun,
      onCreateAndSimulate,
      onRunNow: (agent) => runAndOpen(agent, false),
      onSetPaused,
      onSetAllPaused
    },
    trustReview,
    clearTrustReview: () => setTrustReview(null)
  };
}
