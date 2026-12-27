/**
 * The agent routes the editor only reads from: the describe -> draft call, the
 * grants sentence with its sections and edits, a trigger preview and the
 * keep-alive plan (`packages/runtime/src/agent/agent-runs/agents-wire.ts`). Decoded by the
 * `domain/` readers; a failure is a message, never a throw.
 */

import { triggerForFile } from "../domain/agent-editor.js";
import { readHandleAnswer, type AgentHandleAnswer } from "../domain/agent-handle-answer.js";
import { readTriggerPreview, type TriggerPreviewView } from "../domain/agent-dry-run.js";
import { readKeepAlivePlan, type KeepAlivePlan } from "../domain/agent-keep-alive.js";
import {
  readEditedGrants,
  readGrantsDescription,
  type GrantChange,
  type GrantsDescriptionView
} from "../domain/agent-grant-sections.js";
import {
  readModelServing,
  type AgentModelRef,
  type AgentTrigger,
  type ModelServingView
} from "../domain/agents.js";
import { readAgentDraft, type AgentDraftView } from "../domain/agent-draft-view.js";
import { readWorkflowSummaries } from "../domain/browser-pane.js";
import { readSkillChoices, type AgentSkillChoice } from "../domain/agent-skills.js";
import { readModelThinking, type ModelThinkingView } from "../domain/model-thinking.js";
import { isRecord } from "../domain/is-record.js";
import { activeUiLocale, uiText } from "../i18n/ui-text.js";
import {
  failure,
  homeParam,
  projectParam,
  type AgentsExecutor,
  type AgentsResult
} from "./agents-api-support.js";

export type { AgentHandleAnswer, GrantsDescriptionView };

export interface AgentLookupsApi {
  /**
   * The runtime's verdict on a handle (ASCII, valid, unique among the agents the project sees);
   * without `handle` it offers one for the title. `projectId` null = the chats without a
   * project, absent = the project on screen.
   */
  suggestName(
    title: string,
    projectId: string | null | undefined,
    handle?: string
  ): Promise<AgentsResult<AgentHandleAnswer>>;
  /** Describe -> draft: one model call; nothing is saved. A failure means "use the plain pre-fill". */
  draft(text: string, projectId: string | null): Promise<AgentsResult<AgentDraftView>>;
  /** The grants as one sentence in the UI language, with the rules by section. */
  /** With `saved`, the answer also says how `grants` differ from it. */
  describeGrants(
    grants: readonly string[],
    saved?: readonly string[]
  ): Promise<AgentsResult<GrantsDescriptionView>>;
  /** Validates a trigger the way a definition file is read, words it and lists the next runs. */
  previewTrigger(trigger: AgentTrigger): Promise<AgentsResult<TriggerPreviewView>>;
  /** Applies one edit to a grant list; the runtime owns the rule grammar. */
  editGrants(grants: readonly string[], change: GrantChange): Promise<AgentsResult<string[]>>;
  /** The installed skills a definition may list (the catalog the chat's skill picker reads). */
  skills(): Promise<AgentsResult<AgentSkillChoice[]>>;
  /** Names of the saved Abläufe (`browserPaneWorkflows`). */
  flows(): Promise<AgentsResult<string[]>>;
  /** Where the model is served and how many requests its server decodes at once. */
  servingSlots(model: AgentModelRef): Promise<AgentsResult<ModelServingView>>;
  /** The thinking levels the model offers, worded in the UI language. */
  thinkingLevels(model: AgentModelRef): Promise<AgentsResult<ModelThinkingView>>;
  /** Which of `paths` to keep a runtime for, at most `slots` (GUI-server route). */
  scheduledWorkspaces(
    paths: readonly string[],
    slots: number
  ): Promise<AgentsResult<KeepAlivePlan>>;
}

async function suggestName(
  execute: AgentsExecutor,
  title: string,
  projectId: string | null | undefined,
  handle: string | undefined
): Promise<AgentsResult<AgentHandleAnswer>> {
  const outcome = await execute("suggestAgentName", {
    title,
    ...homeParam(projectId),
    ...(handle === undefined ? {} : { handle })
  });
  const answer = outcome.kind === "ok" ? readHandleAnswer(outcome.result) : null;
  return answer
    ? { ok: true, value: answer }
    : { ok: false, error: failure(outcome, uiText("agents.errors.load")) ?? "" };
}

const describeParams = (grants: readonly string[], saved?: readonly string[]) => ({
  grants: [...grants],
  ...(saved ? { saved: [...saved] } : {}),
  locale: activeUiLocale
});

export function createAgentLookups(execute: AgentsExecutor): AgentLookupsApi {
  return {
    suggestName: (title, projectId, handle) => suggestName(execute, title, projectId, handle),
    async draft(text, projectId) {
      const outcome = await execute("draftAgent", {
        text,
        ...projectParam(projectId),
        locale: activeUiLocale
      });
      const error = failure(outcome, uiText("agents.draft.failed"));
      const draft = outcome.kind === "ok" ? readAgentDraft(outcome.result) : null;
      return error === null && draft
        ? { ok: true, value: draft }
        : { ok: false, error: error ?? uiText("agents.draft.failed") };
    },
    async describeGrants(grants, saved) {
      const outcome = await execute("describeAgentGrants", describeParams(grants, saved));
      const error = failure(outcome, uiText("agents.permissions.failed"));
      const described = outcome.kind === "ok" ? readGrantsDescription(outcome.result) : null;
      return error === null && described
        ? { ok: true, value: described }
        : { ok: false, error: error ?? uiText("agents.permissions.failed") };
    },
    async editGrants(grants, change) {
      const outcome = await execute("editAgentGrants", { grants: [...grants], change });
      const edited = outcome.kind === "ok" ? readEditedGrants(outcome.result) : null;
      if (edited) return { ok: true, value: edited };
      // A refused change carries the runtime's sentence in the UI language: shown as it is.
      const refused =
        outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result.error : null;
      return {
        ok: false,
        error:
          typeof refused === "string" && refused !== ""
            ? refused
            : (failure(outcome, uiText("agents.permissions.failed")) ??
              uiText("agents.permissions.failed"))
      };
    },
    async previewTrigger(trigger) {
      const outcome = await execute("previewAgentTrigger", {
        trigger: triggerForFile(trigger),
        locale: activeUiLocale
      });
      const preview = outcome.kind === "ok" ? readTriggerPreview(outcome.result) : null;
      return preview
        ? { ok: true, value: preview }
        : { ok: false, error: failure(outcome, uiText("agents.trigger.previewFailed")) ?? "" };
    },
    async skills() {
      const outcome = await execute("listSkills", undefined);
      const skills = outcome.kind === "ok" ? readSkillChoices(outcome.result) : null;
      return skills
        ? { ok: true, value: skills }
        : { ok: false, error: failure(outcome, uiText("agents.skills.failed")) ?? "" };
    },
    async flows() {
      const outcome = await execute("browserPaneWorkflows", {});
      return outcome.kind === "ok"
        ? { ok: true, value: readWorkflowSummaries(outcome.result).map((flow) => flow.name) }
        : { ok: false, error: failure(outcome, uiText("agents.editor.workflowFailed")) ?? "" };
    },
    async servingSlots(model) {
      const outcome = await execute("getModelServingSlots", {
        provider: model.provider,
        model: model.id
      });
      const serving = outcome.kind === "ok" ? readModelServing(outcome.result) : null;
      return serving
        ? { ok: true, value: serving }
        : { ok: false, error: failure(outcome, uiText("agents.errors.load")) ?? "" };
    },
    async thinkingLevels(model) {
      const outcome = await execute("getThinkingVariants", {
        modelId: model.id,
        provider: model.provider
      });
      const thinking = outcome.kind === "ok" ? readModelThinking(outcome.result) : null;
      return thinking
        ? { ok: true, value: thinking }
        : { ok: false, error: failure(outcome, uiText("agents.errors.load")) ?? "" };
    },
    async scheduledWorkspaces(paths, slots) {
      const outcome = await execute("listScheduledWorkspaces", { paths: [...paths], slots });
      const plan = outcome.kind === "ok" ? readKeepAlivePlan(outcome.result) : null;
      return plan
        ? { ok: true, value: plan }
        : { ok: false, error: failure(outcome, uiText("agents.keepAlive.failed")) ?? "" };
    }
  };
}
