/**
 * The shell over the window's native backdrop (Swift `ShellWindowGround(translucent:)`):
 * `<html>` and `<body>` paint nothing beneath the translucent ground while it shows
 * (`html[data-ground="glass"]` in `globals.css`), and the backdrop takes the app's own
 * light / dark mode rather than the system's.
 */

import { useLayoutEffect } from "react";
import { setWindowGroundTheme } from "../../infrastructure/tauri/window-chrome.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export function useWindowGround(translucent: boolean, mode: ThemeMode): void {
  useLayoutEffect(() => {
    if (!translucent) return;
    const root = document.documentElement;
    root.dataset.ground = "glass";
    return () => {
      delete root.dataset.ground;
    };
  }, [translucent]);
  useLayoutEffect(() => {
    if (translucent) void setWindowGroundTheme(mode === "dark").catch(() => {});
  }, [translucent, mode]);
}
