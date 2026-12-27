/**
 * Where an entered key lives, as the shell reports it: the OS store, Mokun's own encrypted file (no
 * OS store, with the user's consent) or memory only, where the key is gone when Mokun quits.
 */

import { useEffect, useState } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import type {
  CredentialBridge,
  CredentialStatus
} from "../../infrastructure/tauri/credential-bridge.js";
import { credentialStoreName } from "./provider-pane-rows.js";

/** `name` is what the sentences call the OS store. */
export type KeyStore = { name: string } | "file" | "memory";

/** A key held only in memory (entered before the store answered) decides, wherever a new one would go. */
function storeKind(status: CredentialStatus): "os" | "file" | "memory" {
  return status.persistent ? (status.store ?? "os") : "memory";
}

/** A key that is never written; `persistent` is the same in every answer. */
const PROBE_KEY = "__mokun_store_probe__";

/** `revision` asks again: a save can turn the store memory-only. Unanswered counts as persistent. */
export function useKeyStoreName(
  platform: DesktopPlatform,
  bridge: CredentialBridge | null,
  revision: unknown
): KeyStore {
  const [kind, setKind] = useState<"os" | "file" | "memory">("os");
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .status([PROBE_KEY])
      .then(([status]) => {
        if (!cancelled && status) setKind(storeKind(status));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bridge, revision]);
  return kind === "os" ? { name: credentialStoreName(platform) } : kind;
}

export function savedKeyText(store: KeyStore): string {
  if (store === "memory") return uiText("providerPane.key.keptUntilQuit");
  if (store === "file") return uiText("providerPane.key.savedInFile");
  return uiText("providerPane.key.savedIn", { store: store.name });
}

export function keyHintText(store: KeyStore): string {
  if (store === "memory") return uiText("providerPane.key.hintUntilQuit");
  if (store === "file") return uiText("providerPane.key.hintFile");
  return uiText("providerPane.key.hint", { store: store.name });
}

export function keyListFooterText(store: KeyStore): string {
  if (store === "memory") return uiText("providerPane.empty.storeUntilQuit");
  if (store === "file") return uiText("providerPane.empty.storeFile");
  return uiText("providerPane.empty.store", { store: store.name });
}

export function onboardingKeyText(store: KeyStore): string {
  if (store === "memory") return uiText("onboarding.model.keyUntilQuit");
  if (store === "file") return uiText("onboarding.model.keyFile");
  return uiText("onboarding.model.keyStore", { store: store.name });
}
