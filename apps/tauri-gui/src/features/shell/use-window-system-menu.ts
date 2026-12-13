/**
 * Opens the real Windows system menu from the drawn caption: a right click on
 * an empty part of the title bar (a drag region, never a control) and Alt+Space.
 */

import { useEffect } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  DRAG_REGION_ATTRIBUTE,
  showWindowSystemMenu
} from "../../infrastructure/tauri/window-chrome.js";

const CONTROLS = "button, input, textarea, select, a, summary, [role], [contenteditable]";

/** True for a right click on bare title-bar space. */
export function isEmptyCaptionTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(`[${DRAG_REGION_ATTRIBUTE}]`) !== null && target.closest(CONTROLS) === null;
}

export function useWindowSystemMenu(platform: DesktopPlatform): void {
  useEffect(() => {
    if (platform !== "windows") return;
    const onContextMenu = (event: MouseEvent): void => {
      if (!isEmptyCaptionTarget(event.target)) return;
      event.preventDefault();
      void showWindowSystemMenu(true);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.code !== "Space") return;
      event.preventDefault();
      if (!event.repeat) void showWindowSystemMenu(false);
    };
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [platform]);
}
