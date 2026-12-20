/**
 * What a client needs to ask the user about local sealing: which OS store this
 * machine has (`null` → none), what the user answered (`null` → not asked yet)
 * and whether the operator already decided with `MOKUN_SECRET_STORE=file`.
 */

import { envConsentsToLocalKeySecrets, readLocalKeySecretConsent } from "./secret-store-consent.js";
import { sharedOsSecretStore, type OsSecretStoreKind } from "./os-secret-store.js";

export interface SecretStoreStatus {
  /** The OS store only; the local-key backend is the consent's business. */
  store: Exclude<OsSecretStoreKind, "memory" | "local-key"> | null;
  localKeyConsent: boolean | null;
  envConsent: boolean;
}

export function secretStoreStatus(
  configDir: string,
  env: NodeJS.ProcessEnv = process.env
): SecretStoreStatus {
  const kind = sharedOsSecretStore()?.kind;
  return {
    store: kind && kind !== "memory" && kind !== "local-key" ? kind : null,
    localKeyConsent: readLocalKeySecretConsent(configDir) ?? null,
    envConsent: envConsentsToLocalKeySecrets(env)
  };
}
