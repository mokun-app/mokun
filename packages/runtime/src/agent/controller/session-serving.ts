// ── Agent controller serving-stack adapters ──────────────────────────────
// Live serving identity, context-window, and history-budget resolution the
// `AgentController` reads through its deps getters. Only the composition root
// knows the active gateway per role, discovered windows, and settings.
//
// Every adapter is bound to ONE session's store: its composer pick
// (`activeProvider` + `activeModel`) decides the `main` gateway, endpoint and
// window. Nothing here reads the settings provider as "the" main provider.
import {
  LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES,
  resolveMaxContextMessages,
  resolveServingModelRuntimeProfile
} from "../../models/model-runtime-profile.js";
import { resolveEffectiveReliabilityTier } from "../../models/model-adaptivity.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import { resolveLiveServingClass } from "../../models/serving-class.js";
import { resolveProviderSupport } from "../../provider/wire-support-evidence.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { AgentStore } from "../store/agent-store.js";
import type { ModelRole } from "../../models/types.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import {
  type ServingHost,
  mainPickOf,
  gatewayForRoleIn,
  mainConnectionOf
} from "./session-model-pick.js";
import { configuredPromptTokens } from "./session-context-window.js";

type ServingContext = NonNullable<
  ReturnType<NonNullable<AgentControllerDeps["getServingContext"]>>
>;

function resolveLiveServingIdentity(
  ctx: ServingHost,
  store: AgentStore,
  modelId: string,
  role: ModelRole = "main"
) {
  const gateway = gatewayForRoleIn(ctx, store, role);
  const endpointUrl = gateway.getEndpointUrl?.() ?? mainConnectionOf(ctx, store).baseUrl;
  const provider = gateway.getProviderIdentity?.() ?? mainPickOf(ctx, store).provider;
  const identity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(endpointUrl, modelId),
    {
      ...(provider ? { provider } : {}),
      ...(endpointUrl ? { endpointUrl } : {})
    }
  );
  return { identity, provider };
}

export function resolveLiveModelProfile(
  ctx: ServingHost,
  store: AgentStore,
  modelId: string,
  role?: ModelRole
) {
  return resolveServingModelRuntimeProfile(
    modelId,
    resolveLiveServingIdentity(ctx, store, modelId, role).identity
  );
}

/**
 * Serving-stack advisories: everything the KV/context/profile signals need
 * that only the composition root knows.
 */
export function buildServingContext(
  ctx: ServingHost,
  store: AgentStore
): ServingContext | undefined {
  const modelId = store.getState().activeModel;
  if (!modelId) return undefined;
  const { baseUrl } = mainConnectionOf(ctx, store);
  const profile = resolveLiveModelProfile(ctx, store, modelId);
  const modelIdentity = getServingModelDescriptor(baseUrl, modelId);
  const { identity, provider } = resolveLiveServingIdentity(ctx, store, modelId);
  return {
    modelId,
    modelProfile: {
      label: profile.label,
      ...(profile.speculativeDecoding ? { speculativeDecoding: profile.speculativeDecoding } : {})
    },
    ...(ctx.settings.autoDetectContextLength === false
      ? { configuredPromptTokens: configuredPromptTokens(ctx) }
      : {}),
    // The reply half of the envelope. Without it the advisor can only see
    // whether the PROMPT fits and reports "fine" while every tool turn
    // overcommits the window by tens of thousands of tokens.
    completionMaxTokens: profile.toolLoopMaxTokens,
    ...(modelIdentity ? { modelIdentity } : {}),
    ...(baseUrl ? { discovered: ctx.contextWindowCache.get(baseUrl, modelId) } : {}),
    providerSupport: resolveProviderSupport({ provider, modelId, identity })
  };
}

/** The live serving class of a session's main model (the endpoint it runs on and its reliability tier). */
export function resolveGuiServingClass(ctx: ServingHost, store: AgentStore): ServingClass {
  const { baseUrl } = mainConnectionOf(ctx, store);
  const modelId = store.getState().activeModel;
  const mainGateway = gatewayForRoleIn(ctx, store, "main");
  return resolveLiveServingClass(
    {
      endpointUrl: mainGateway.getEndpointUrl?.(),
      settingsBaseUrl: baseUrl,
      gatewayIdentity: mainGateway.getProviderIdentity?.(),
      settingsProvider: mainPickOf(ctx, store).provider
    },
    modelId
      ? resolveEffectiveReliabilityTier(
          resolveLiveModelProfile(ctx, store, modelId),
          ctx.settings.modelReliabilityTierOverride
        )
      : undefined
  );
}

/** Recent-message restore limit, sized by the live serving class. */
export function resolveGuiMaxContextMessages(ctx: ServingHost, store: AgentStore): number {
  const configured = ctx.settings.maxContextMessages ?? LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES;
  return resolveMaxContextMessages(configured, resolveGuiServingClass(ctx, store));
}
