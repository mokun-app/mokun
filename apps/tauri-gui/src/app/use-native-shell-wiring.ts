/**
 * App-level native integration hook: native menu commands, chrome hotkeys
 * (Swift `MokunHotKeys`), recent-workspace refresh/open, and the measured
 * desktop capability report. Extracted from `App.tsx`.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { shellModalDismissed, type AppShellState } from "../application/app-shell-store.js";
import type { ClientSurface } from "../application/design-shell.js";
import { shellSettingsPresented } from "../application/settings-shell.js";
import {
  desktopBridgeAvailable,
  listRecentWorkspaces,
  openRecentWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";
import { useClientCapabilities } from "./use-client-capabilities.js";
import type { ExportFormat } from "./export-session-command.js";
import { listenMenuCommands } from "../infrastructure/tauri/desktop-menu.js";
import { windowControls } from "../infrastructure/tauri/window-chrome.js";
import type { ClientCapabilities, DesktopPlatform } from "../domain/capabilities.js";
import {
  APP_SHORTCUTS,
  GLOBAL_HOTKEYS,
  OFF_MAC_ALIAS_HOTKEYS,
  matchesShortcut,
  platformShortcut,
  ZOOM_COMMANDS,
  type AppCommand,
  type ShortcutSpec
} from "../application/app-menu-model.js";
import { stepChatFontSize } from "../features/chat/chat-appearance-prefs.js";
import {
  companionZoomOwns,
  zoomFocusedCompanionPane
} from "../features/shell/use-companion-zoom.js";
import { zoomKeyOf, type DesignPreviewZoomKey } from "@mokun/runtime/design-preview-agent";
import {
  focusComposer,
  findOwnedByTarget,
  openFindInThread,
  runEditCommand
} from "../features/shell/document-commands.js";
import { isOnboardingOpen, requestOnboarding } from "../application/onboarding-store.js";
import { workspaceFromSelection, writeWorkspace } from "../application/workspace-store.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";

export interface NativeShellWiringInput {
  chatStore: ChatStore;
  /** Dispatches shell state updates (view switches). */
  setShell: (update: (prev: AppShellState) => AppShellState) => void;
  /** New-chat owner (same owner as the sidebar affordance). */
  createSession: () => Promise<void>;
  /** Starts an incognito chat (Chat tab only; absent elsewhere, so the command does nothing). */
  createIncognitoSession?: (() => Promise<void>) | undefined;
  /** Stop-generation owner (Cmd+.). */
  stopGeneration: () => void;
  /** Export owner for the native File menu (canonical exportSession path). */
  exportSession: (format: ExportFormat) => Promise<void>;
  /** Bottom-terminal toggle owner (Cmd+`); absent where the surface has no terminal drawer. */
  toggleTerminal?: (() => void) | undefined;
  /** Closes the focused chat's Canvas (`useSessionCanvas`). */
  closeCanvas: () => void;
  /** Fill the window with the Canvas / show the chat again (`useSessionCanvas`). */
  toggleCanvasExpanded: () => void;
  /** View › Reveal Active File in Explorer (the editor's active tab). */
  revealActiveFile: () => void;
  onOpenFolder?: (() => void | Promise<unknown>) | undefined;
  onOpenWorkspace?: ((root: string, name: string, recentId?: string) => void) | undefined;
  /** Durable native workspace lease id (reveal target). */
  workspaceLeaseId?: string | undefined;
  /** Current workspace root (clipboard display path). */
  workspaceRoot?: string | undefined;
  /** Live chat view for the stop-runtime connection id. */
  view?: ShellChatView | undefined;
  /** Fixture/native recent spaces seeding the state (captures + dev). */
  initialRecentSpaces?: WelcomeRecentSpace[] | undefined;
  /** Navigation show/hide owner (Swift ⌃⌘S `toggleSidebar`). */
  toggleSidebar?: (() => void) | undefined;
  /** Inspector show/hide owner (Swift `toggleInspectorForCurrentWindow`). */
  toggleInspector?: (() => void) | undefined;
  /** Help → Keyboard Shortcuts… (Settings → Keyboard). */
  openKeyboardSettings?: (() => void) | undefined;
  /** Help → About Mokun. */
  showAbout?: (() => void) | undefined;
  /** Quick Open palette (Mod+P); the owner refuses while a modal is open. */
  openQuickOpen?: (() => void) | undefined;
  /** Search palette over chats, projects and files (Mod+K); toggles. */
  openSearchPalette?: (() => void) | undefined;
  /** Mod+1/2/3: the window's Code / Chat / Design switch. */
  selectSurface?: ((surface: ClientSurface) => void) | undefined;
  /** Find in Chats (Mod+Shift+F): the palette on the served workspace's chats. */
  openChatSearch?: (() => void) | undefined;
  /** Closes the destination page (Agents, Library, …) that covers the chat column. */
  leaveDestination?: (() => void) | undefined;
  /**
   * Platform before the native report lands. Parity captures pass a dev-only
   * override so Windows/Linux chrome renders in a browser; production leaves
   * it unset and the Rust capability report decides.
   */
  initialPlatform?: DesktopPlatform | undefined;
}

export interface NativeShellWiring {
  /** Fixture/native recent spaces for the switcher popover + welcome. */
  recentSpaces: WelcomeRecentSpace[];
  refreshRecentSpaces: () => Promise<void>;
  openRecentWorkspaceSpace: (space: WelcomeRecentSpace) => Promise<void>;
  /** Measured desktop capability report (build facts, fail-closed default). */
  capabilities: ClientCapabilities;
  /** Copies the current workspace path (display-only clipboard write). */
  copyWorkspacePath: () => void;
  /** Reveals the leased workspace in the OS file manager. */
  revealWorkspace: () => Promise<void>;
  /** Stops the owned runtime + descendants; no auto-reconnect. */
  stopRuntime: () => Promise<void>;
  /** Single command plane for the in-window app menu and context affordances. */
  dispatchCommand: (command: AppCommand) => void;
}

const ZOOM_KEY_OF: Record<(typeof ZOOM_COMMANDS)[DesignPreviewZoomKey], DesignPreviewZoomKey> = {
  "increase-text-size": "in",
  "decrease-text-size": "out",
  "default-text-size": "reset",
  fit: "fit"
};

/** A focused page pane takes the step; otherwise the chat text does (Fit is the pane's alone). */
function stepZoom(key: DesignPreviewZoomKey): void {
  if (zoomFocusedCompanionPane(key) || key === "fit") return;
  stepChatFontSize(key);
}

/**
 * The commands that first close the open dialog, then act on the chat column; false for every
 * other command. Incognito exists in the Chat tab only (`createIncognitoSession` absent elsewhere).
 */
export function dismissingCommand(command: AppCommand, input: NativeShellWiringInput): boolean {
  // A command that acts on the chat must first uncover it.
  const act = (run: () => void, entersChat = false): true => {
    input.setShell((prev) => shellModalDismissed(prev));
    if (entersChat) input.leaveDestination?.();
    run();
    return true;
  };
  switch (command) {
    case "new-chat":
      return act(() => void input.createSession(), true);
    case "new-incognito-chat":
      return input.createIncognitoSession
        ? act(() => void input.createIncognitoSession?.(), true)
        : true;
    case "go-to-chat":
      return act(() => {}, true);
    case "show-code":
      return act(() => input.selectSurface?.("code"));
    case "show-chat":
      return act(() => input.selectSurface?.("chat"), true);
    case "show-design":
      return act(() => input.selectSurface?.("design"));
    case "focus-composer":
      return act(() => requestAnimationFrame(() => focusComposer()), true);
    case "find-in-thread":
      return act(() => requestAnimationFrame(() => openFindInThread()));
    case "find-in-chats":
      return act(() => input.openChatSearch?.());
    default:
      return false;
  }
}

const SURFACE_COMMANDS: ReadonlySet<AppCommand> = new Set([
  "show-code",
  "show-chat",
  "show-design"
]);

/** The global chrome hotkeys: spec → command. */
function hotkeyTable(): ReadonlyArray<readonly [ShortcutSpec, AppCommand]> {
  return [
    ...GLOBAL_HOTKEYS,
    ...(windowControls() ? [[APP_SHORTCUTS.closeWindow, "close-window"] as const] : [])
  ];
}

/** A native recent-workspace entry as the switcher / welcome row shows it. */
function recentSpaceOf(
  entry: Awaited<ReturnType<typeof listRecentWorkspaces>>[number]
): WelcomeRecentSpace {
  return {
    id: entry.id,
    name: entry.name,
    path: entry.displayPath,
    lastOpened: entry.lastOpened,
    ...(entry.instructionFile ? { instructionFile: entry.instructionFile } : {})
  };
}

/** Keydown listener for the chrome hotkeys; zoom chords go by `zoomKeyOf`, not a spec match. */
export function chromeKeydownHandler(
  table: ReadonlyArray<readonly [ShortcutSpec, AppCommand]>,
  platform: DesktopPlatform,
  dispatch: (command: AppCommand) => void
): (event: KeyboardEvent) => void {
  return (event) => {
    // `+` is Shift+= on most layouts, so the zoom chords go by `zoomKeyOf`, not a spec match.
    const zoom = zoomKeyOf(event);
    if (zoom && !event.defaultPrevented && !companionZoomOwns(event.target)) {
      event.preventDefault();
      dispatch(ZOOM_COMMANDS[zoom]);
      return;
    }
    const hit = (platform === "macos" ? table : [...table, ...OFF_MAC_ALIAS_HOTKEYS]).find(
      ([spec]) => matchesShortcut(event, platformShortcut(spec, platform))
    );
    if (!hit) return;
    // Mod+F inside the editor / terminal (or a field that already took it) is theirs.
    if (
      hit[1] === "find-in-thread" &&
      (event.defaultPrevented || findOwnedByTarget(event.target))
    ) {
      return;
    }
    // The search palette jumps groups on the same keys and has already handled them.
    if (event.defaultPrevented && SURFACE_COMMANDS.has(hit[1])) return;
    event.preventDefault();
    dispatch(hit[1]);
  };
}

/** Native menu clicks (`mokun://menu`) into the command plane: one subscription for the app's life. */
function useNativeMenuCommands(dispatch: { current: (command: AppCommand) => void }): void {
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void listenMenuCommands((command) => dispatch.current(command)).then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [dispatch]);
}

export function useNativeShellWiring(input: NativeShellWiringInput): NativeShellWiring {
  const { setShell, stopGeneration, toggleTerminal, onOpenFolder, onOpenWorkspace } = input;

  // One command plane (Swift `MokunMenuCommands`): the native macOS menu, the
  // in-window Windows/Linux app menu and the hotkeys all dispatch here; the
  // ref keeps one subscription while handlers stay fresh.
  const commandDispatch = useRef<(command: AppCommand) => void>(() => {});
  commandDispatch.current = (command) => {
    if (isOnboardingOpen()) return;
    if (dismissingCommand(command, input)) return;
    switch (command) {
      case "open-folder":
        void onOpenFolder?.();
        return;
      case "settings":
        setShell((prev) => shellSettingsPresented(prev));
        return;
      case "export-markdown":
      case "export-html":
      case "export-json":
      case "export-pdf":
        void input.exportSession(command.slice("export-".length) as ExportFormat);
        return;
      case "close-window":
        windowControls()?.close();
        return;
      case "undo":
      case "redo":
      case "cut":
      case "copy":
      case "paste":
      case "select-all":
        runEditCommand(command);
        return;
      case "toggle-terminal":
        toggleTerminal?.();
        return;
      case "toggle-sidebar":
        input.toggleSidebar?.();
        return;
      case "toggle-inspector":
        input.toggleInspector?.();
        return;
      case "toggle-canvas-expanded":
        input.toggleCanvasExpanded();
        return;
      case "close-canvas":
        input.closeCanvas();
        return;
      case "reveal-active-file":
        input.revealActiveFile();
        return;
      case "stop-generation":
        stopGeneration();
        return;
      case "keyboard-shortcuts":
        input.openKeyboardSettings?.();
        return;
      case "about":
        input.showAbout?.();
        return;
      case "show-onboarding":
        requestOnboarding();
        return;
      case "quick-open":
        input.openQuickOpen?.();
        return;
      case "increase-text-size":
      case "decrease-text-size":
      case "default-text-size":
      case "fit":
        stepZoom(ZOOM_KEY_OF[command]);
        return;
      case "search-everything":
        input.openSearchPalette?.();
        return;
    }
  };
  const dispatchCommand = useCallback((command: AppCommand): void => {
    commandDispatch.current(command);
  }, []);
  useNativeMenuCommands(commandDispatch);

  // Global chrome hotkeys — exact Swift `MokunHotKeys` map with Cmd → Ctrl on
  // Windows/Linux. Find in Thread (Cmd/Ctrl+F) stays with ChatView; Edit keys
  // stay native to the focused field.
  const capabilities = useClientCapabilities(input.initialPlatform);
  const platform = capabilities.platform;
  useEffect(() => {
    const onKeyDown = chromeKeydownHandler(hotkeyTable(), platform, (command) =>
      commandDispatch.current(command)
    );
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [platform]);

  // Native recent spaces feed the code-surface switcher popover
  // (`CodeWorkspaceSwitcherPopover` recents). Selection opens through the
  // durable native lease, never the display path.
  const [recentSpaces, setRecentSpaces] = useState<WelcomeRecentSpace[]>(
    input.initialRecentSpaces ?? []
  );
  const refreshRecentSpaces = useCallback(async (): Promise<void> => {
    if (!desktopBridgeAvailable()) return;
    try {
      const entries = await listRecentWorkspaces();
      setRecentSpaces(entries.map(recentSpaceOf));
    } catch {
      // Non-fatal: the popover recents stay empty until the bridge answers.
    }
  }, []);
  useEffect(() => {
    void refreshRecentSpaces();
  }, [refreshRecentSpaces]);

  const openRecentWorkspaceSpace = useCallback(
    async (space: WelcomeRecentSpace): Promise<void> => {
      try {
        const prepared = await openRecentWorkspace(space.id);
        const next = workspaceFromSelection(prepared);
        writeWorkspace(next);
        onOpenWorkspace?.(next.root, next.name, next.recentId);
        void refreshRecentSpaces();
      } catch {
        // Native resolution failed (removed/renamed folder) — keep the shell.
      }
    },
    [onOpenWorkspace, refreshRecentSpaces]
  );

  const copyWorkspacePath = useCallback((): void => {
    if (!input.workspaceRoot) return;
    void navigator.clipboard?.writeText(input.workspaceRoot);
  }, [input.workspaceRoot]);

  const revealWorkspace = useCallback(async (): Promise<void> => {
    if (!input.workspaceLeaseId) return;
    const { revealWorkspace: revealNative } =
      await import("../infrastructure/tauri/desktop-bridge.js");
    await revealNative(input.workspaceLeaseId).catch(() => {});
  }, [input.workspaceLeaseId]);

  const stopRuntime = useCallback(async (): Promise<void> => {
    const connectionId = input.view?.stream.connectionId;
    if (!connectionId) return;
    const { stopRuntime: stopNative } = await import("../infrastructure/tauri/desktop-bridge.js");
    await stopNative(connectionId)
      .catch(() => {})
      .finally(() => {
        void input.chatStore.disconnect();
        void refreshRecentSpaces();
      });
  }, [input.view, input.chatStore, refreshRecentSpaces]);

  return {
    recentSpaces,
    refreshRecentSpaces,
    openRecentWorkspaceSpace,
    capabilities,
    copyWorkspacePath,
    revealWorkspace,
    stopRuntime,
    dispatchCommand
  };
}

/** Utility executeRaw wrapper (settings secret round-trip). */
export async function syncSettingsToRuntime(chatStore: ChatStore): Promise<void> {
  const outcome = await chatStore.executeRaw("getSettings", undefined);
  if (outcome.kind !== "ok" || !isRecord(outcome.result)) return;
  await chatStore.executeRaw("updateSettings", { settings: outcome.result });
}
