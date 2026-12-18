/**
 * Settings › Backup › Settings file: the JSON export and import of the
 * preferences (Swift "Settings File"). Import goes through the existing
 * `updateSettings` owner; secrets stay in the keyring unless the file sets new ones.
 */

import { useRef, useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote, SettingsRow } from "./settings-controls.js";
import { saveTextFile } from "../../infrastructure/export/download-file.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { parseSettingsJson, serializeSettingsJson } from "./settings-json-backup.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface SettingsFileActions {
  load: () => Promise<Record<string, unknown> | null>;
  importSettings: (settings: Record<string, unknown>) => Promise<void>;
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

export function SettingsFileSettings({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: SettingsFileActions;
}): JSX.Element {
  const palette = paletteFor(mode);
  const confirm = useConfirmAlert(mode);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<string | void>): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const note = await work();
      if (typeof note === "string") setMessage(note);
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const exportJson = (): void => {
    void run(async () => {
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
    void run(async () => {
      await actions.importSettings(parseSettingsJson(await file.text()));
      return uiText("settings.settingsFile.imported");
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
          <SettingsButton mode={mode} disabled={busy} onClick={exportJson}>
            {uiText("settings.settingsFile.export")}
          </SettingsButton>
          <SettingsButton mode={mode} disabled={busy} onClick={() => fileInputRef.current?.click()}>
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
      {confirm.element}
    </>
  );
}
