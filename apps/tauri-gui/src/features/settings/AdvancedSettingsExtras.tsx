/**
 * Advanced pane extras: the settings file (JSON export/import) and
 * reset-to-defaults. Scalar fields stay in the schema-driven
 * GenericSettingsSection; these sections mirror Swift `SettingsView+Advanced`
 * "Settings File" / "Reset" and call the existing `resetSettings` /
 * `updateSettings` IPC owners.
 */

import { useRef, useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  SettingsButton,
  SettingsDangerZone,
  SettingsNote,
  SettingsRow
} from "./settings-controls.js";
import { saveTextFile } from "../../infrastructure/export/download-file.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { parseSettingsJson, serializeSettingsJson } from "./settings-json-backup.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface AdvancedBackupActions {
  load: () => Promise<Record<string, unknown> | null>;
  /** Import merges prefs; secrets stay in the keyring unless the file sets new ones. */
  importSettings: (settings: Record<string, unknown>) => Promise<void>;
  reset: () => Promise<Record<string, unknown> | null>;
}

export interface AdvancedSettingsExtrasProps {
  mode: ThemeMode;
  actions: AdvancedBackupActions;
}

function importRequest(onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "settings.import",
    title: uiText("settings.settingsFile.importConfirmTitle"),
    message: uiText("settings.settingsFile.importConfirmMessage"),
    confirmLabel: uiText("settings.settingsFile.importConfirmButton"),
    onConfirm
  };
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (label: string, work: () => Promise<string | void>): Promise<void> => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      const note = await work();
      if (typeof note === "string") setMessage(note);
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const exportJson = (): void => {
    void run("Export", async () => {
      const settings = await actions.load();
      if (!settings) throw new Error(uiText("settings.settingsFile.unavailable"));
      const outcome = await saveTextFile({
        filename: "mokun-settings.json",
        content: serializeSettingsJson(settings),
        mimeType: "application/json"
      });
      if (outcome === "cancelled") return;
      if (outcome !== "saved") throw new Error(uiText("settings.settingsFile.exportFailed"));
      return uiText("settings.settingsFile.exported");
    });
  };

  const importFromFile = (file: File): void => {
    void run("Import", async () => {
      const raw = await file.text();
      const parsed = parseSettingsJson(raw);
      await actions.importSettings(parsed);
      return uiText("settings.settingsFile.imported");
    });
  };

  const resetDefaults = (): void => {
    void run("Reset", async () => {
      const next = await actions.reset();
      if (!next) throw new Error(uiText("settings.settingsFile.resetFailed"));
      return uiText("settings.settingsFile.resetDone");
    });
  };

  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("settings.settingsFile.title")}>
        <SettingsRow
          mode={mode}
          title={uiText("settings.settingsFile.move")}
          detail={uiText("settings.settingsFile.moveDetail")}
        >
          <SettingsButton mode={mode} disabled={busy !== null} onClick={exportJson}>
            {uiText("settings.settingsFile.export")}
          </SettingsButton>
          <SettingsButton
            mode={mode}
            disabled={busy !== null}
            onClick={() => fileInputRef.current?.click()}
          >
            {uiText("settings.settingsFile.import")}
          </SettingsButton>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            aria-label={uiText("settings.settingsFile.importLabel")}
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) confirm.ask(importRequest(() => importFromFile(file)));
            }}
          />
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
      </SettingsPaneCard>

      <SettingsDangerZone mode={mode}>
        <SettingsRow
          mode={mode}
          title={uiText("settings.settingsFile.reset")}
          detail={uiText("settings.settingsFile.resetDetail")}
        >
          <SettingsButton
            mode={mode}
            variant="danger"
            disabled={busy !== null}
            onClick={() => confirm.ask(resetRequest(resetDefaults))}
            aria-label={uiText("settings.settingsFile.reset")}
          >
            {busy === "Reset"
              ? uiText("settings.settingsFile.resetting")
              : uiText("settings.settingsFile.resetButton")}
          </SettingsButton>
        </SettingsRow>
      </SettingsDangerZone>
      {confirm.element}
    </>
  );
}
