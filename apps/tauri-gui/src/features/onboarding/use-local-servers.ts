/**
 * The local-server list while step 2 is on screen: one `discoverLocalServers`
 * call on mount, then again 4 s after each answer (the Mac onboarding's
 * cadence), and at once on `recheck`. Mounting is the only switch — leaving
 * the step stops the loop, and a late answer after that is dropped.
 */

import { useCallback, useEffect, useState } from "react";
import type { LocalServer } from "../providers/local-servers.js";

/**
 * Gap between two discovery calls: the Mac onboarding's cadence, slow enough
 * for a loopback probe to finish and quick enough to notice a server starting.
 * @provenance design
 */
export const LOCAL_SERVER_POLL_MS = 4_000;

export interface LocalServers {
  /** Null until the first answer; empty when discovery failed. */
  servers: LocalServer[] | null;
  /** A `recheck` is in flight. */
  rechecking: boolean;
  recheck: () => void;
}

export function useLocalServers(
  discover: () => Promise<LocalServer[]>,
  intervalMs: number = LOCAL_SERVER_POLL_MS
): LocalServers {
  const [servers, setServers] = useState<LocalServer[] | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = (): void => {
      void discover()
        .then((next) => {
          if (!cancelled) setServers(next);
        })
        // A failed poll keeps the last list; before the first answer it settles on "none found".
        .catch(() => {
          if (!cancelled) setServers((current) => current ?? []);
        })
        .finally(() => {
          if (cancelled) return;
          setRechecking(false);
          timer = setTimeout(poll, intervalMs);
        });
    };
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [discover, intervalMs, round]);

  const recheck = useCallback(() => {
    setRechecking(true);
    setRound((value) => value + 1);
  }, []);

  return { servers, rechecking, recheck };
}
