/**
 * The secret-store answer as React state, shared by the one-time prompt and the Settings row:
 * loads the runtime's status once `enabled`, and `choose` records the user's answer.
 */

import { useCallback, useEffect, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { SecretStoreActions, SecretStoreStatus } from "./secret-store.js";

export interface SecretStoreState {
  /** `null` until the runtime answered (or when it cannot). */
  status: SecretStoreStatus | null;
  busy: boolean;
  error: string | null;
  choose: (localKey: boolean) => Promise<void>;
}

export function useSecretStoreStatus(
  actions: SecretStoreActions,
  enabled = true
): SecretStoreState {
  const [status, setStatus] = useState<SecretStoreStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    actions
      .status()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch(() => {
        if (live) setStatus(null);
      });
    return () => {
      live = false;
    };
  }, [actions, enabled]);

  const choose = useCallback(
    async (localKey: boolean): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        setStatus(await actions.setLocalKeyConsent(localKey));
      } catch (failure) {
        setError(uiText("secretStore.saveFailed", { message: unknownErrorMessage(failure) }));
      } finally {
        setBusy(false);
      }
    },
    [actions]
  );

  return { status, busy, error, choose };
}
