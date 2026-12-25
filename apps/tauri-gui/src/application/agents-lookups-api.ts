/**
 * The agent routes the editor only reads from: the describe -> draft call, the
 * grants sentence with its sections and edits, a trigger preview and the
 * keep-alive plan (`packages/runtime/src/agent/agent-runs/agents-wire.ts`). Decoded by the
 * `domain/` readers; a failure is a message, never a throw.
 */

import { triggerForFile } from "../domain/agent-editor.js";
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
  projectParam,
  type AgentsExecutor,
  type AgentsResult
} from "./agents-api-support.js";

export type { GrantsDescriptionView };

export interface AgentLookupsApi {
  /** A free handle for a title (the runtime's: ASCII, valid, unique among the agents the project sees). */
  suggestName(title: string, projectId: string | null): Promise<AgentsResult<string>>;
  /** Describe -> draft: one model call; nothing is saved. A failure means "use the plain pre-fill". */
  draft(text: string, projectId: string | null): Promise<AgentsResult<AgentDraftView>>;
  /** The grants as one sentence in the UI language, with the rules by section. */
  describeGrants(grants: readonly string[]): Promise<AgentsResult<GrantsDescriptionView>>;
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

export function createAgentLookups(execute: AgentsExecutor): AgentLookupsApi {
  return {
    async suggestName(title, projectId) {
      const outcome = await execute("suggestAgentName", { title, ...projectParam(projectId) });
      const name =
        outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true
          ? outcome.result.name
          : undefined;
      return typeof name === "string" && name !== ""
        ? { ok: true, value: name }
        : { ok: false, error: failure(outcome, uiText("agents.errors.load")) ?? "" };
    },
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
    async describeGrants(grants) {
      const outcome = await execute("describeAgentGrants", {
        grants: [...grants],
        locale: activeUiLocale
      });
      const error = failure(outcome, uiText("agents.permissions.failed"));
      const described = outcome.kind === "ok" ? readGrantsDescription(outcome.result) : null;
      return error === null && described
        ? { ok: true, value: described }
        : { ok: false, error: error ?? uiText("agents.permissions.failed") };
    },
    async editGrants(grants, change) {
      const outcome = await execute("editAgentGrants", { grants: [...grants], change });
      const edited = outcome.kind === "ok" ? readEditedGrants(outcome.result) : null;
      return edited
        ? { ok: true, value: edited }
        : {
            ok: false,
            error:
              failure(outcome, uiText("agents.permissions.failed")) ??
              uiText("agents.permissions.failed")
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
