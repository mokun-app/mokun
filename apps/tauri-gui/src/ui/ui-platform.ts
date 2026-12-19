/**
 * The desktop platform as primitives see it. The capability hook publishes
 * the resolved platform here once, so shared controls (alert and dialog
 * button order, menu highlight) follow the OS convention without every
 * caller threading a prop through.
 */

import { useSyncExternalStore } from "react";
import { platformCopy, type DesktopPlatform } from "../domain/capabilities.js";
import { setUiDevice } from "../i18n/ui-text.js";
import { applyPlatformType } from "./theme/platform-type.js";

let current: DesktopPlatform = "macos";
const listeners = new Set<() => void>();

export function setUiPlatform(platform: DesktopPlatform): void {
  if (platform === current) return;
  current = platform;
  setUiDevice(platformCopy(platform).thisDevice);
  if (typeof document !== "undefined") applyPlatformType(platform);
  for (const listener of listeners) listener();
}

/** The platform outside a render (presenters that run lazily, like the tray's text). */
export function currentUiPlatform(): DesktopPlatform {
  return current;
}

export function useUiPlatform(): DesktopPlatform {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => "macos"
  );
}
