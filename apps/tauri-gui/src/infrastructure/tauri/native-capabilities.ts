/** What the shell measured about itself and this computer (Rust `get_desktop_capabilities`). */

import { invoke } from "@tauri-apps/api/core";

export interface NativeCapabilities {
  platform: string;
  osShellSandboxRequired: boolean;
  homeDir: string;
  /** This copy was installed by `mokun-setup` and can update itself. */
  autoUpdate: boolean;
  /** The main window shows a Mica backdrop under the ground. */
  translucentGround: boolean;
  /** Typing `mokun` in a terminal opens the terminal client. */
  terminalCommand: boolean;
}

/** Measured desktop capability report (build-time facts, not user settings). */
export async function getDesktopCapabilities(): Promise<NativeCapabilities | null> {
  const native = await invoke<Record<string, unknown> | null>("get_desktop_capabilities");
  if (!native || typeof native !== "object") return null;
  return {
    platform: typeof native.platform === "string" ? native.platform : "unknown",
    osShellSandboxRequired: native.osShellSandboxRequired === true,
    homeDir: typeof native.homeDir === "string" ? native.homeDir : "",
    autoUpdate: native.autoUpdate === true,
    translucentGround: native.translucentGround === true,
    terminalCommand: native.terminalCommand === true
  };
}
