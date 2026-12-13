/**
 * The newest dry run of the agent being edited: loaded when the editor opens
 * and, after "Dry run" starts one, polled until it settles (a dry run is a
 * watched run — it can wait for an approval in its chat).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentsResult } from "../../application/agents-api.js";
import { dryRunOf, dryRunPending } from "../../domain/agent-dry-run-view.js";
import type { AgentRunView } from "../../domain/agents.js";

/**
 * Pause between looks at a dry run that has not settled.
 * @provenance design A watched run changes state in seconds; slower feels stuck, faster is noise.
 */
export const DRY_RUN_POLL_MS = 1500;

export interface DryRunState {
  run: AgentRunView | undefined;
  /** Started and not settled yet. */
  pending: boolean;
  /** The session of the dry run being followed. */
  target: string | null;
  /** The session of a dry run that was just started. */
  watch: (sessionId: string) => void;
}

export function useDryRun(
  load: () => Promise<AgentsResult<AgentRunView[]>>,
  enabled: boolean,
  initialTarget: string | null = null
): DryRunState {
  const [target, setTarget] = useState<string | null>(initialTarget);
  const [run, setRun] = useState<AgentRunView | undefined>(undefined);
  const loader = useRef(load);
  loader.current = load;
  const wanted = useRef<string | null>(null);
  wanted.current = target;

  const refresh = useCallback(async (): Promise<void> => {
    const result = await loader.current();
    if (result.ok) setRun(dryRunOf(result.value, wanted.current));
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const settled = target !== null && run?.sessionId === target && !dryRunPending(run);
  useEffect(() => {
    if (target === null || settled) return undefined;
    void refresh();
    const timer = setInterval(() => void refresh(), DRY_RUN_POLL_MS);
    return () => clearInterval(timer);
  }, [target, settled, refresh]);

  return {
    run: target !== null && run?.sessionId !== target ? undefined : run,
    pending: target !== null && !settled,
    target,
    watch: setTarget
  };
}
