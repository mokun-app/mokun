/**
 * View-local shell state of the app root: the persisted shell snapshot with
 * the per-session Canvas, dialog / filter / terminal flags, and the browser
 * companion toggles.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  initialAppShell,
  persistSurface,
  shellBrowserExpandedSet,
  shellBrowserSet
} from "../application/app-shell-store.js";
import {
  persistTerminalOpen,
  readPersistedTerminalOpen
} from "../application/terminal-drawer-store.js";
import { shellBrowserShown } from "../application/shell-changes.js";
import { shellClientSurfaceSelected } from "../application/design-shell.js";
import { shellSettingsLanded } from "../application/settings-shell.js";
import { appLanding } from "../application/settings-destination.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import {
  clearLaunchIntent,
  launchIntentShell,
  subscribeLaunchIntents
} from "../application/launch-intent.js";
import {
  usePrefersDark,
  usePrefersMoreContrast,
  useShellThemeSync,
  useWindowWidth
} from "./app-chrome.js";
import { useChangesSlot } from "./use-changes-slot.js";
import { useBrowserReveal } from "./use-browser-reveal.js";
import { useGuardedShell } from "./use-guarded-shell.js";
import { useSessionCanvas } from "./use-session-canvas.js";
import { createBrowserPanePort } from "./workbench-actions.js";

export function useAppShellState(chatStore: ChatStore, view: ShellChatView) {
  const [storedShell, rawSetShell] = useState(() => initialAppShell());
  const guarded = useGuardedShell(storedShell, rawSetShell);
  const { setShell } = guarded;
  // The onboarding hand-off was read above; a relaunch must not replay it.
  useEffect(() => clearLaunchIntent(), []);
  useEffect(
    () =>
      subscribeLaunchIntents((intent) => {
        if (intent.surface) persistSurface(intent.surface);
        setShell((prev) => {
          const next = { ...prev, ...launchIntentShell(intent, prev.composerSeed?.nonce ?? 0) };
          return intent.surface ? shellClientSurfaceSelected(next, intent.surface) : next;
        });
      }),
    []
  );
  const { shell, ...canvas } = useSessionCanvas(storedShell, setShell, view.focusedSessionId);
  const setSettingsCategory = useCallback(
    (category: string) => setShell((prev) => shellSettingsLanded(prev, appLanding(category))),
    []
  );
  const [settingsQuery, setSettingsQuery] = useState("");
  const [bottomTerminalOpen, setBottomTerminalOpen] = useState(readPersistedTerminalOpen);
  useEffect(() => persistTerminalOpen(bottomTerminalOpen), [bottomTerminalOpen]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const windowWidth = useWindowWidth();
  const prefersDark = usePrefersDark();
  useShellThemeSync(prefersDark, setShell);
  usePrefersMoreContrast();
  const toggleTerminal = useCallback(() => setBottomTerminalOpen((open) => !open), []);
  const toggleBrowser = useCallback(
    () => setShell((prev) => shellBrowserSet(prev, !shellBrowserShown(prev))),
    []
  );
  const revealBrowser = useCallback(() => setShell((prev) => shellBrowserSet(prev, true)), []);
  const toggleBrowserExpanded = useCallback(
    () => setShell((prev) => shellBrowserExpandedSet(prev, !prev.browserExpanded)),
    []
  );
  const changes = useChangesSlot(setShell, view.focusedSessionId);
  const browserPort = useMemo(() => createBrowserPanePort(chatStore), [chatStore]);
  useBrowserReveal(view.stream.scalars.browserPane, view.focusedSessionId, () =>
    setShell((prev) => shellBrowserSet(prev, true))
  );
  return {
    shell,
    setShell,
    leaveGuard: guarded,
    canvas,
    setSettingsCategory,
    settingsQuery,
    setSettingsQuery,
    bottomTerminalOpen,
    setBottomTerminalOpen,
    aboutOpen,
    setAboutOpen,
    windowWidth,
    prefersDark,
    toggleTerminal,
    toggleBrowser,
    toggleBrowserExpanded,
    revealBrowser,
    changes,
    browserPort
  };
}

export type AppShellStateModel = ReturnType<typeof useAppShellState>;
