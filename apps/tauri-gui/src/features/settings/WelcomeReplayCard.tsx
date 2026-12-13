/**
 * Settings › Advanced › Welcome: replays the first-launch tour. It only presents the flow and
 * resets nothing.
 */

import type { JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";

export function WelcomeReplayCard({
  mode,
  onShow
}: {
  mode: ThemeMode;
  onShow: () => void;
}): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.welcome.title")}>
      <SettingsRow
        mode={mode}
        title={uiText("settings.welcome.replay")}
        detail={uiText("settings.welcome.replayDetail")}
      >
        <SettingsButton mode={mode} aria-label={uiText("settings.welcome.replay")} onClick={onShow}>
          {uiText("settings.welcome.show")}
        </SettingsButton>
      </SettingsRow>
    </SettingsPaneCard>
  );
}
