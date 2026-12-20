/**
 * Wire shape of the secret-store question (`getSecretStoreStatus`,
 * `setLocalKeySecretConsent`) and the action port a prompt drives. Without an
 * OS store, secrets stay in memory until the user agrees to seal them under a
 * key kept on this machine; the runtime owns the answer.
 */

import { isRecord } from "../../domain/is-record.js";

const STORES = ["macos-keychain", "secret-service", "windows-dpapi"] as const;

export type SecretStoreKind = (typeof STORES)[number];

export interface SecretStoreStatus {
  /** The OS store of this machine; `null` = none. */
  store: SecretStoreKind | null;
  /** The user's answer; `null` = not asked yet. */
  localKeyConsent: boolean | null;
  /** `MOKUN_SECRET_STORE=file` already decided for this process. */
  envConsent: boolean;
}

export interface SecretStoreActions {
  status: () => Promise<SecretStoreStatus>;
  setLocalKeyConsent: (localKey: boolean) => Promise<SecretStoreStatus>;
}

export function readSecretStoreStatus(value: unknown): SecretStoreStatus | null {
  if (!isRecord(value) || typeof value.envConsent !== "boolean") return null;
  const { store, localKeyConsent } = value;
  if (store !== null && !(STORES as readonly unknown[]).includes(store)) return null;
  if (localKeyConsent !== null && typeof localKeyConsent !== "boolean") return null;
  return { store: store as SecretStoreKind | null, localKeyConsent, envConsent: value.envConsent };
}

/** Should the client ask: no OS store, nobody answered, no operator decision. */
export function secretStoreNeedsAnswer(status: SecretStoreStatus): boolean {
  return status.store === null && status.localKeyConsent === null && !status.envConsent;
}
