/**
 * State of the ChatGPT-plan sign-in for one provider card: the initial status
 * read, the commands, and a one-second status poll while the browser
 * round-trip is open. The poll ends on any other state and on unmount. The
 * sign-in link only goes to the clipboard; it is never stored or logged.
 */

import { useCallback, useEffect, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ChatgptPlanActions, ChatgptPlanStatus } from "./chatgpt-plan.js";

/**
 * Status poll while the browser round-trip is open.
 * @provenance design
 */
const STATUS_POLL_MS = 1000;

export interface ChatgptPlanControls {
  /** First status read still in flight. */
  loading: boolean;
  status: ChatgptPlanStatus | null;
  /** A command is in flight. */
  busy: boolean;
  error: string | null;
  /** The sign-in link was copied and no command has run since. */
  copied: boolean;
  signIn: () => void;
  /** Copies the open sign-in link, starting a browserless sign-in first when none is open. */
  copyLink: () => void;
  cancel: () => void;
  signOut: () => void;
}

function usePolledStatus(
  actions: ChatgptPlanActions | undefined,
  polling: boolean,
  onStatus: (status: ChatgptPlanStatus) => void,
  onError: (message: string | null) => void
): void {
  useEffect(() => {
    if (!actions || !polling) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (): void => {
      timer = setTimeout(() => {
        void actions
          .status()
          .then((next) => {
            if (cancelled) return;
            onStatus(next);
            onError(null);
          })
          .catch((err) => {
            if (!cancelled) onError(unknownErrorMessage(err));
          })
          .finally(() => {
            if (!cancelled) schedule();
          });
      }, STATUS_POLL_MS);
    };
    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [actions, polling, onStatus, onError]);
}

async function copyToClipboard(text: string): Promise<void> {
  if (!navigator.clipboard) throw new Error(uiText("providers.chatgpt.copyFailed"));
  await navigator.clipboard.writeText(text).catch(() => {
    throw new Error(uiText("providers.chatgpt.copyFailed"));
  });
}

export function useChatgptPlan(actions: ChatgptPlanActions | undefined): ChatgptPlanControls {
  const [status, setStatus] = useState<ChatgptPlanStatus | null>(null);
  const [loading, setLoading] = useState(actions !== undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!actions) return;
    let cancelled = false;
    void actions
      .status()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((err) => {
        if (!cancelled) setError(unknownErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [actions]);

  usePolledStatus(actions, status?.state === "signing_in", setStatus, setError);

  const command = useCallback((run: (() => Promise<ChatgptPlanStatus>) | undefined): void => {
    if (!run) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    void run()
      .then(setStatus)
      .catch((err) => setError(unknownErrorMessage(err)))
      .finally(() => setBusy(false));
  }, []);

  const copyLink = (): void => {
    if (!actions) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    const open = status?.state === "signing_in" && status.signInUrl ? status : null;
    void (open ? Promise.resolve(open) : actions.signIn({ openBrowser: false }))
      .then(async (next) => {
        setStatus(next);
        if (!next.signInUrl) throw new Error(uiText("providers.chatgpt.copyFailed"));
        await copyToClipboard(next.signInUrl);
        setCopied(true);
      })
      .catch((err) => setError(unknownErrorMessage(err)))
      .finally(() => setBusy(false));
  };

  return {
    loading,
    status,
    busy,
    error,
    copied,
    signIn: () => command(actions?.signIn),
    copyLink,
    cancel: () => command(actions?.cancel),
    signOut: () => command(actions?.signOut)
  };
}
