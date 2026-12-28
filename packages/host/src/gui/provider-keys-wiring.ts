// ── Stored provider keys ─────────────────────────────────────────────────────
// Fills this runtime's blank credentials from the user's vault and stores the
// ones a client sets here, so a runtime no app started runs with the same keys.
import {
  createProviderKeyVault,
  defaultProviderId,
  hostKeyHandoff,
  noteSuppressedError,
  providerConnectionChanged,
  providerCredential,
  providerKeyChanges,
  sharedSealingStore,
  withStoredProviderKeys,
  type AppSettings,
  type SealedValueVault
} from "@mokun/runtime";

import { credentialEvidence } from "./connected-providers-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { enqueueSettingsWrite, swapGateway } from "./settings-apply.js";

/** Fills blank credentials from the user's stored ones and connects with them. */
function takeProviderKeys(ctx: GuiRuntimeContext, keys: Record<string, string>): Promise<void> {
  return enqueueSettingsWrite(ctx, () => {
    const previous = ctx.settings;
    ctx.settings = withStoredProviderKeys(previous, keys);
    if (providerConnectionChanged(previous, ctx.settings)) swapGateway(ctx);
    return Promise.resolve();
  });
}

function keepChanges(vault: SealedValueVault, previous: AppSettings, next: AppSettings): void {
  const { put, remove } = providerKeyChanges(previous, next);
  const writes: Array<Promise<void>> = [];
  if (Object.keys(put).length > 0) writes.push(vault.putMany(put));
  if (remove.length > 0) writes.push(vault.delete(remove));
  // Not awaited: a locked keyring may ask its user first. The key already works in this process.
  void Promise.all(writes).catch((error: unknown) => {
    noteSuppressedError("provider-keys-wiring.keep", error, "best-effort");
    console.warn("[provider-keys] a key was not stored; it lasts as long as this runtime");
  });
}

/**
 * Loads the stored keys into `ctx.settings` (call before the first gateway is built) and wires
 * the two hooks. A runtime whose app hands it keys waits for those: the app's own store wins, the
 * vault fills what is still blank.
 */
export async function wireProviderKeys(
  ctx: GuiRuntimeContext,
  vault: SealedValueVault = createProviderKeyVault({
    configDir: ctx.configDir,
    store: () => sharedSealingStore(ctx.configDir)
  })
): Promise<void> {
  ctx.keepProviderKeys = (previous, next) => keepChanges(vault, previous, next);
  ctx.ensureProviderKey = async (provider) => {
    await hostKeyHandoff.whenReceived();
    const asked = provider || defaultProviderId(ctx.settings);
    if (providerCredential(asked, credentialEvidence(ctx)) !== "missing") return;
    await takeProviderKeys(ctx, await vault.all());
  };
  if (!hostKeyHandoff.isPending()) {
    ctx.settings = withStoredProviderKeys(ctx.settings, await vault.all());
  }
}
