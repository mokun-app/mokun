// ── Providers list wiring ────────────────────────────────────────────────────
// Feeds the pure Providers-list owners (`connectedProviders`, the credential
// pause on model choices) with this runtime's facts: the keys the settings
// hold, the catalog's last answer and the ChatGPT plan sign-in.
import {
  buildConnectedProviders,
  chatgptPlanSession,
  hostKeyHandoff,
  providerApiKeyOf,
  type AppSettings,
  type ConnectedProviderRow,
  type CredentialEvidence
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** Where a settings object's credentials stand, as this runtime knows them. */
export function credentialEvidence(
  ctx: GuiRuntimeContext,
  settings: AppSettings = ctx.settings
): CredentialEvidence {
  return {
    keyOf: (provider) => providerApiKeyOf(settings, provider),
    rejected: (provider) => ctx.modelDiscovery.authRejected(provider),
    plan: () => chatgptPlanSession().credentialState() ?? "unknown",
    keysPending: hostKeyHandoff.isPending()
  };
}

/** The Providers list: set-up providers in the order they were added. */
export function connectedProvidersFor(
  ctx: GuiRuntimeContext,
  settings: AppSettings = ctx.settings
): ConnectedProviderRow[] {
  return buildConnectedProviders(settings, credentialEvidence(ctx, settings), (provider) =>
    ctx.modelDiscovery.endpointOf(provider)
  );
}
