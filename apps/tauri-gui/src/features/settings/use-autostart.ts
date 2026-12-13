/**
 * The "Start Mokun at login" setting (Windows and Linux): read from and written to the native shell
 * (`autostart_status` / `autostart_set`). Settings › Appearance › Background and the Agents
 * screens that explain "schedules need Mokun running" share this one owner.
 */

import { useCallback, useEffect, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  createTrayBridge,
  trayBridgeAvailable,
  type TrayBridge,
  type TrayStatus
} from "../../infrastructure/tauri/tray-bridge.js";

export interface Autostart {
  /** Whether the shell can start Mokun at login; false outside the Windows / Linux shell. */
  available: boolean;
  /** Null until the shell answered. */
  enabled: boolean | null;
  status: TrayStatus | null;
  error: string | null;
  set: (enabled: boolean) => void;
}

/** The shell's own bridge, or null where there is none (browser preview, tests, macOS). */
export function useTrayBridge(): TrayBridge | null {
  const [bridge] = useState(() => (trayBridgeAvailable() ? createTrayBridge() : null));
  return bridge;
}

export function useAutostart(bridge: TrayBridge | null): Autostart {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [status, setStatus] = useState<TrayStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge) return undefined;
    let live = true;
    void bridge.autostart().then(
      (value) => live && setEnabled(value),
      () => undefined
    );
    void bridge.status().then(
      (value) => live && setStatus(value),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [bridge]);

  const set = useCallback(
    (next: boolean) => {
      if (!bridge) return;
      setError(null);
      bridge.setAutostart(next, uiText("tray.backgroundReason")).then(
        (stored) => {
          setEnabled(stored);
          // Asked for on and stored off: the system (the Background portal) said no.
          if (next && !stored) setError(uiText("tray.autostartDenied"));
        },
        (failure) =>
          setError(uiText("tray.autostartFailed", { message: unknownErrorMessage(failure) }))
      );
    },
    [bridge]
  );

  return {
    available: bridge !== null && status?.mode !== "unsupported",
    enabled,
    status,
    error,
    set
  };
}
