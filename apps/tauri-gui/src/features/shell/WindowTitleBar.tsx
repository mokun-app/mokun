/**
 * Frameless-window drag surface over the detail column. Swift keeps the
 * centre titlebar visually empty; window controls, the app menu and the
 * inspector toggle live in the window-level `WindowChrome` overlay so they
 * sit at the true window corners regardless of which columns are shown.
 */

import { layers } from "../../ui/theme/tokens.js";
import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { DRAG_REGION_ATTRIBUTE } from "../../infrastructure/tauri/window-chrome.js";
import { uiText } from "../../i18n/ui-text.js";

export interface WindowTitleBarProps {
  mode: ThemeMode;
}

export function WindowTitleBar({ mode }: WindowTitleBarProps): JSX.Element {
  return (
    <header
      aria-label={uiText("shell.window.titleBar")}
      data-theme={mode}
      {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
      style={{
        position: "relative",
        zIndex: layers.chrome,
        height: SHELL_METRICS.titlebarHeight,
        background: "transparent"
      }}
    />
  );
}
