/**
 * Restarting the task behind a failed dev address: the runtime stops and
 * starts it again, then the page is reloaded with a growing pause until the
 * error is gone (the schedule of the launchpad's script start), and given up
 * quietly after the last one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { START_RECHECK_DELAYS_MS } from "./use-browser-launchpad.js";

export interface BrowserTaskRestart {
  restarting: boolean;
  error: string | null;
  restart: (taskId: string) => void;
}

export function useBrowserTaskRestart(
  port: Pick<BrowserPanePort, "restartTask">,
  /** The page still shows its load error. */
  failed: boolean,
  reload: () => void
): BrowserTaskRestart {
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);
  const failedRef = useRef(failed);
  failedRef.current = failed;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(
    () => () => {
      epoch.current += 1;
    },
    []
  );

  const restart = useCallback(
    (taskId: string): void => {
      const mine = (epoch.current += 1);
      setError(null);
      setRestarting(true);
      void (async () => {
        const answer = await port.restartTask(taskId);
        if (mine !== epoch.current) return;
        if (!answer.ok) {
          setError(answer.reason);
          setRestarting(false);
          return;
        }
        for (const delay of START_RECHECK_DELAYS_MS) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          if (mine !== epoch.current || !failedRef.current) break;
          reloadRef.current();
        }
        if (mine === epoch.current) setRestarting(false);
      })();
    },
    [port]
  );

  return { restarting, error, restart };
}
