/**
 * Two small guards of the composer's bar: a Stop that shows "stopping" until
 * the run really ends (or the cancel fails), and a folder pick that runs once
 * at a time.
 */

import { useEffect, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import { uiText } from "../../i18n/ui-text.js";

export function useStopRequest(
  generating: boolean,
  cancel: () => Promise<void>
): { stopping: boolean; stop: () => void } {
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!generating) setStopping(false);
  }, [generating]);
  return {
    stopping,
    stop: () => {
      setStopping(true);
      cancel().catch((error: unknown) => {
        setStopping(false);
        showToast(
          error instanceof Error && error.message
            ? error.message
            : uiText("chat.composer.stopFailed"),
          {
            isError: true
          }
        );
      });
    }
  };
}

/** `action` wrapped so a second call while the first is pending does nothing; undefined stays undefined. */
export function useSingleFlight(
  action: (() => Promise<unknown>) | undefined
): (() => void) | undefined {
  const [busy, setBusy] = useState(false);
  if (!action) return undefined;
  return () => {
    if (busy) return;
    setBusy(true);
    void action().finally(() => setBusy(false));
  };
}
