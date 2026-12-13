/**
 * Chats & attachments › "Open Mokun at login" (Windows and Linux): the toggle
 * for starting Mokun in the background, plus what closing the window does while
 * an agent has a schedule or folder trigger — the native shell reports whether
 * a system tray exists (`tray_status`); without one the window minimizes instead
 * of hiding. Renders rows only: the pane's own card holds them.
 */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { TrayBridge, TrayStatus } from "../../infrastructure/tauri/tray-bridge.js";
import { uiText } from "../../i18n/ui-text.js";
import { SettingsNote, SettingsToggleRow } from "./settings-controls.js";
import { useAutostart } from "./use-autostart.js";

export interface AutostartRowProps {
  mode: ThemeMode;
  /** `null` outside the desktop shell (browser preview / tests). */
  bridge: TrayBridge | null;
}

export function trayStatusNote(status: TrayStatus | null): string | null {
  if (status === null || status.mode === "unsupported") return null;
  return status.mode === "tray" ? uiText("tray.statusTray") : uiText("tray.statusMinimize");
}

export function AutostartRow({ mode, bridge }: AutostartRowProps): JSX.Element | null {
  const autostart = useAutostart(bridge);
  if (!bridge || !autostart.available) return null;
  const note = trayStatusNote(autostart.status);
  return (
    <>
      <SettingsToggleRow
        mode={mode}
        label={uiText("settings.schema.chats.loginItem")}
        detail={uiText("settings.schema.chats.loginItemDetail")}
        checked={autostart.enabled === true}
        onChange={autostart.set}
      />
      {note ? <SettingsNote mode={mode}>{note}</SettingsNote> : null}
      {autostart.error ? <SettingsNote mode={mode}>{autostart.error}</SettingsNote> : null}
    </>
  );
}
