/**
 * Single capability plane for the Tauri client.
 * Components must read this object — never scatter `process.platform`
 * conditions through feature code. Mac-only affordances are honestly
 * disabled with a reason; UI visibility alone is not enforcement (the
 * runtime rejects unsupported native actions on dispatch).
 */

import { uiText } from "../i18n/ui-text.js";

export type DesktopPlatform = "linux" | "windows" | "macos";

export interface CapabilityState {
  available: boolean;
  /** Machine-readable reason; stable strings for negative UI tests. */
  reason?: "not-implemented" | "preview-gated" | "native-shell-only";
}

export interface ClientCapabilities {
  platform: DesktopPlatform;
  chatStreaming: CapabilityState;
  sessionsProjects: CapabilityState;
  inspectorCanvas: CapabilityState;
  workspaceEditor: CapabilityState;
  mcpSkillsMemorySettings: CapabilityState;
  dictation: CapabilityState;
  readAloud: CapabilityState;
  fileDialogs: CapabilityState;
  sidecarRuntime: CapabilityState;
  autoUpdate: CapabilityState;
  /**
   * OS notifications (official Tauri notification plugin, capability-scoped
   * to `notify` + permission checks). Only the native shell has the plugin;
   * the browser/parity build reports `native-shell-only`.
   */
  systemNotifications: CapabilityState;
  /**
   * Measured, not inferred: the Tauri shell pins the sandbox floor
   * (non-downgradable `require`) in the sidecar spawn — settings cannot lower
   * local execution containment in the desktop app.
   */
  osShellSandboxRequired: boolean;
  /**
   * User home directory from the native shell (Swift `FileManager.homeDirectory`).
   * Empty when unknown — callers must leave absolute paths unabbreviated.
   */
  homeDir: string;
  /**
   * File-manager reveal verb: "Reveal in Finder" / "Show in Explorer" /
   * "Show in Files". Every reveal affordance reads this — never a literal.
   */
  revealInFileManagerLabel: string;
  /**
   * Measured by the shell: the main window shows a Mica backdrop (Windows 11),
   * so the shell ground is painted translucent over it. False elsewhere.
   */
  translucentGround: boolean;
}

export interface PlatformCopy {
  revealInFileManager: string;
  thisDevice: string;
  /** First person, for sentences like "access data on my Mac". */
  myDevice: string;
}

/**
 * Platform copy for the Swift macOS strings ("Reveal in Finder", "this Mac").
 * The single owner — components receive the resolved strings (or the
 * capability-plane platform) and never branch on the OS themselves.
 */
export function platformCopy(platform: DesktopPlatform): PlatformCopy {
  switch (platform) {
    case "windows":
      return {
        revealInFileManager: uiText("app.domain.platform.revealWindows"),
        thisDevice: uiText("app.domain.platform.deviceWindows"),
        myDevice: uiText("app.domain.platform.myDeviceWindows")
      };
    case "linux":
      return {
        revealInFileManager: uiText("app.domain.platform.revealLinux"),
        thisDevice: uiText("app.domain.platform.deviceLinux"),
        myDevice: uiText("app.domain.platform.myDeviceLinux")
      };
    default:
      return {
        revealInFileManager: uiText("app.domain.platform.revealMac"),
        thisDevice: uiText("app.domain.platform.deviceMac"),
        myDevice: uiText("app.domain.platform.myDeviceMac")
      };
  }
}

const YES: CapabilityState = { available: true };

/**
 * Resolve the desktop capability matrix. `platform` is the OS the Tauri
 * shell reports via `get_desktop_capabilities`; it is not sniffed in the
 * webview. Dictation and read-aloud run on the runtime's own models (whisper, the bundled
 * voices), so every platform has them.
 */
export function resolveClientCapabilities(
  platform: DesktopPlatform,
  native?: {
    osShellSandboxRequired?: boolean;
    homeDir?: string;
    nativeShell?: boolean;
    autoUpdate?: boolean;
    translucentGround?: boolean;
  }
): ClientCapabilities {
  const copy = platformCopy(platform);
  return {
    platform,
    chatStreaming: YES,
    sessionsProjects: YES,
    inspectorCanvas: YES,
    workspaceEditor: YES,
    mcpSkillsMemorySettings: YES,
    // The webview records and the runtime's whisper transcribes (`speech_dictate`); whether whisper
    // is installed is `speechStatus`'s answer, not a platform fact.
    dictation: YES,
    // The runtime's bundled voices speak through the shell on every platform; whether they are
    // installed is `speechStatus`'s answer, not a platform fact.
    readAloud: YES,
    fileDialogs: YES,
    sidecarRuntime: YES,
    // Measured by the shell: a `mokun-setup` install with a feed and a release key.
    autoUpdate: native?.autoUpdate === true ? YES : { available: false, reason: "not-implemented" },
    systemNotifications:
      native?.nativeShell === true ? YES : { available: false, reason: "native-shell-only" },
    // Fallback true: this build always sets the floor; a missing native report
    // must not advertise downgradeability.
    osShellSandboxRequired: native?.osShellSandboxRequired !== false,
    homeDir: typeof native?.homeDir === "string" ? native.homeDir : "",
    revealInFileManagerLabel: copy.revealInFileManager,
    translucentGround: native?.translucentGround === true
  };
}
