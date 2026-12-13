/**
 * Privacy settings — Swift `SettingsPrivacyPane` replica: app-wide facts
 * only. What a project remembers or learns is decided per project, so the
 * pane links to the project group's Memory instead of owning that toggle.
 */

import type { JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import type { CustomizePaneId } from "../../application/shell-modal.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import { platformCopy, type DesktopPlatform } from "../../domain/capabilities.js";
import { credentialStoreName } from "../providers/provider-pane-rows.js";
import { uiText } from "../../i18n/ui-text.js";

export interface PrivacySettingsProps {
  mode: ThemeMode;
  platform: DesktopPlatform;
  onOpenProjectPane: (pane: CustomizePaneId) => void;
}

export function PrivacySettings({
  mode,
  platform,
  onOpenProjectPane
}: PrivacySettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const fact = (title: string, detail?: string): JSX.Element => (
    <SettingsRow key={title} mode={mode} title={title} detail={detail}>
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.success }}>
        <PhosphorGlyph id="check-circle" size={iconSizes.toolbar} />
      </span>
    </SettingsRow>
  );
  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("settings.privacy.onDevice")}>
        {fact(
          uiText("settings.privacy.localFirst"),
          uiText("settings.privacy.localFirstDetail", {
            device: platformCopy(platform).thisDevice,
            store: credentialStoreName(platform)
          })
        )}
        {fact(uiText("settings.privacy.noAccount"))}
        {fact(uiText("settings.privacy.providersOnly"))}
        {fact(uiText("settings.privacy.noReporting"), uiText("settings.privacy.noReportingDetail"))}
      </SettingsPaneCard>
      <SettingsPaneCard
        mode={mode}
        title={uiText("settings.privacy.perProject")}
        subtitle={uiText("settings.privacy.perProjectSubtitle")}
      >
        <SettingsRow
          mode={mode}
          title={uiText("settings.privacy.memory")}
          detail={uiText("settings.privacy.memoryDetail")}
        >
          <SettingsButton mode={mode} onClick={() => onOpenProjectPane("memory")}>
            {uiText("settings.privacy.memoryButton")}
          </SettingsButton>
        </SettingsRow>
      </SettingsPaneCard>
      <SettingsPaneCard mode={mode} title={uiText("settings.privacy.webPages")}>
        <SettingsRow
          mode={mode}
          title={uiText("settings.privacy.browser")}
          detail={uiText("settings.privacy.browserDetail")}
        />
      </SettingsPaneCard>
    </>
  );
}
