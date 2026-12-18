/**
 * Minimal frameless chrome for screens outside the three-column shell (the
 * welcome launcher): a full-width drag strip plus the platform window
 * controls — Swift 00-welcome keeps only the traffic lights. Without it a
 * frameless Windows/Linux window could not be moved or closed before a
 * workspace opens.
 */

import { layers } from "../../ui/theme/tokens.js";
import type { JSX } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { DRAG_REGION_ATTRIBUTE } from "../../infrastructure/tauri/window-chrome.js";
import { useDocumentTheme } from "../../ui/theme/document-theme.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { WindowControls } from "./WindowControls.js";
import { uiText } from "../../i18n/ui-text.js";

export function StandaloneWindowChrome({
  mode,
  platform,
  fixedSize = false
}: {
  mode: ThemeMode;
  platform: DesktopPlatform;
  fixedSize?: boolean;
}): JSX.Element {
  useDocumentTheme(mode);
  const windows = platform === "windows";
  return (
    <header
      aria-label={uiText("shell.window.titleBar")}
      {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        height: SHELL_METRICS.titlebarHeight,
        zIndex: layers.chrome,
        display: "flex",
        alignItems: windows ? "flex-start" : "center",
        justifyContent: platform === "macos" ? "flex-start" : "flex-end",
        padding: platform === "macos" ? "0 0 2px 16px" : windows ? 0 : "0 12px"
      }}
    >
      <WindowControls mode={mode} platform={platform} fixedSize={fixedSize} />
    </header>
  );
}
