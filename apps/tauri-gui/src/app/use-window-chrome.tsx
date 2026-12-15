/**
 * Window chrome composition extracted from `App.tsx`: builds the app-menu
 * model from live shell/chat facts and renders the `WindowChrome` overlay
 * plus the About alert and the update notes dialog. Commands route through the
 * single `useNativeShellWiring().dispatchCommand` plane.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import type {
  ShellCompanion,
  ShellCompanionFocus,
  ShellLayout
} from "../application/derived/shell-layout.js";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import { buildAppMenu, type AppCommand } from "../application/app-menu-model.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { CompactPanelsState } from "../features/shell/CompactPanels.js";
import { UpdateNotesDialog } from "../features/shell/UpdateNotesDialog.js";
import { WindowChrome } from "../features/shell/WindowChrome.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import { isTauriRuntime } from "../infrastructure/tauri/tauri-transport.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { uiText } from "../i18n/ui-text.js";

export interface WindowChromeInput {
  theme: ThemeMode;
  platform: DesktopPlatform;
  layout: ShellLayout;
  panels: CompactPanelsState;
  sidebar: ReactNode;
  inspector: ReactNode;
  view: ShellChatView;
  surface: MokunSurfaceMode;
  /** The Design tab: its canvas is always there, so no browser toggle. */
  design?: boolean;
  terminalVisible: boolean;
  /** Bottom terminal owner (titlebar button on the code surface, Mod+`). */
  toggleTerminal: () => void;
  /** Browser pane toggle; `browserActive` = the chat has a page open (`browserPane`). */
  browserOpen: boolean;
  browserActive: boolean;
  toggleBrowser: () => void;
  canvasOpen: boolean;
  canvasExpanded: boolean;
  activeFileRevealable: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
  railWidth: number;
  companion: ShellCompanion;
  companionFocus: ShellCompanionFocus;
  setCompanionFocus: (focus: ShellCompanionFocus) => void;
  /** Chat / Code switch, centered on the window title row. */
  modeSwitch: ReactNode;
  dispatchCommand: (command: AppCommand) => void;
  /** Help › Check for updates (`capabilities.autoUpdate`). */
  updatesAvailable: boolean;
  /** Help › Restart to update, while a staged update waits. */
  updateReadyVersion: string | null;
  /** The staged update has notes, so Restart to update opens the dialog. */
  updateReadyOpensDialog: boolean;
  /** The release-notes dialog of a staged update, while it is open. */
  updateNotes: {
    version: string;
    notes: string;
    onRestart: () => void;
    onLater: () => void;
  } | null;
  aboutOpen: boolean;
  closeAbout: () => void;
}

function useAppVersion(enabled: boolean): string {
  const [version, setVersion] = useState("—");
  useEffect(() => {
    if (!enabled || !isTauriRuntime()) return;
    let live = true;
    void import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then((value) => {
        if (live) setVersion(value);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [enabled]);
  return version;
}

export function useWindowChrome(input: WindowChromeInput): JSX.Element {
  const { view, platform } = input;
  const generating = view.stream.scalars.generating === true;
  const hasExportableMessages = view.stream.messages.some(
    (message) => message.role === "user" || message.role === "assistant"
  );
  const sections = useMemo(
    () =>
      buildAppMenu({
        platform,
        connected: view.connection === "ready",
        incognitoAvailable: input.surface === "chat" && input.design !== true,
        hasExportableMessages,
        generating,
        terminalVisible: input.terminalVisible,
        inspectorAvailable: input.panels.inspectorAvailable,
        canvasOpen: input.canvasOpen,
        canvasExpanded: input.canvasExpanded,
        activeFileRevealable: input.activeFileRevealable,
        updatesAvailable: input.updatesAvailable,
        updateReadyVersion: input.updateReadyVersion,
        updateReadyOpensDialog: input.updateReadyOpensDialog
      }),
    [
      platform,
      view.connection,
      input.surface,
      input.design,
      hasExportableMessages,
      generating,
      input.terminalVisible,
      input.panels.inspectorAvailable,
      input.canvasOpen,
      input.canvasExpanded,
      input.activeFileRevealable,
      input.updatesAvailable,
      input.updateReadyVersion,
      input.updateReadyOpensDialog
    ]
  );
  const version = useAppVersion(input.aboutOpen);
  const os = platform === "windows" ? "Windows" : platform === "linux" ? "Linux" : "macOS";
  // Memoized so the chrome re-renders for what it shows, not for every root render.
  const stable = useStableActions({
    toggleTerminal: input.toggleTerminal,
    toggleBrowser: input.toggleBrowser,
    setCompanionFocus: input.setCompanionFocus,
    dispatchCommand: input.dispatchCommand
  });
  const {
    surface,
    design,
    terminalVisible,
    browserOpen,
    browserActive,
    companion,
    companionFocus
  } = input;
  const terminal = useMemo(
    () =>
      surface === "code" ? { open: terminalVisible, onToggle: stable.toggleTerminal } : undefined,
    [surface, terminalVisible, stable]
  );
  const browser = useMemo(
    () =>
      design
        ? undefined
        : { open: browserOpen, active: browserActive, onToggle: stable.toggleBrowser },
    [design, browserOpen, browserActive, stable]
  );
  const companionSwitch = useMemo(
    () =>
      companion === "none"
        ? undefined
        : { kind: companion, focus: companionFocus, onFocus: stable.setCompanionFocus },
    [companion, companionFocus, stable]
  );
  return (
    <>
      <WindowChrome
        mode={input.theme}
        platform={platform}
        layout={input.layout}
        panels={input.panels}
        inspectorAvailable={input.panels.inspectorAvailable}
        sidebar={input.sidebar}
        inspector={input.inspector}
        sidebarWidth={input.sidebarWidth}
        inspectorWidth={input.inspectorWidth}
        railWidth={input.railWidth}
        terminal={terminal}
        browser={browser}
        companionSwitch={companionSwitch}
        modeSwitch={input.modeSwitch}
        menuSections={sections}
        onCommand={stable.dispatchCommand}
      />
      {input.updateNotes ? <UpdateNotesDialog mode={input.theme} {...input.updateNotes} /> : null}
      {input.aboutOpen ? (
        <AlertDialog
          mode={input.theme}
          title="Mokun"
          message={uiText("app.about.message", { version, os })}
          actions={[{ label: uiText("app.ok"), role: "default", onSelect: input.closeAbout }]}
          onDismiss={input.closeAbout}
        />
      ) : null}
    </>
  );
}
