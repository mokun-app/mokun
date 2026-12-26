// ── Providers list invariants on a settings save ────────────────────────────
// Two facts hold after every provider-settings save: the list order names
// every set-up provider once, and the live model is one chats can run.
import {
  configuredProviders,
  liveModelCorrection,
  defaultProviderId,
  enabledModelsForPicker,
  reconcileProviderOrder,
  type AppSettings
} from "@mokun/runtime";

import { credentialEvidence } from "./connected-providers-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { pickableChoicesFor } from "./model-catalog-wiring.js";

/**
 * The saved settings with the list order reconciled and the live provider and
 * model moved to the first unpaused checked model when they no longer run.
 * `previous` is what this runtime held before the save.
 */
export function withProviderListInvariants(
  ctx: GuiRuntimeContext,
  next: AppSettings,
  previous: AppSettings
): AppSettings {
  const evidence = credentialEvidence(ctx, next);
  const providerOrder = reconcileProviderOrder(next, {
    previous: previous.providerOrder,
    requested: next.providerOrder,
    configured: configuredProviders(next, evidence)
  });
  const settled: AppSettings = { ...next, providerOrder };
  const correction = liveModelCorrection({
    checkedCount: enabledModelsForPicker(settled).length,
    live: {
      provider: defaultProviderId(settled),
      model: String(settled.defaultModel ?? "").trim()
    },
    choices: pickableChoicesFor(ctx, settled)
  });
  return correction
    ? { ...settled, provider: correction.provider, defaultModel: correction.model }
    : settled;
}
