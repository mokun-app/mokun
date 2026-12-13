/**
 * Settings › Chats & Attachments › Chat folder — Swift `chatsSection` row.
 * The runtime reads `sessionPath` only while `sessionAutoSave` is on; chats
 * are always saved. "Choose…" opens the native folder picker (a `chatFolder`
 * grant, which hands back the display path and is never consumed) and stores
 * the pick as the setting; "Use default" clears it.
 */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { SettingsRecordContext } from "./GenericSettingsSection.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  desktopBridgeAvailable,
  pickDirectory
} from "../../infrastructure/tauri/desktop-bridge.js";
import { StartEllipsisText } from "../../ui/primitives/StartEllipsisText.js";

/** Swift `customSessionFolder`: the custom folder, or null for the default. */
export function customSessionFolder(settings: Record<string, unknown>): string | null {
  const path = typeof settings.sessionPath === "string" ? settings.sessionPath.trim() : "";
  return settings.sessionAutoSave === true && path.length > 0 ? path : null;
}

export function ChatFolderRow({
  mode,
  settings,
  update
}: SettingsRecordContext & { mode: ThemeMode }): JSX.Element {
  const folder = customSessionFolder(settings);
  return (
    <SettingsRow
      mode={mode}
      title={uiText("settings.chatFolder.title")}
      detail={
        folder ? (
          <StartEllipsisText title={folder}>{folder}</StartEllipsisText>
        ) : (
          uiText("settings.chatFolder.default")
        )
      }
    >
      {folder ? (
        <SettingsButton
          mode={mode}
          onClick={() => update({ sessionPath: "", sessionAutoSave: false })}
        >
          {uiText("settings.chatFolder.useDefault")}
        </SettingsButton>
      ) : null}
      {desktopBridgeAvailable() ? (
        <SettingsButton
          mode={mode}
          onClick={() =>
            void pickDirectory({
              title: uiText("settings.chatFolder.pickerTitle"),
              purpose: "chatFolder"
            }).then((picked) => {
              if (picked?.displayPath)
                update({ sessionPath: picked.displayPath, sessionAutoSave: true });
            })
          }
        >
          {uiText("settings.chatFolder.choose")}
        </SettingsButton>
      ) : null}
    </SettingsRow>
  );
}
