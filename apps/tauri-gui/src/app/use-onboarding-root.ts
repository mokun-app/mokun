/**
 * The root's side of onboarding: whether it is open (due at launch, or asked
 * for again from the palette / app menu) and where each exit leads. Finishing
 * or skipping stores the completed version; a "Try one" prompt or the
 * Connectors pane rides into the shell as a one-shot launch intent
 * (`launch-intent.ts`).
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  deliverLaunchIntent,
  persistLaunchIntent,
  type LaunchIntent
} from "../application/launch-intent.js";
import {
  onboardingDue,
  onboardingRequestCount,
  persistOnboardingCompleted,
  setOnboardingOpen,
  subscribeOnboardingRequests,
  type OnboardingMode
} from "../application/onboarding-store.js";
import type { OnboardingExit } from "../features/onboarding/onboarding-steps.js";
import { enterOnboardingWindow } from "../infrastructure/tauri/onboarding-window.js";

export interface OnboardingLaunchers {
  /** Shows the Code start view with the prompt waiting in its field. */
  openCodeStart: (seed: string) => void;
  openChat: (launch: { surface: "chat" | "design" }) => Promise<void>;
  hasWorkspace: boolean;
  /** The open workspace can show the Code tab (a chat workspace cannot). */
  codeReady: boolean;
}

export function useOnboardingRoot(
  mode: OnboardingMode,
  launchers: OnboardingLaunchers
): { open: boolean; finish: (exit: OnboardingExit) => void } {
  const [open, setOpen] = useState(() => onboardingDue(mode));
  const requests = useSyncExternalStore(subscribeOnboardingRequests, onboardingRequestCount);
  // Only requests made while this root is mounted count; an earlier one was already answered.
  const answered = useRef(requests);
  useEffect(() => {
    if (requests > answered.current) {
      answered.current = requests;
      setOpen(true);
    }
  }, [requests]);

  useEffect(() => {
    setOnboardingOpen(open);
    return () => setOnboardingOpen(false);
  }, [open]);

  // The window is fixed while onboarding shows and goes back to how it was when it ends.
  useEffect(() => {
    if (!open) return;
    const entered = enterOnboardingWindow().catch(() => async () => undefined);
    return () => {
      void entered.then((restore) => restore());
    };
  }, [open]);

  const { openCodeStart, openChat, hasWorkspace, codeReady } = launchers;
  const finish = useCallback(
    (exit: OnboardingExit): void => {
      persistOnboardingCompleted();
      setOpen(false);
      if (exit.kind === "welcome") return;
      // A shell that is already mounted takes the intent live; a Code exit it cannot show
      // goes to the Code start view.
      if (hasWorkspace && (exit.surface !== "code" || codeReady)) {
        const intent: LaunchIntent = { composerSeed: exit.prompt, surface: exit.surface };
        if (!deliverLaunchIntent(intent)) persistLaunchIntent(intent);
        return;
      }
      if (exit.surface === "code") {
        openCodeStart(exit.prompt);
        return;
      }
      persistLaunchIntent({ composerSeed: exit.prompt });
      void openChat({ surface: exit.surface });
    },
    [openCodeStart, openChat, hasWorkspace, codeReady]
  );
  return { open, finish };
}
