/**
 * The switches of Shell & security at one level. A change shows at once and is written key by key; the
 * stored values are read again once no edit is on its way.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { readShellSettings, type ShellSettings } from "../../domain/shell-security.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { saveSettingsPatch, type SettingsRecordPort } from "./save-settings-patch.js";

export interface ShellSettingsState {
  settings: ShellSettings | null;
  failure: string | null;
  change: (patch: Partial<ShellSettings>) => void;
  /** Runs a write that is not a patch (giving a switch back to the app), then reads again. */
  run: (write: () => Promise<void>) => void;
}

/** `version` changes when a switch was changed elsewhere. */
export function useShellSettings(port: SettingsRecordPort, version: number): ShellSettingsState {
  const [settings, setSettings] = useState<ShellSettings | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const pending = useRef(0);
  const load = port.load;

  const reload = useCallback(async (): Promise<void> => {
    if (pending.current > 0) return;
    try {
      const record = await load();
      if (!record) throw new Error(uiText("settings.generic.noRecord"));
      if (pending.current === 0) setSettings(readShellSettings(record));
    } catch (error) {
      setFailure(uiText("shellSecurity.loadFailed", { error: unknownErrorMessage(error) }));
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload, version]);

  const run = useCallback(
    (write: () => Promise<void>): void => {
      pending.current += 1;
      setFailure(null);
      void write()
        .catch((error: unknown) =>
          setFailure(uiText("shellSecurity.saveFailed", { error: unknownErrorMessage(error) }))
        )
        .then(() => {
          pending.current -= 1;
          return reload();
        });
    },
    [reload]
  );

  const change = useCallback(
    (patch: Partial<ShellSettings>): void => {
      setSettings((current) => (current ? { ...current, ...patch } : current));
      run(() => saveSettingsPatch(port, patch));
    },
    [port, run]
  );

  return { settings, failure, change, run };
}
