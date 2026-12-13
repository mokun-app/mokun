/**
 * Running a form before it is a saved automation: a dry run of the form as it
 * is on screen (nothing is written) and "create and simulate" (saved first, so
 * the dry run looks at the saved one). Both go where the draft's home is: its
 * project, else the chats without a project; the code runtime has no home and
 * runs in the project on screen.
 */

import { useCallback } from "react";
import type { AgentsApi, AgentsResult } from "../application/agents-api.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { draftToDefinition, type AgentDraft } from "../domain/agent-editor.js";
import type { AgentListing } from "../domain/agents.js";
import { draftProjectId, runProjectIdOf } from "./agent-run-target.js";
import type { SaveOptions } from "./use-agent-write-commands.js";

export function useDraftRunCommands(input: {
  api: AgentsApi;
  listing: AgentListing | null;
  /** The Code tab: a code runtime is in front. */
  triggersHidden: boolean;
  /** The project on screen (the listing's), for a form with no home. */
  screenProjectId: string | null;
  load: () => Promise<AgentListing | null>;
  projects: () => readonly ChatProjectSummary[];
  openChat: (sessionId: string, target: string | null) => Promise<string | null>;
  onSave: (
    draft: AgentDraft,
    onSaved?: (digest?: string) => void,
    options?: SaveOptions
  ) => Promise<string | null>;
}): {
  onDryRun: (draft: AgentDraft) => Promise<AgentsResult<string>>;
  onCreateAndSimulate: (
    draft: AgentDraft,
    report: (message: string) => void
  ) => Promise<string | null>;
} {
  const { api, listing, triggersHidden, screenProjectId, load, projects, openChat, onSave } = input;
  const homeChoice = !triggersHidden;
  const addressOf = useCallback(
    (draft: AgentDraft): string | null =>
      homeChoice ? draftProjectId(draft, projects()) : screenProjectId,
    [homeChoice, projects, screenProjectId]
  );

  /** The form as it is on screen, run without saving: nothing is written, no trust is needed. */
  const onDryRun = useCallback(
    async (draft: AgentDraft): Promise<AgentsResult<string>> => {
      const started = await api.run({
        name: draft.handle,
        projectId: addressOf(draft),
        dryRun: true,
        draft: {
          definition: draftToDefinition(draft, { triggersHidden }),
          scope: draft.scope
        }
      });
      if (started.ok) void load();
      return started;
    },
    [api, addressOf, triggersHidden, load]
  );

  /** Creating is saving: the saved agent is what the dry run then looks at. */
  const onCreateAndSimulate = useCallback(
    async (draft: AgentDraft, report: (message: string) => void): Promise<string | null> => {
      const failure = await onSave(draft, undefined, { create: true });
      if (failure !== null) return failure;
      const address = addressOf(draft);
      const started = await api.run({ name: draft.handle, projectId: address, dryRun: true });
      if (!started.ok) {
        report(started.error);
        return null;
      }
      void load();
      const target = homeChoice
        ? address
        : runProjectIdOf({ source: draft.scope }, listing, projects());
      return openChat(started.value, target);
    },
    [onSave, api, addressOf, homeChoice, load, listing, openChat, projects]
  );
  return { onDryRun, onCreateAndSimulate };
}
