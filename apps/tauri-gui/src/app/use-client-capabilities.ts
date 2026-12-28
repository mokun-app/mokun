/**
 * Measured desktop capability report (build facts — sandbox floor, platform)
 * for the capability plane. One owner for the welcome root and the app shell.
 * Defaults resolve before the native report lands; the floor fallback is
 * fail-closed (never advertises downgradeability). `initialPlatform` is the
 * dev-only parity override; the native report always wins when present.
 */

import { useEffect, useState } from "react";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import { getDesktopCapabilities } from "../infrastructure/tauri/native-capabilities.js";
import {
  resolveClientCapabilities,
  type ClientCapabilities,
  type DesktopPlatform
} from "../domain/capabilities.js";
import { setUiPlatform } from "../ui/ui-platform.js";

export function useClientCapabilities(initialPlatform?: DesktopPlatform): ClientCapabilities {
  const [capabilities, setCapabilities] = useState(() =>
    resolveClientCapabilities(initialPlatform ?? "macos", { osShellSandboxRequired: true })
  );
  useEffect(() => {
    if (!desktopBridgeAvailable()) return;
    void getDesktopCapabilities()
      .then((native) => {
        if (!native) return;
        const platform =
          native.platform === "linux" || native.platform === "windows" ? native.platform : "macos";
        setCapabilities(resolveClientCapabilities(platform, { ...native, nativeShell: true }));
        setUiPlatform(platform);
      })
      .catch(() => {});
  }, []);
  // Only a known platform reaches the primitives: an instance's "macos" default before its
  // native report lands must not flip a Windows window back to Mac conventions.
  useEffect(() => {
    if (initialPlatform) setUiPlatform(initialPlatform);
  }, [initialPlatform]);
  return capabilities;
}
