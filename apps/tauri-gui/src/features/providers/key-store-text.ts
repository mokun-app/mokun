/**
 * Where an entered key lives, as the shell reports it: `storeName` is the OS store's name, or null
 * while the shell holds keys in memory only (no keyring, or it does not answer). The sentences that
 * name a store then say that the key is gone when Mokun quits.
 */

import { useEffect, useState } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import { credentialStoreName } from "./provider-pane-rows.js";

/** A key that is never written; `persistent` is the same in every answer. */
const PROBE_KEY = "__mokun_store_probe__";

/** `revision` asks again: a save can turn the store memory-only. Unanswered counts as persistent. */
export function useKeyStoreName(
  platform: DesktopPlatform,
  bridge: CredentialBridge | null,
  revision: unknown
): string | null {
  const [persistent, setPersistent] = useState(true);
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .status([PROBE_KEY])
      .then(([status]) => {
        if (!cancelled && status) setPersistent(status.persistent);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bridge, revision]);
  return persistent ? credentialStoreName(platform) : null;
}

export function savedKeyText(store: string | null): string {
  return store === null
    ? uiText("providerPane.key.keptUntilQuit")
    : uiText("providerPane.key.savedIn", { store });
}

export function keyHintText(store: string | null): string {
  return store === null
    ? uiText("providerPane.key.hintUntilQuit")
    : uiText("providerPane.key.hint", { store });
}

export function keyListFooterText(store: string | null): string {
  return store === null
    ? uiText("providerPane.empty.storeUntilQuit")
    : uiText("providerPane.empty.store", { store });
}

export function onboardingKeyText(store: string | null): string {
  return store === null
    ? uiText("onboarding.model.keyUntilQuit")
    : uiText("onboarding.model.keyStore", { store });
}
