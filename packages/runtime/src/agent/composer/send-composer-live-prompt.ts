/**
 * Live constitution apply: rebuild msg0 from the current epoch / surface state
 * and hand it to the live orchestrator, then pin the prompt cache so the next
 * submit reuses those bytes.
 */

import { buildSystemPrompt } from "../prompts/system-prompts.js";
import { resolveServingModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools.js";
import type { SendComposerHost } from "./send-composer-host.js";

export function composeSystemPromptCacheKey(input: {
  /** The Context Epoch whose baseline msg0 carries; a replaced epoch must rebuild it. */
  epochId: string | null;
  isChatSurface: boolean;
  cavemanLevel: string;
  preferredEditFormat: string;
}): string {
  return [
    input.isChatSurface ? "chat" : "code",
    input.cavemanLevel,
    input.preferredEditFormat,
    input.epochId ?? ""
  ].join("\x00");
}

export type LiveSystemPromptHost = Pick<
  SendComposerHost,
  | "getCurrentOrchestrator"
  | "getSessionOrchestrator"
  | "getContextEpochController"
  | "setPromptCache"
  | "store"
  | "deps"
>;

/** Rebuild msg0 from current epoch state and apply it to the live orchestrator. */
export function applyLiveSystemPrompt(host: LiveSystemPromptHost): boolean {
  const orchestrator = host.getCurrentOrchestrator() ?? host.getSessionOrchestrator();
  if (!orchestrator) return false;

  const currentState = host.store.getState();
  const workspaceSummary = host.deps.getWorkspaceSummary();
  const epoch = host.getContextEpochController();
  const ambientSections = epoch.getAmbientBaselineSections().trim();
  const ambientReady = epoch.isInitialized() && Boolean(ambientSections);
  const cavemanLevel = host.deps.getCavemanLevel?.() ?? "off";
  const endpointUrl = host.deps.gateway?.getEndpointUrl?.();
  const provider = host.deps.gateway?.getProviderIdentity?.();
  const servingIdentity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(endpointUrl, currentState.activeModel),
    {
      ...(provider ? { provider } : {}),
      ...(endpointUrl ? { endpointUrl } : {})
    }
  );
  const preferredEditFormat = resolveServingModelRuntimeProfile(
    currentState.activeModel,
    servingIdentity
  ).preferredEditFormat;
  const isChatSurface = workspaceSummary.includes(CHAT_SURFACE_SENTINEL);

  const base = buildSystemPrompt({
    workspaceSummary,
    cavemanLevel,
    preferredEditFormat,
    omitWorkspaceSuffix: ambientReady
  });
  const systemPrompt = ambientReady ? `${base}\n\n${ambientSections}` : base;

  const promptChanged = orchestrator.updateSystemPrompt(systemPrompt);
  host.setPromptCache({
    key: composeSystemPromptCacheKey({
      epochId: epoch.getEpochId(),
      isChatSurface,
      cavemanLevel,
      preferredEditFormat
    }),
    prompt: systemPrompt
  });
  return promptChanged;
}
