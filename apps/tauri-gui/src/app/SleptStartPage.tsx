/**
 * The start page over a shell whose own folder was put to sleep (Swift: the
 * window shows `WelcomeView`). The shell stays mounted underneath, so open
 * terminals, unsaved files and composer drafts are still there once a pick
 * brings a folder or another tab forward.
 */

import { useCallback, useEffect, useRef, useState, type ComponentProps, type JSX } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { deliverLaunchIntent } from "../application/launch-intent.js";
import { StandaloneWindowChrome } from "../features/shell/StandaloneWindowChrome.js";
import { welcomeLaunchOf } from "../features/welcome/welcome-recents.js";
import { WelcomeView } from "../features/welcome/WelcomeView.js";
import type { WorkspaceState } from "../application/workspace-store.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import { layers } from "../ui/theme/tokens.js";

/** The root's side: whether the window's folder sleeps, until a folder is adopted. */
export function useSleptFolder(
  adoptWorkspace: (next: WorkspaceState) => void,
  refreshRecents: () => Promise<unknown>
): { slept: boolean; onFrontSlept: () => void; adopt: (next: WorkspaceState) => void } {
  const [slept, setSlept] = useState(false);
  const adopt = useCallback(
    (next: WorkspaceState): void => {
      setSlept(false);
      adoptWorkspace(next);
    },
    [adoptWorkspace]
  );
  const onFrontSlept = useCallback((): void => {
    setSlept(true);
    void refreshRecents().catch(() => {});
  }, [refreshRecents]);
  return { slept, onFrontSlept, adopt };
}

/**
 * The shell's side: tells the root its runtime was put to sleep, and wakes it when the start
 * page leaves without a new folder having connected (the pick was the folder that slept).
 */
export function useStartPageWhileAsleep(input: {
  chatStore: ChatStore;
  asleep: boolean;
  shown: boolean;
  onAsleep: (() => void) | undefined;
  wake: () => void;
}): void {
  const { chatStore, asleep, shown, onAsleep, wake } = input;
  useEffect(() => {
    if (asleep) onAsleep?.();
  }, [asleep, onAsleep]);
  const wasShown = useRef(shown);
  useEffect(() => {
    const left = wasShown.current && !shown;
    wasShown.current = shown;
    // Read from the store: a connect started in this same commit has already woken it.
    if (left && chatStore.getSnapshot().asleep) wake();
  }, [chatStore, shown, wake]);
}

/** Its recents are folders only: a mounted shell takes a tab from here, not one chat project. */
export function SleptStartPage(
  props: ComponentProps<typeof WelcomeView> & { platform: DesktopPlatform }
): JSX.Element {
  const { platform, ...welcome } = props;
  // A mounted shell does not re-read the stored launch: a tab picked here is handed over.
  return (
    <div
      // An opaque page like `CodeStartScreen`, not a dialog: there is nothing to dim behind it.
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: layers.overlay,
        overflow: "auto"
      }}
    >
      <StandaloneWindowChrome mode={welcome.mode} platform={platform} />
      <WelcomeView
        {...welcome}
        onOpenChat={() => {
          deliverLaunchIntent({ surface: "chat" });
          welcome.onOpenChat();
        }}
        onOpenDesign={() => {
          deliverLaunchIntent({ surface: "design" });
          welcome.onOpenDesign();
        }}
        onOpenRecent={(space) => {
          const launch = welcomeLaunchOf(space);
          if (launch) deliverLaunchIntent({ surface: launch.surface });
          welcome.onOpenRecent(space);
        }}
      />
    </div>
  );
}
