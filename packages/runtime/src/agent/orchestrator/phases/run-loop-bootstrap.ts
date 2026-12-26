import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { resolveLiveProviderContext } from "../../../models/serving-class.js";
import { resolveEffectivePromptBudget } from "../../turn/provider-limits/provider-payload-policy.js";
import {
  resolveModelRuntimeProfile,
  type ModelRuntimeProfile
} from "../../../models/model-runtime-profile.js";
import { resolveEffectiveReliabilityTier } from "../../../models/model-adaptivity.js";
import type { ModelRole } from "../../../models/types.js";
import type { OrchestratorHost } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import { shouldInjectMemoryForQuery } from "../../turn-policy.js";
import { parseAttachmentEvidenceTargetsFromControls } from "../../attachment-evidence-policy.js";
import { noteSessionRunStarted } from "../../../tools/workspace-write/session-write-conflict.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import type { RunLoopPhaseHost } from "./phase-hosts.js";

/** The history the submit spine drives beyond what its phases need. */
type RunLoopHistory = OrchestratorHost["history"] & {
  noteProviderPromptTokens(count: number, modelId?: string): void;
  hasPreparedMemorySubmit(): boolean;
  prepareMemorySubmit(
    input: import("../../../memory/memory-context-injector.js").MemorySubmitPrepareInput
  ): Promise<void>;
  commitMemoryInjectionForSubmit(promptBudgetTokens?: number): Promise<boolean>;
  addMessage(
    message: import("../../../provider/openai-compatible-gateway.js").ProviderMessage
  ): void;
};

export type SubmitMemoryHost = { history: RunLoopHistory };

export type BootstrapHost = SubmitMemoryHost &
  Pick<
    OrchestratorHost,
    | "activeRunControls"
    | "gateway"
    | "modelForRole"
    | "modelProfileCache"
    | "registry"
    | "responseMode"
    | "sessionId"
    | "traceRecorder"
    | "workspaceRoot"
  > &
  OwnerCallbacksHost<
    "getMaxPromptTokens" | "getTodos" | "getWorkingFolder" | "searchProjectKnowledge"
  > &
  Pick<RunLoopPhaseHost, "beginSpineSubmit" | "embedTexts" | "sessionSuccessfulToolchainInstall"> &
  OwnerCallbacksHost<
    "getLiveProviderContext" | "getModelReliabilityTierOverride" | "onTaskHarnessContext"
  > &
  SubmitInputHost<
    "attachmentEvidenceTargets" | "designSelections" | "goalThisSubmit" | "traceSubmitId"
  > &
  RunHandleHost<"attachLoopCtx">;

/**
 * The live prompt budget this submit sizes its committed context blocks with
 * (project layer, memory). Resolved once at submit start and never per turn: the
 * blocks land in history append-only. Without a cached profile the configured
 * budget stands; unknown is the default window downstream.
 */
/**
 * The profile of the model serving this submit: its cached primed profile, else
 * the catalog / generic profile for its id. Another model's profile is never a
 * stand-in.
 */
export function submitModelProfile(
  cache: ReadonlyMap<string, ModelRuntimeProfile>,
  modelId: string
): ModelRuntimeProfile {
  return cache.get(modelId) ?? resolveModelRuntimeProfile(modelId);
}

function submitPromptBudget(
  host: OwnerCallbacksHost<"getMaxPromptTokens">,
  profile: ModelRuntimeProfile | undefined,
  modelId: string
): number | undefined {
  const configured = host.owner.getMaxPromptTokens?.();
  return profile ? resolveEffectivePromptBudget(profile, configured, modelId) : configured;
}

/** Prepare memory when the composer did not, then commit the submit's snapshot into history. */
async function commitSubmitMemory(
  host: SubmitMemoryHost,
  query: string,
  promptBudgetTokens: number | undefined
): Promise<void> {
  if (!host.history.hasPreparedMemorySubmit()) {
    await host.history.prepareMemorySubmit({
      query,
      gated: !shouldInjectMemoryForQuery(query)
    });
  }
  await host.history.commitMemoryInjectionForSubmit(promptBudgetTokens);
}

/**
 * Opens the submit and builds its `LoopTurnContext`, committing submit memory
 * into history. Runs before the loop's own try/finally, so the caller settles a
 * throw here through `settleFailedRun` + `releaseRunState`.
 */
export async function bootstrapSubmitLoop(
  host: BootstrapHost,
  role: ModelRole
): Promise<LoopTurnContext> {
  // One owner opens the submit and resets every submit-scoped budget, latch
  // and counter (reset-submit-scoped-state.ts `beginSubmit`). This
  // orchestrator is reused across turns in the same session.
  host.beginSpineSubmit();
  const roleSelection = await host.modelForRole(role);
  const cachedProfile = submitModelProfile(host.modelProfileCache, roleSelection.modelId);
  const tierOverride = host.owner.getModelReliabilityTierOverride?.();
  const reliabilityTier = cachedProfile
    ? resolveEffectiveReliabilityTier(cachedProfile, tierOverride)
    : undefined;
  // GUI always supplies getLiveProviderContext (settings + live gateway).
  // Fallback is tests/eval: leftover settings URLs must not be the sole input —
  // hosted registry identity still wins inside resolveServingClass.
  const liveProvider =
    host.owner.getLiveProviderContext?.() ??
    resolveLiveProviderContext({
      endpointUrl: host.gateway.getEndpointUrl?.(),
      gatewayIdentity: host.gateway.getProviderIdentity?.()
    });
  const attachmentEvidenceTargets =
    host.submitInput.attachmentEvidenceTargets.length > 0
      ? host.submitInput.attachmentEvidenceTargets.map((target) => ({ ...target }))
      : parseAttachmentEvidenceTargetsFromControls(host.activeRunControls.values());
  const promptBudgetTokens = submitPromptBudget(host, cachedProfile, roleSelection.modelId);
  const loopCtx = await LoopTurnContext.bootstrap({
    workspaceRoot: host.workspaceRoot,
    sessionId: host.sessionId,
    getHistory: () => host.history.getHistory(),
    ...(host.owner.getTodos ? { getTodos: host.owner.getTodos } : {}),
    addSystemMessage: (content) => {
      host.history.addSystemNoticeOnce(content);
    },
    responseMode: host.responseMode,
    attachmentEvidenceTargets,
    attachmentEvidenceEpoch: host.submitInput.traceSubmitId,
    designSelections: host.submitInput.designSelections,
    sessionSuccessfulToolchainInstall: host.sessionSuccessfulToolchainInstall,
    onScaffoldProgress: () => {
      host.sessionSuccessfulToolchainInstall = true;
    },
    ...(host.owner.searchProjectKnowledge
      ? { searchProjectKnowledge: host.owner.searchProjectKnowledge }
      : {}),
    workingFolder: host.owner.getWorkingFolder?.() ?? null,
    offeredToolNames: new Set(host.registry.all().map((tool) => tool.name)),
    ...(host.embedTexts ? { embedTexts: host.embedTexts } : {}),
    ...(host.submitInput.goalThisSubmit ? { goalRequested: true } : {}),
    ...(liveProvider.providerUrl ? { providerUrl: liveProvider.providerUrl } : {}),
    ...(liveProvider.provider ? { provider: liveProvider.provider } : {}),
    submitModelId: roleSelection.modelId,
    promptBudgetTokens,
    ...(reliabilityTier !== undefined ? { reliabilityTier } : {})
  });
  host.run.attachLoopCtx(loopCtx);
  noteSessionRunStarted(host.sessionId);
  host.owner.onTaskHarnessContext?.(loopCtx.taskHarness);
  await commitSubmitMemory(host, loopCtx.userMessage, promptBudgetTokens);
  if (loopCtx.bootstrapRecord.bootstrapTiming && host.traceRecorder) {
    host.traceRecorder.record({
      type: "bootstrap_timing",
      submitId: host.submitInput.traceSubmitId,
      timing: loopCtx.bootstrapRecord.bootstrapTiming
    });
  }
  return loopCtx;
}
