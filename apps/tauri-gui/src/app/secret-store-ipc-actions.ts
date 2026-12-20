/**
 * IPC adapter for the secret-store question: each command maps an `executeRaw`
 * envelope to a validated `SecretStoreStatus` or throws the runtime's message.
 */

import type { RuntimePort } from "../application/project-port.js";
import {
  readSecretStoreStatus,
  type SecretStoreActions,
  type SecretStoreStatus
} from "../features/providers/secret-store.js";
import { uiText } from "../i18n/ui-text.js";

export function secretStoreActionsFor(chatStore: RuntimePort): SecretStoreActions {
  const run = async (method: string, params?: unknown): Promise<SecretStoreStatus> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    const status = readSecretStoreStatus(outcome.result);
    if (!status) throw new Error(uiText("secretStore.noStatus"));
    return status;
  };
  return {
    status: () => run("getSecretStoreStatus"),
    setLocalKeyConsent: (localKey) => run("setLocalKeySecretConsent", { localKey })
  };
}
