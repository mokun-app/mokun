/**
 * Provider credential-key mapping — the canonical contract lives in the
 * runtime `settings-redaction` owner and is exported browser-safe through
 * `@mokun/runtime/ipc/browser`. This module is a thin re-export so the app
 * keeps its import paths; do not grow a second provider→secret table here.
 */

export {
  API_KEY_FIELDS,
  PROVIDER_SECRET_FIELDS,
  customSlotCredentialKey,
  providerCredentialKey
} from "@mokun/runtime/ipc/browser";
import { providerCredentialKey } from "@mokun/runtime/ipc/browser";

/** Provider id → settings secret field / per-slot credential key. */
export function secretFieldForProvider(providerId: string): string | null {
  return providerCredentialKey(providerId);
}
