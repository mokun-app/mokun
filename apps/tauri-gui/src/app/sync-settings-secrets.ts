/**
 * Hands the runtime the stored secrets after a Providers or key edit: a patch of
 * secret fields only, so nothing another client of the runtime saved is written back.
 */

import { useCallback } from "react";

import type { ChatStore } from "../application/chat-store.js";
import { writeSettingsPatch } from "../application/settings-write.js";
import { isRecord } from "../domain/is-record.js";
import {
  secretPlaceholderPatch,
  secretRemovalPatch,
  type SecretChange
} from "../domain/settings-secret-patch.js";

/**
 * Hands over what the runtime lacks and what `change` names; a removed key is
 * `null`, so the runtime forgets it too.
 */
export async function syncSettingsToRuntime(
  chatStore: ChatStore,
  change: SecretChange = {}
): Promise<void> {
  const outcome = await chatStore.executeRaw("getSettings", undefined);
  if (outcome.kind !== "ok" || !isRecord(outcome.result)) return;
  const current = outcome.result;
  const { changed = [], removed = [] } = change;
  // What the whole write of an older runtime leaves blank, for the shell to fill.
  const whole = () => withBlank(current, [...changed, ...removed]);
  try {
    const removal = secretRemovalPatch(current, removed);
    if (Object.keys(removal).length > 0) await writeSettingsPatch(chatStore, removal, whole);
    const patch = secretPlaceholderPatch(current, changed);
    if (Object.keys(patch).length > 0) await writeSettingsPatch(chatStore, patch, whole);
  } catch (error) {
    // The stored keys reach the runtime again with its next start.
    console.warn("[settings] secrets were not handed to the runtime", error);
  }
}

/** `syncSettingsToRuntime` over the app's store, stable for effects and panes. */
export function useSecretSync(chatStore: ChatStore): (change?: SecretChange) => Promise<void> {
  return useCallback(
    (change?: SecretChange) => syncSettingsToRuntime(chatStore, change),
    [chatStore]
  );
}

/** The record with the fields behind `keys` blank. */
function withBlank(
  current: Record<string, unknown>,
  keys: readonly string[]
): Record<string, unknown> {
  const next = { ...current };
  const keyed = isRecord(next.providerApiKeys) ? { ...next.providerApiKeys } : null;
  for (const key of keys) {
    const id = key.startsWith("providerApiKey:") ? key.slice("providerApiKey:".length) : null;
    if (id === null) next[key] = "";
    else if (keyed && id in keyed) keyed[id] = "";
  }
  return keyed ? { ...next, providerApiKeys: keyed } : next;
}
