/**
 * What a spawn runs on and in: the model rule for this spawn and the session
 * built from the brief, the named definition and the parent's facts.
 */

import type {
  OpenAICompatibleGateway,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import type { SpawnSubAgentArgs } from "../../skills/sub-agent-tool-args.js";
import type { ProjectHookRunner } from "../hooks/project-hooks.js";
import { generateSubAgentName } from "../presentation/name-generator.js";
import { findSubAgentDefinition, type SubAgentDefinition } from "../sub-agent/agent-definitions.js";
import type { readSubAgentContextFiles } from "../sub-agent/sub-agent-context-files.js";
import { createSubAgentSession, type SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import {
  resolveSubAgentModelPick,
  type SubAgentModelPick,
  type SubAgentModelServing
} from "../sub-agent/sub-agent-model-pick.js";
import type { ModelSelectionResult, SubAgentConfig, ToolDescriptor } from "../sub-agent/types.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ResolveCapabilityCall } from "./capability-call-admission.js";
import type { SubAgentCallContext } from "./sub-agent-run-report.js";

/** The model rule for this spawn; `pick` is set only for a model other than the chat's. */
export function resolveSpawnServing(
  serving: SubAgentModelServing | undefined,
  definitions: readonly SubAgentDefinition[],
  args: SpawnSubAgentArgs,
  context: SubAgentCallContext
): { pick?: SubAgentModelPick } | { error: string } {
  if (!serving) return {};
  const main = serving.mainPick();
  const resolved = resolveSubAgentModelPick({
    requested: args.model,
    requestedProvider: args.provider,
    definitionModel: findSubAgentDefinition(definitions, args.agentName)?.model,
    main,
    catalog: serving.catalog,
    userTexts: context.userTexts ?? []
  });
  if ("error" in resolved) return resolved;
  const { provider, model } = resolved.pick;
  if (provider === main.provider && model === main.model) return {};
  return { pick: { ...resolved.pick, onChatProvider: provider === main.provider } };
}

/** The config of a run on another model: its model, its provider's probe and its window's budget. */
function pickServingConfig(
  pick: { provider: string; model: string },
  serving: SubAgentModelServing | undefined,
  prepare: PrepareServingModel | undefined
) {
  const promptTokens = serving?.maxPromptTokensFor(pick);
  return {
    modelForRole: (role: ModelRole): Promise<ModelSelectionResult> =>
      Promise.resolve({ role, modelId: pick.model, source: "session" as const }),
    ...(prepare
      ? {
          prepareServingModel: ((role, modelId, options) =>
            prepare(role, modelId, {
              ...options,
              provider: pick.provider
            })) as PrepareServingModel
        }
      : {}),
    ...(promptTokens !== undefined ? { maxPromptTokens: promptTokens } : {})
  };
}

/** What a new session takes from the orchestrator that spawns it. */
export interface SpawnSessionHost {
  orchestratorId: string;
  workspaceRoot: string;
  parentTools: ToolDescriptor[];
  toolMiddlewares: ToolMiddleware[];
  definitions: readonly SubAgentDefinition[];
  hookRunner: Pick<ProjectHookRunner, "preToolUse" | "discard"> | undefined;
  resolveCapabilityCall: ResolveCapabilityCall | undefined;
  modelServing: SubAgentModelServing | undefined;
  roleGateway: ProviderGateway | OpenAICompatibleGateway;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  prepareServingModel: PrepareServingModel | undefined;
  maxPromptTokens: number | undefined;
  getServedContextTokens: SubAgentConfig["getServedContextTokens"];
  skillsContext: string | undefined;
}

/** The session a spawn runs in, built from the brief, the named definition and the parent's facts. */
export function createSpawnSession(
  host: SpawnSessionHost,
  args: SpawnSubAgentArgs,
  context: SubAgentCallContext,
  contextFiles: Awaited<ReturnType<typeof readSubAgentContextFiles>>,
  pick: { provider: string; model: string } | undefined
): SubAgentSession {
  const definition = findSubAgentDefinition(host.definitions, args.agentName);
  const { hookRunner } = host;
  return createSubAgentSession({
    parentId: host.orchestratorId,
    goal: args.prompt,
    contextFiles: contextFiles.embedded,
    ...(contextFiles.listed.length > 0 ? { listedContextFiles: contextFiles.listed } : {}),
    agentType: definition?.agentType ?? args.agentType,
    ...(definition
      ? {
          definition: {
            name: definition.name,
            prompt: definition.prompt,
            ...(definition.tools ? { tools: definition.tools } : {}),
            ...(definition.disallowedTools ? { disallowedTools: definition.disallowedTools } : {})
          }
        }
      : {}),
    parentTools: host.parentTools,
    toolMiddlewares: host.toolMiddlewares,
    ...(hookRunner
      ? {
          preToolUseHook: (call: ProviderToolCall, signal?: AbortSignal) =>
            hookRunner.preToolUse(call, signal),
          releasePreToolUse: (id: string) => hookRunner.discard(id)
        }
      : {}),
    ...(host.resolveCapabilityCall ? { resolveCapabilityCall: host.resolveCapabilityCall } : {}),
    gateway: pick ? host.modelServing!.gatewayForProvider(pick.provider) : host.roleGateway,
    modelForRole: host.modelForRole,
    ...(host.prepareServingModel ? { prepareServingModel: host.prepareServingModel } : {}),
    cwd: host.workspaceRoot,
    name: generateSubAgentName(),
    parentHistorySummary: context.parentHistorySummary,
    ...(context.parentFilesModifiedThisSession
      ? { parentFilesModifiedThisSession: context.parentFilesModifiedThisSession }
      : {}),
    parentFilesModifiedAtSpawn: new Map(context.parentFilesModifiedThisSession ?? []),
    ...(context.parentFileWriteGenerations
      ? { parentFileWriteGenerations: context.parentFileWriteGenerations }
      : {}),
    parentFileWriteGenerationsAtSpawn: new Map(context.parentFileWriteGenerations ?? []),
    ...(host.maxPromptTokens !== undefined ? { maxPromptTokens: host.maxPromptTokens } : {}),
    // The served window is known for the chat's own connection only.
    ...(host.getServedContextTokens && !pick
      ? { getServedContextTokens: host.getServedContextTokens }
      : {}),
    ...(pick ? pickServingConfig(pick, host.modelServing, host.prepareServingModel) : {}),
    ...(context.parentBrief ? { parentBrief: context.parentBrief } : {}),
    ...(host.skillsContext ? { skillsContext: host.skillsContext } : {})
  });
}
