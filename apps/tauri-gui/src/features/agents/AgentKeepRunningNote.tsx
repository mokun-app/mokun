/**
 * "Schedules and folder triggers only fire while Mokun is running", with the
 * "Start Mokun at login" switch inline. The setting is Settings › Appearance ›
 * Background's (`useAutostart`); nothing is drawn where the shell has no such
 * setting (browser preview, macOS).
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { useAutostart, useTrayBridge } from "../settings/use-autostart.js";

export function AgentKeepRunningNote({
  mode,
  onlyWhenOff = false
}: {
  mode: ThemeMode;
  /** The page's notice goes away once the setting is on; the editor's line stays. */
  onlyWhenOff?: boolean;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const autostart = useAutostart(useTrayBridge());
  if (!autostart.available || (onlyWhenOff && autostart.enabled !== false)) return null;
  const label = uiText("tray.autostartLabel");
  return (
    <div
      role="note"
      style={{
        display: "grid",
        gap: 6,
        padding: onlyWhenOff ? 12 : 0,
        borderRadius: radii.card,
        background: onlyWhenOff ? palette.panelMuted : "transparent",
        ...sizeStyle("caption"),
        color: palette.inkSecondary
      }}
    >
      <span>{uiText("agents.keepAlive.onlyWhileRunning")}</span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Switch
          mode={mode}
          size="small"
          checked={autostart.enabled === true}
          disabled={autostart.enabled === null}
          label={label}
          onToggle={() => autostart.set(autostart.enabled !== true)}
        />
        {label}
      </span>
      {autostart.error ? <span style={{ color: palette.danger }}>{autostart.error}</span> : null}
    </div>
  );
}
