/**
 * Config for a freshly created session orchestrator, assembled in named parts
 * (core, serving limits, skills / sub-agents, runtime services, thinking, host
 * callbacks) for `send-composer-orchestrator.ts`.
 */

import type { PreRunTreeSource } from "../orchestrator/types.js";
import { currentRunPreImageText } from "../../checkpoints/checkpoint-previous-version.js";
import { forkSkillSpawnCall, loadSkillCallTarget } from "../skill-fork.js";
import { submitTopicOf } from "../presentation/submit-topic.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { AgentControllerDeps } from "../controller/agent-controller-deps.js";
import type { AgentOrchestratorConfig } from "../orchestrator/orchestrator.js";
import { buildSkillWorkspacePolicy } from "../../skills/skill-workspace-policy.js";
import { resolveLiveProviderContext } from "../../models/serving-class.js";
import { isThinkingDemotedForSubmit, thinkingConfigForSession } from "../thinking-mode-config.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { hookContextOf } from "./hook-context.js";
import { formatHookList, type ProjectHookRunner } from "../hooks/project-hooks.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { applyLiveSystemPrompt, type LiveSystemPromptHost } from "./send-composer-live-prompt.js";
import type { OrchestratorTurnInput } from "./send-composer-turn-input.js";
import { lookupMcpToolRisk } from "../../tools/mcp-tool-policy.js";
import { admitMcpCapabilityCall } from "./mcp-capability-tools.js";
import { createDryRunMiddleware } from "../agent-runs/dry-run.js";
import { standingHomeLocations } from "../provenance/sink-restore.js";
import { isDryRunCallApproved } from "../agent-runs/dry-run-mcp.js";

type ConfigPart<Required extends keyof AgentOrchestratorConfig = never> = Pick<
  AgentOrchestratorConfig,
  Required
> &
  Partial<AgentOrchestratorConfig>;

type DepsHost = Pick<SendComposerHost, "deps">;
type DepsStoreHost = Pick<SendComposerHost, "deps" | "store">;
type CompactionHost = Pick<
  SendComposerHost,
  "getContextEpochController" | "pruneAutoSurfaceAtCompaction"
>;
type CallbackHost = DepsStoreHost &
  CompactionHost &
  Pick<SendComposerHost, "takeSteeredComposerInputs" | "hasSteeredComposerInputs" | "getEpoch">;
type CapabilityHost = Parameters<typeof admitMcpCapabilityCall>[0];

export type OrchestratorConfigHost = CallbackHost & CapabilityHost & LiveSystemPromptHost;

type CoreInput = Pick<
  OrchestratorTurnInput,
  "currentState" | "systemPrompt" | "routerTools" | "subAgentTools" | "isChatSurface" | "maxTurns"
>;

type ThinkingInput = Pick<
  OrchestratorTurnInput,
  "currentState" | "chatThinkingMode" | "reasoningDisableEffort"
>;

export type OrchestratorConfigInput = CoreInput & ThinkingInput;

// The session's composer pick serves `main` (and every role without a settings
// override) — read live so a mid-session pick applies next turn.
export function liveModelForRole(host: DepsStoreHost): AgentOrchestratorConfig["modelForRole"] {
  return (role) =>
    host.deps.selectionStore.getModelForRole(role, host.store.getState().activeModel);
}

export function onHistoryCompactedOf(host: CompactionHost): () => void {
  return () => {
    // Compaction opens a new Context Epoch (ambient baseline) — not the
    // history-compaction model-bridge epoch gate. Unused auto tools / MCP
    // prune here: the structure rewrite already paid the KV re-prefill.
    host.getContextEpochController().requestEpochReplace();
    host.pruneAutoSurfaceAtCompaction();
  };
}

/** The baseline of a new epoch and the notices the cut removed, in the request that follows it. */
export function restateSessionContextOf(
  host: LiveSystemPromptHost
): NonNullable<AgentOrchestratorConfig["restateSessionContext"]> {
  return async (history) => {
    const epoch = host.getContextEpochController();
    const before = epoch.getEpochId();
    epoch.restateHistoryValues();
    await epoch.admitAtBoundary(history);
    if (epoch.getEpochId() !== before) applyLiveSystemPrompt(host);
    const started = await host.deps.hookRunner?.raiseSessionStart({
      source: "compact",
      matcher: "compact"
    });
    for (const message of hookContextOf(host, started)) {
      history.addSystemNoticeOnce(message);
    }
  };
}

export function buildOrchestratorConfig(
  host: OrchestratorConfigHost,
  input: OrchestratorConfigInput,
  initialMessages: ProviderMessage[]
): AgentOrchestratorConfig {
  return {
    ...corePart(host, input, initialMessages),
    ...servingLimitsPart(host),
    ...skillAndSubAgentPart(host),
    ...runtimeServicesPart(host),
    ...thinkingPart(host, input),
    ...hostCallbacksPart(host)
  };
}

function corePart(
  host: DepsStoreHost,
  input: CoreInput,
  initialMessages: ProviderMessage[]
): ConfigPart<"gateway" | "systemPrompt" | "tools"> {
  const { currentState, routerTools, subAgentTools, systemPrompt, isChatSurface, maxTurns } = input;
  return {
    gateway: host.deps.gateway,
    ...(host.deps.gatewayForRole ? { gatewayForRole: host.deps.gatewayForRole } : {}),
    systemPrompt,
    initialMessages,
    tools: routerTools,
    subAgentTools: subAgentTools,
    workspaceRoot: host.deps.workspaceRoot,
    sessionId: currentState.sessionId,
    ...(host.deps.getWorkingFolder ? { getWorkingFolder: host.deps.getWorkingFolder } : {}),
    ...(host.deps.getReadRoots ? { getReadRoots: host.deps.getReadRoots } : {}),
    ...(host.deps.getWriteRoots ? { getWriteRoots: host.deps.getWriteRoots } : {}),
    getStandingHomeLocations: standingHomeLocations,
    ...(host.deps.sessionShellGrants ? { sessionShellGrants: host.deps.sessionShellGrants } : {}),
    responseMode: isChatSurface ? "chat" : "code",
    ...(host.deps.searchProjectKnowledge
      ? { searchProjectKnowledge: host.deps.searchProjectKnowledge }
      : {}),
    ...(host.deps.embedTextsForToolRerank ? { embedTexts: host.deps.embedTextsForToolRerank } : {}),
    ...(host.deps.traceRecorderFactory
      ? { traceRecorder: host.deps.traceRecorderFactory(currentState.sessionId) }
      : {}),
    onRecoveryEvent: (event) => host.store.recordHarnessRecovery(event),
    onPolicyDecision: (decision) => host.store.recordHarnessPolicyDecision(decision),
    onTaskHarnessContext: (context) => {
      host.store.setSubmitTopic(submitTopicOf(context));
    },
    maxTurns
  };
}

function servingLimitsPart(host: DepsHost): ConfigPart {
  return {
    ...(host.deps.getMaxPromptTokens ? { getMaxPromptTokens: host.deps.getMaxPromptTokens } : {}),
    ...(host.deps.getServedContextTokens
      ? { getServedContextTokens: host.deps.getServedContextTokens }
      : {}),
    ...(host.deps.prepareServingModel ? { prepareServingModel: host.deps.prepareServingModel } : {})
  };
}

/** Hooks around tools. The model reads a failed one in the tool's result; the user sees a notice. */
function toolHooksOf({ store }: DepsStoreHost, hookRunner: ProjectHookRunner): ToolMiddleware {
  return hookRunner.createMiddleware((problems) =>
    store.applyNotice("hook_not_run", { hooks: formatHookList(problems) })
  );
}

function skillAndSubAgentPart(host: CapabilityHost & DepsStoreHost): ConfigPart {
  return {
    // `call_mcp_tool` runs as its inner MCP tool (hybrid MCP route).
    resolveCapabilityCall: (call: ProviderToolCall) => admitMcpCapabilityCall(host, call),
    // Sub-agent tools are latched onto the wire once the user enabled them.
    ...(host.deps.skillService && (host.deps.subAgentTools?.length ?? 0) > 0
      ? { forkSkillCall: forkSkillCallOf(host) }
      : {}),
    ...(host.deps.skillService
      ? {
          getSkillsContext: () => host.deps.skillService?.getInjectionText() ?? "",
          getActiveSkillIds: () => host.deps.skillService?.activeSkillIds() ?? new Set<string>()
        }
      : {}),
    middlewares: [
      // Outermost: a simulated write must not reach hooks or the permission dialog.
      ...(host.deps.getDryRun ? [createDryRunMiddleware(host.deps.getDryRun)] : []),
      ...(host.deps.hookRunner ? [toolHooksOf(host, host.deps.hookRunner)] : [])
    ],
    ...(host.deps.subAgentDefinitions
      ? { subAgentDefinitions: host.deps.subAgentDefinitions }
      : {}),
    ...(host.deps.subAgentModels ? { subAgentModels: host.deps.subAgentModels } : {}),
    ...(host.deps.checkpointManager?.recordBeforeWrite
      ? {
          subAgentWorktreeMerge: {
            recordBeforeWrite: (relativePath: string) =>
              host.deps.checkpointManager?.recordBeforeWrite?.(relativePath),
            ...(host.deps.checkpointManager.recordAfterWrite
              ? {
                  recordAfterWrite: (relativePath: string) =>
                    host.deps.checkpointManager?.recordAfterWrite?.(relativePath)
                }
              : {})
          }
        }
      : {}),
    ...(host.deps.checkpointManager?.materializeCurrentRunPreImages
      ? { preRunTree: preRunTreeOf(host.deps.checkpointManager) }
      : {}),
    ...(host.deps.hookRunner ? { hookRunner: host.deps.hookRunner } : {})
  };
}

/** The checkpoint plane as the orchestrator's pre-run view (Done-check baseline, design write scope). */
function preRunTreeOf(
  manager: NonNullable<NonNullable<DepsHost["deps"]["checkpointManager"]>>
): PreRunTreeSource {
  return {
    materializeCurrentRunPreImages: (targetRoot) =>
      manager.materializeCurrentRunPreImages?.(targetRoot) ?? { restored: 0, skipped: [] },
    currentRunPreImageText: (filePath) => currentRunPreImageText(manager, filePath)
  };
}

function forkSkillCallOf(host: DepsHost): NonNullable<AgentOrchestratorConfig["forkSkillCall"]> {
  return (call: ProviderToolCall, task: string) => {
    const skillService = host.deps.skillService;
    if (!skillService) return undefined;
    const target = loadSkillCallTarget(call);
    // Loading activates the skill (idempotent, like the call itself
    // would), so a forked sub-agent finds its body in its context.
    const loaded = target ? skillService.loadSkill(target) : undefined;
    if (!loaded?.success || !loaded.fork) return undefined;
    return forkSkillSpawnCall(call, { name: loaded.skillName ?? target!, ...loaded.fork }, task);
  };
}

function runtimeServicesPart(host: DepsStoreHost): ConfigPart<"modelForRole"> {
  return {
    getTodos: () => host.store.getState().todos,
    getActiveTodoObligationEpochId: () => host.store.getState().activeTodoObligationEpochId,
    modelForRole: liveModelForRole(host),
    ...(host.deps.memoryInjector ? { memoryInjector: host.deps.memoryInjector } : {}),
    ...(host.deps.getImagePolicy ? { imagePolicy: host.deps.getImagePolicy() } : {}),
    ...permissionPart(host)
  };
}

// Permission middleware requires BOTH policy and controller to be installed.
function permissionPart(host: DepsHost): ConfigPart {
  if (!(host.deps.permissionPolicy && host.deps.permissionController)) return {};
  return {
    permissionPolicy: host.deps.permissionPolicy,
    permissionController: host.deps.permissionController,
    ...(host.deps.onRememberPermissionRule
      ? { onRememberPermissionRule: host.deps.onRememberPermissionRule }
      : {}),
    ...(host.deps.onRememberPermissionPath
      ? { onRememberPermissionPath: host.deps.onRememberPermissionPath }
      : {}),
    writeReviewMode: host.deps.getWriteReviewMode?.() ?? "off",
    resolveToolRisk: (name, context) =>
      lookupMcpToolRisk(name, host.deps.getMcpAllowedTools?.(), context?.isMcpToolReadOnly),
    ...(host.deps.getDryRun
      ? {
          isCallApproved: (toolCallId: string) =>
            isDryRunCallApproved(host.deps.getDryRun?.(), toolCallId)
        }
      : {}),
    ...(host.deps.getPermissionAskContext
      ? { getPermissionAskContext: host.deps.getPermissionAskContext }
      : {})
  };
}

// Thinking ON with no token-budget clamp. Levels map to reasoning_effort.
// Mid-run overflow/explore/reasoning-only must not flip thinking (KV).
// Thinking levels resolve from model family / LM Studio discovery.
function thinkingPart(host: DepsHost, input: ThinkingInput): ConfigPart {
  const { currentState, chatThinkingMode, reasoningDisableEffort } = input;
  const discovered = host.deps.getReasoningCapability?.(currentState.activeModel);
  const cfg = thinkingConfigForSession(chatThinkingMode, {
    modelId: currentState.activeModel,
    ...(discovered ? { discovered } : {})
  });
  return {
    ...(cfg.enable_thinking !== undefined ? { enable_thinking: cfg.enable_thinking } : {}),
    ...(cfg.reasoning_effort ? { reasoning_effort: cfg.reasoning_effort } : {}),
    ...(isThinkingDemotedForSubmit(chatThinkingMode) && reasoningDisableEffort
      ? { reasoningDisableEffort }
      : {})
  };
}

function hostCallbacksPart(host: CallbackHost & LiveSystemPromptHost): ConfigPart {
  return {
    getSkillWorkspacePolicy: () => {
      const suppress =
        host.deps.skillService?.getActiveSkillOutputPolicy()?.suppressArtifactTools ?? false;
      const roots = host.deps.skillService?.getActiveSkillPaths()?.map((s) => s.sourceDir) ?? [];
      return buildSkillWorkspacePolicy(
        suppress,
        roots,
        host.deps.workspaceRoot,
        host.deps.skillService?.getActiveSkillDisallowedTools?.() ?? [],
        host.deps.skillService?.getActiveSkillOutputPolicy()?.deniedOutputs ?? []
      );
    },
    getModelReliabilityTierOverride: () => host.deps.getModelReliabilityTierOverride?.(),
    getLiveProviderContext: () => liveProviderContextOf(host.deps),
    ...(host.deps.resolveAttachments ? { resolveAttachments: host.deps.resolveAttachments } : {}),
    takeSteerMessages: () => host.takeSteeredComposerInputs(),
    hasSteerMessages: () => host.hasSteeredComposerInputs(),
    getApprovalMode: () => host.store.getState().approvalMode,
    getTalkMode: () => host.store.getState().talk?.active === true,
    ...(host.deps.hookRunner ? { runStopHook: stopHookOf(host) } : {}),
    onHistoryCompacted: onHistoryCompactedOf(host),
    restateSessionContext: restateSessionContextOf(host)
  };
}

/** The endpoint the session talks to right now (live gateway + settings), the serving-class owner's input. */
export function liveProviderContextOf(
  deps: Pick<AgentControllerDeps, "gateway" | "getProviderBaseUrl" | "getSettingsProvider">
): ReturnType<typeof resolveLiveProviderContext> {
  return resolveLiveProviderContext({
    endpointUrl: deps.gateway.getEndpointUrl?.(),
    settingsBaseUrl: deps.getProviderBaseUrl?.(),
    gatewayIdentity: deps.gateway.getProviderIdentity?.(),
    settingsProvider: deps.getSettingsProvider?.()
  });
}

function stopHookOf(
  host: DepsStoreHost & Pick<SendComposerHost, "getEpoch">
): NonNullable<AgentOrchestratorConfig["runStopHook"]> {
  /** The message whose answer the hook sent back last: while it is open, the agent works because of the hook. */
  let sentBack: StoreMessage | undefined;
  return async (answer: string) => {
    const hookRunner = host.deps.hookRunner!;
    const epoch = host.getEpoch();
    const lastUser = [...host.store.getState().messages]
      .reverse()
      .find((message) => message.role === "user");
    const verdict = await hookRunner.run("Stop", {
      cwd: host.deps.workspaceRoot,
      prompt: lastUser?.text ?? "",
      last_assistant_message: answer,
      stop_hook_active: lastUser !== undefined && sentBack?.id === lastUser.id
    });
    // Stopped or superseded while the hook ran: what it says belongs to no run.
    if (epoch === host.getEpoch()) {
      if (verdict.notRun?.length) {
        host.store.applyNotice("hook_not_run", { hooks: formatHookList(verdict.notRun) });
      } else if (!verdict.blocked && verdict.systemMessage) {
        host.store.applyNotice("hook_message", { message: verdict.systemMessage });
      }
    }
    sentBack = verdict.blocked ? lastUser : undefined;
    return { blocked: verdict.blocked, reason: verdict.reason };
  };
}
