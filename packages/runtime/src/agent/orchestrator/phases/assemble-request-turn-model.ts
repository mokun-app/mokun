/**
 * The model one turn is served by: serving identity, profile, request context
 * identity, thinking hints and sampling.
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { randomInt } from "node:crypto";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  shouldEnableThinkingForModel,
  type ModelRuntimeProfile
} from "../../../models/model-runtime-profile.js";
import { resolvePrimedServingProfile } from "../../../models/serving-profile-priming.js";
import { servingIdentityOf } from "../../../models/serving-model-registry.js";
import { resolveSamplingParams } from "../../../models/sampling-policy.js";
import { buildModelFamilySystemHint } from "../../../models/open-model-family-policy.js";
import { resolveEffectiveSystemPlacement } from "../../../models/system-placement-capability.js";
import { resolveEffectiveVisionSupport } from "../../../models/vision-serving-capability.js";
import type { ModelRole } from "../../../models/types.js";
import {
  requestContextIdentityKey,
  resolveEndpointDialect
} from "../../../models/request-context-identity.js";
import { resolveEffectivePromptBudget } from "../../turn/provider-limits/provider-payload-policy.js";
import {
  commitStructuredToolModeCatalog,
  type AssembleToolSurfaceResult
} from "./assemble-request-tool-surface.js";
import { hasStructuredEnvelopeLeak } from "../../../provider/wire-support-evidence.js";
import { adoptTextToolTransportOnArgumentOrderEvidence } from "./stream-turn-gates-recovery.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { DialectHost } from "../host-dialect-state.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import type { AssemblePhaseHost } from "./phase-hosts.js";

export type ServingIdentity = ReturnType<typeof servingIdentityOf>;

/** The model one turn is served by, with the identity its wire evidence is keyed on. */
export interface TurnModel {
  role: ModelRole;
  selectedModel: string;
  modelProfile: ModelRuntimeProfile;
  servingIdentity: ServingIdentity;
  contextGateway: OrchestratorHost["gateway"];
}

export type ServingIdentityHost = Pick<OrchestratorHost, "gateway" | "gatewayForRole"> &
  ToolSurfaceStateHost<"servingIdentity" | "noteServingIdentity"> &
  Parameters<typeof adoptTextToolTransportOnArgumentOrderEvidence>[0];

export type ModelProfileHost = Pick<
  OrchestratorHost,
  "history" | "modelProfileCache" | "policyEngine"
>;

export type ContextIdentityHost = Pick<OrchestratorHost, "history" | "promptStability"> &
  OwnerCallbacksHost<"getServedContextTokens"> &
  Pick<AssemblePhaseHost, "enableThinking"> &
  SubmitInputHost<"thinkingDemotedThisSubmit"> &
  ToolSurfaceStateHost<"toolSpecsVersion"> &
  DialectHost<"inbandDialectActive" | "structuredToolFallbackActive">;

export type BaseMessagesHost = Parameters<typeof commitStructuredToolModeCatalog>[0] &
  Pick<OrchestratorHost, "history" | "systemPrompt" | "withRunControls"> &
  OwnerCallbacksHost<"getMaxPromptTokens">;

export type ThinkingHost = Pick<OrchestratorHost, "reasoningEffort" | "responseMode"> &
  Pick<AssemblePhaseHost, "enableThinking"> &
  SubmitInputHost<"thinkingDemotedThisSubmit"> &
  ToolSurfaceStateHost<"servingIdentity">;

export type SamplingHost = Pick<OrchestratorHost, "responseMode"> &
  ToolSurfaceStateHost<"activeToolSnapshot"> &
  SubmitCountersHost<"repetitionRecoverySamplingPending" | "clearRepetitionSampling">;

/** Records the serving identity of the selected role's gateway on the host. */
export function recordServingIdentity(
  host: ServingIdentityHost,
  role: ModelRole,
  selectedModel: string
): { contextGateway: OrchestratorHost["gateway"]; servingIdentity: ServingIdentity } {
  const contextGateway = host.gatewayForRole?.(role) ?? host.gateway;
  const servingIdentity = servingIdentityOf(contextGateway, selectedModel);
  host.toolSurface.noteServingIdentity(servingIdentity);
  // An endpoint already known to mangle out-of-order argument keys starts on
  // the text transport (new chat, or after a compaction released the latch).
  adoptTextToolTransportOnArgumentOrderEvidence(host, undefined);
  return { contextGateway, servingIdentity };
}

/** Resolves only from the selected role's served id and its explicit model ref. */
export async function primeTurnModelProfile(
  host: ModelProfileHost,
  selectedModel: string,
  servingIdentity: ServingIdentity
): Promise<ModelRuntimeProfile> {
  // Other roles may target unrelated providers, endpoints, or deployments.
  const modelProfile = await resolvePrimedServingProfile(selectedModel, servingIdentity);
  host.modelProfileCache.set(selectedModel, modelProfile);
  // Serving may be text-only despite a vision-capable catalog family (no mmproj).
  // Drop pending multimodal attachments before build so we never send image_url.
  if (!resolveEffectiveVisionSupport(selectedModel, modelProfile.supportsVision, servingIdentity)) {
    host.history.clearPendingAttachments();
  }
  // One adaptivity source — policy steer/nudge verbosity follows the profile.
  host.policyEngine.setSteering(modelProfile.steering);
  return modelProfile;
}

/**
 * Keys the request on the model, endpoint and transport it will be served by
 * and anchors the no-think head. Returns the run-level thinking flag.
 */
export function commitRequestContextIdentity(
  host: ContextIdentityHost,
  turnModel: TurnModel
): boolean {
  const { role, selectedModel, modelProfile, servingIdentity, contextGateway } = turnModel;
  const contextEndpoint = contextGateway.getEndpointUrl?.();
  const contextProvider = contextGateway.getProviderIdentity?.() ?? "unknown";
  const runLevelThinking = shouldEnableThinkingForModel(modelProfile, host.enableThinking);
  const servedContextLimit = host.owner.getServedContextTokens?.(role, selectedModel);
  const contextIdentity = requestContextIdentityKey({
    provider: contextProvider,
    endpointDialect: resolveEndpointDialect(contextEndpoint),
    modelId: selectedModel,
    messageDialect: "provider-message",
    // Structured mode rides on the transport the run already has: it renders
    // the same tool block and history, so it is not part of the identity.
    toolDialect: host.dialect.inbandDialectActive ?? "native",
    reasoningDialect: `template-thinking:${runLevelThinking}`,
    systemControlPolicy: resolveEffectiveSystemPlacement(
      selectedModel,
      modelProfile.systemPlacement,
      servingIdentity
    ),
    toolSchemaVersion: host.toolSurface.toolSpecsVersion,
    ...(servedContextLimit !== undefined ? { servedContextLimit } : {})
  });
  const contextIdentityChanged = host.history.setRequestContextIdentity(contextIdentity);
  if (contextIdentityChanged) host.promptStability.resetForContextIdentity();
  host.history.ensureNoThinkAnchor({
    modelId: selectedModel,
    enableThinking:
      !host.submitInput.thinkingDemotedThisSubmit &&
      shouldEnableThinkingForModel(modelProfile, host.enableThinking),
    structuredToolMode: host.dialect.structuredToolFallbackActive
  });
  return runLevelThinking;
}

/** Native history with the run controls, built after model/context identity is known. */
export async function buildNativeRequestMessages(
  host: BaseMessagesHost,
  tctx: TurnContext,
  turnModel: TurnModel
): Promise<ProviderMessage[]> {
  const { selectedModel, modelProfile } = turnModel;
  // Structured-mode catalog lands in history before the request is built.
  commitStructuredToolModeCatalog(host, tctx, modelProfile);
  host.history.setPromptBudgetTokens(
    resolveEffectivePromptBudget(modelProfile, host.owner.getMaxPromptTokens?.(), selectedModel)
  );
  const historyMessages = await host.history.buildRequestMessages(host.systemPrompt);
  return host.withRunControls(historyMessages);
}

/**
 * The position-2 family hint must stay byte-identical for the whole run: it
 * sits at the head of the prompt, so changing it (e.g. on a mid-run thinking
 * flip from a recovery) re-prefills the entire context. It is built from the
 * run-level thinking flag; when this turn's effective thinking differs, the
 * updated directive rides as an ephemeral tail message where it costs only the
 * uncached suffix.
 */
export function resolveTurnThinking(
  host: ThinkingHost,
  selectedModel: string,
  modelProfile: Pick<ModelRuntimeProfile, "reasoningMode">,
  structuredToolModeThisTurn: boolean,
  runLevelThinking: boolean
): {
  effectiveThinking: boolean;
  modelFamilySystemHint: string | undefined;
  modelFamilyTailHint: string | undefined;
} {
  const disableThinkingThisTurn = host.submitInput.thinkingDemotedThisSubmit;
  const effectiveThinking =
    !disableThinkingThisTurn &&
    // Structured mode keeps the user's thinking: the grammar binds the content
    // channel, not reasoning. Only a serving stack observed to break the
    // envelope under thinking (`recordStructuredEnvelopeLeak`) drops it.
    !(
      structuredToolModeThisTurn &&
      hasStructuredEnvelopeLeak(selectedModel, host.toolSurface.servingIdentity)
    ) &&
    shouldEnableThinkingForModel(modelProfile, host.enableThinking);
  const modelFamilySystemHint = buildModelFamilySystemHint({
    modelId: selectedModel,
    enableThinking: runLevelThinking,
    responseMode: host.responseMode,
    ...(host.reasoningEffort ? { reasoningEffort: host.reasoningEffort } : {})
  });
  const modelFamilyTailHint =
    effectiveThinking === runLevelThinking
      ? undefined
      : buildModelFamilySystemHint({
          modelId: selectedModel,
          enableThinking: effectiveThinking,
          responseMode: host.responseMode,
          ...(host.reasoningEffort ? { reasoningEffort: host.reasoningEffort } : {})
        });
  return { effectiveThinking, modelFamilySystemHint, modelFamilyTailHint };
}

/**
 * Per-turn-type sampling from the model profile's official table. Tool turns
 * (and code-mode finals) get the precise-coding row; plain chat turns get the
 * general row — never a reading of the user's words (an EN/DE "tell me about"
 * / "how many" sniff picked creative / factual rows for two languages only);
 * non-thinking turns get the non-thinking row with the vendor's
 * anti-repetition presence_penalty.
 */
export function resolveTurnSampling(
  host: SamplingHost,
  modelProfile: ModelRuntimeProfile,
  effectiveThinking: boolean,
  surface: Pick<AssembleToolSurfaceResult, "structuredToolModeThisTurn">
): {
  samplingTurnKind: "repetition_recovery" | "precise" | "general";
  samplingParams: ReturnType<typeof resolveSamplingParams>;
  chatSeed: number | undefined;
} {
  const samplingTurnKind = host.submitCounters.repetitionRecoverySamplingPending
    ? "repetition_recovery"
    : host.toolSurface.activeToolSnapshot?.toolSpecs.length ||
        surface.structuredToolModeThisTurn ||
        host.responseMode === "code"
      ? "precise"
      : "general";
  host.submitCounters.clearRepetitionSampling();
  const samplingParams = resolveSamplingParams({
    table: modelProfile.sampling,
    thinkingEnabled: effectiveThinking,
    turnKind: samplingTurnKind
  });
  const chatSeed = host.responseMode === "chat" ? randomInt(0, 2_147_483_647) : undefined;
  return { samplingTurnKind, samplingParams, chatSeed };
}
