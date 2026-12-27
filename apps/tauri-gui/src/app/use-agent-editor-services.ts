/**
 * The editor's runtime lookups, as plain async functions over
 * `application/agents-api.ts`: the grants sentence and their edits,
 * trigger previews (validation, wording, next runs — the client keeps no cron
 * parser) and the describe -> draft call. Every failure is a null: the editor
 * degrades to what it can show without the answer.
 */

import { useMemo } from "react";
import type {
  AgentHandleAnswer,
  GrantsDescriptionView
} from "../application/agents-lookups-api.js";
import type { AgentsApi } from "../application/agents-api.js";
import type { GrantChange } from "../domain/agent-grant-sections.js";
import type { TriggerPreviewView } from "../domain/agent-dry-run.js";
import type { AgentSkillChoice } from "../domain/agent-skills.js";
import type { AgentDraftView } from "../domain/agent-draft-view.js";
import type { AgentTrigger } from "../domain/agents.js";

export interface AgentEditorServices {
  describeGrants: (
    grants: readonly string[],
    saved?: readonly string[]
  ) => Promise<GrantsDescriptionView | null>;
  /** One edit of a grant list, applied by the runtime; `{ error }` is the runtime's refusal in words, null an unreadable failure. */
  editGrants: (
    grants: readonly string[],
    change: GrantChange
  ) => Promise<string[] | { error: string } | null>;
  previewTrigger: (trigger: AgentTrigger) => Promise<TriggerPreviewView | null>;
  /** The installed skills; null on a failure. */
  listSkills: () => Promise<AgentSkillChoice[] | null>;
  /** Names of the saved Abläufe; null on a failure. */
  listFlows: () => Promise<string[] | null>;
  /** A model draft of the description; null means "use the plain pre-fill". */
  draftFromText: (text: string) => Promise<AgentDraftView | null>;
  /**
   * The runtime's verdict on `handle` with a free one, or a free one for the title. `home` is the
   * project the agent will live in (null: none; absent: the one on screen). Null when the route
   * cannot answer.
   */
  suggestName: (
    title: string,
    handle?: string,
    home?: string | null
  ) => Promise<AgentHandleAnswer | null>;
}

export function createAgentEditorServices(
  api: AgentsApi,
  projectId: string | null
): AgentEditorServices {
  return {
    describeGrants: async (grants, saved) => {
      const result = await api.describeGrants(grants, saved);
      return result.ok ? result.value : null;
    },
    editGrants: async (grants, change) => {
      const result = await api.editGrants(grants, change);
      return result.ok ? result.value : { error: result.error };
    },
    previewTrigger: async (trigger) => {
      const result = await api.previewTrigger(trigger);
      return result.ok ? result.value : null;
    },
    listSkills: async () => {
      const result = await api.skills();
      return result.ok ? result.value : null;
    },
    listFlows: async () => {
      const result = await api.flows();
      return result.ok ? result.value : null;
    },
    draftFromText: async (text) => {
      const result = await api.draft(text, projectId);
      return result.ok ? result.value : null;
    },
    suggestName: async (title, handle, home) => {
      const target = home === undefined ? (projectId ?? undefined) : home;
      const result = await api.suggestName(title, target, handle);
      return result.ok ? result.value : null;
    }
  };
}

export function useAgentEditorServices(
  api: AgentsApi,
  projectId: string | null
): AgentEditorServices {
  return useMemo(() => createAgentEditorServices(api, projectId), [api, projectId]);
}
