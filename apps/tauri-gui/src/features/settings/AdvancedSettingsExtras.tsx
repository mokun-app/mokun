/**
 * Settings › Advanced › Reset: the danger zone that returns every setting to
 * its default through the existing `resetSettings` owner (Swift "Reset").
 */

import { useState, type JSX } from "react";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  SettingsButton,
  SettingsDangerZone,
  SettingsNote,
  SettingsRow
} from "./settings-controls.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface AdvancedBackupActions {
  reset: () => Promise<Record<string, unknown> | null>;
}

export interface AdvancedSettingsExtrasProps {
  mode: ThemeMode;
  actions: AdvancedBackupActions;
}

function resetRequest(onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "settings.reset",
    title: uiText("settings.settingsFile.resetConfirmTitle"),
    message: uiText("settings.settingsFile.resetConfirmMessage"),
    confirmLabel: uiText("settings.settingsFile.resetConfirmButton"),
    onConfirm
  };
}

export function AdvancedSettingsExtras({
  mode,
  actions
}: AdvancedSettingsExtrasProps): JSX.Element {
  const palette = paletteFor(mode);
  const confirm = useConfirmAlert(mode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetDefaults = (): void => {
    setBusy(true);
    setError(null);
    setMessage(null);
    void actions
      .reset()
      .then((next) => {
        if (!next) throw new Error(uiText("settings.settingsFile.resetFailed"));
        setMessage(uiText("settings.settingsFile.resetDone"));
      })
      .catch((err: unknown) => setError(unknownErrorMessage(err)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <SettingsDangerZone mode={mode}>
        <SettingsRow
          mode={mode}
          title={uiText("settings.settingsFile.reset")}
          detail={uiText("settings.settingsFile.resetDetail")}
        >
          <SettingsButton
            mode={mode}
            variant="danger"
            disabled={busy}
            onClick={() => confirm.ask(resetRequest(resetDefaults))}
            aria-label={uiText("settings.settingsFile.reset")}
          >
            {busy
              ? uiText("settings.settingsFile.resetting")
              : uiText("settings.settingsFile.resetButton")}
          </SettingsButton>
        </SettingsRow>
        {message !== null ? (
          <SettingsNote mode={mode}>
            <span role="status" style={{ color: palette.success }}>
              {message}
            </span>
          </SettingsNote>
        ) : null}
        {error !== null ? (
          <SettingsNote mode={mode}>
            <InlineError mode={mode}>{error}</InlineError>
          </SettingsNote>
        ) : null}
      </SettingsDangerZone>
      {confirm.element}
    </>
  );
}
