/**
 * Settings › Backup › Project index — Swift `projectIndexSection`: recovery
 * that rebuilds `Chat Projects/index.json` from the manifests on disk through
 * the runtime owner (`rebuildChatProjectIndex`).
 */

import { useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote, SettingsRow } from "./settings-controls.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ProjectIndexSettingsProps {
  mode: ThemeMode;
  rebuild: () => Promise<{ success: boolean; count?: number; error?: string }>;
}

export function ProjectIndexSettings({ mode, rebuild }: ProjectIndexSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (): Promise<void> => {
    setBusy(true);
    setOutcome(null);
    try {
      const result = await rebuild();
      setOutcome(
        result.success
          ? {
              ok: true,
              text: uiText("settings.projectIndex.rebuilt", { count: result.count ?? 0 })
            }
          : { ok: false, text: result.error ?? uiText("settings.projectIndex.failed") }
      );
    } catch (err) {
      setOutcome({ ok: false, text: unknownErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.projectIndex.title")}>
      <SettingsRow
        mode={mode}
        title={uiText("settings.projectIndex.rebuild")}
        detail={uiText("settings.projectIndex.detail")}
      >
        <SettingsButton
          mode={mode}
          disabled={busy}
          title={uiText("settings.projectIndex.hint")}
          onClick={() => void run()}
        >
          {busy
            ? uiText("settings.projectIndex.rebuilding")
            : uiText("settings.projectIndex.rebuild")}
        </SettingsButton>
      </SettingsRow>
      {outcome ? (
        <SettingsNote mode={mode}>
          <span style={{ color: outcome.ok ? palette.success : palette.danger }}>
            {outcome.text}
          </span>
        </SettingsNote>
      ) : null}
    </SettingsPaneCard>
  );
}
