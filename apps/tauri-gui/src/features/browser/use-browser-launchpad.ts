/**
 * The launchpad's data: the runtime's start page, asked when the pane opens and
 * when the window regains focus (the call probes the OS for listening ports,
 * never per state push). Starting a script asks again with a growing pause
 * until its port listens, then gives up quietly.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  scriptIsServing,
  type BrowserLaunchpadView,
  type LaunchpadScriptView
} from "../../domain/browser-launchpad.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

/**
 * Pauses before each re-ask after a start; the last one ends the wait.
 * @provenance design
 */
export const START_RECHECK_DELAYS_MS: readonly number[] = [700, 1200, 2000, 3000, 4500, 6000];

export interface BrowserLaunchpadState {
  /** The last answer; null before the first one or when the runtime refused. */
  launchpad: BrowserLaunchpadView | null;
  /** Script names that were started and whose server is not up yet. */
  starting: ReadonlySet<string>;
  error: string | null;
  start: (script: LaunchpadScriptView) => void;
}

export function useBrowserLaunchpad(
  port: Pick<BrowserPanePort, "launchpad" | "startScript">,
  active: boolean,
  /** No page is open: the launchpad is on screen and asks again when it comes back. */
  idle: boolean,
  sessionId: string | null
): BrowserLaunchpadState {
  const [launchpad, setLaunchpad] = useState<BrowserLaunchpadView | null>(null);
  const [starting, setStarting] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // A newer chat or a closed pane invalidates every answer still on its way.
  const epoch = useRef(0);
  // The epoch of the question on its way; the same epoch never asks twice at once.
  const inFlight = useRef(-1);
  const askedFor = useRef<string | null>(null);

  const refresh = useCallback(async (): Promise<BrowserLaunchpadView | null> => {
    const mine = epoch.current;
    const answer = await port.launchpad();
    if (mine !== epoch.current) return null;
    setLaunchpad(answer);
    return answer;
  }, [port]);

  useEffect(() => {
    epoch.current += 1;
    setStarting(new Set());
    setError(null);
    if (!active || !sessionId) {
      askedFor.current = null;
      setLaunchpad(null);
      return;
    }
    const ask = (): void => {
      if (inFlight.current === epoch.current) return;
      inFlight.current = epoch.current;
      void refresh();
    };
    // A page in the way keeps the servers for the address badge without asking again.
    if (idle || askedFor.current !== sessionId) {
      askedFor.current = sessionId;
      ask();
    }
    window.addEventListener("focus", ask);
    return () => {
      window.removeEventListener("focus", ask);
      epoch.current += 1;
    };
  }, [active, idle, sessionId, refresh]);

  const settle = useCallback((name: string): void => {
    setStarting((current) => {
      const next = new Set(current);
      next.delete(name);
      return next;
    });
  }, []);

  const start = useCallback(
    (script: LaunchpadScriptView): void => {
      const mine = epoch.current;
      setError(null);
      setStarting((current) => new Set(current).add(script.name));
      void (async () => {
        const answer = await port.startScript(script.name);
        if (mine !== epoch.current) return;
        if (!answer.ok) {
          settle(script.name);
          setError(answer.reason);
          return;
        }
        for (const delay of START_RECHECK_DELAYS_MS) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          if (mine !== epoch.current) return;
          const fresh = await refresh();
          if (mine !== epoch.current) return;
          if (
            fresh &&
            scriptIsServing(
              { ...script, ...fresh.scripts.find((s) => s.name === script.name) },
              fresh.servers
            )
          ) {
            break;
          }
        }
        if (mine === epoch.current) settle(script.name);
      })();
    },
    [port, refresh, settle]
  );

  return { launchpad, starting, error, start };
}
