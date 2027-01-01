/** Whether quitting now would end a task, in the folder in front or in one whose runtime is parked. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anyChatWorking, type SessionActivityMap } from "../application/session-activity.js";
import { readWorkspaceRuntimes } from "../features/sessions/code-project-tree.js";
import { probeWorkspaceRuntimes } from "../infrastructure/tauri/workspace-runtimes-bridge.js";

export interface WorkUnderWay {
  /** What is known without asking: the chats in front, and the parked runtimes when last asked. */
  working: boolean;
  /** Asks the parked runtimes again: what ran there may be over. */
  recheck: () => Promise<boolean>;
}

/** A runtime is parked when the window moves to another folder, and takes no new task while it is. */
export function useWorkUnderWay(
  live: SessionActivityMap,
  workspaceRoot: string,
  probe: () => Promise<unknown> = probeWorkspaceRuntimes
): WorkUnderWay {
  const inFront = anyChatWorking(live);
  const latest = useRef(inFront);
  latest.current = inFront;
  const [parked, setParked] = useState(false);
  const recheck = useCallback(async () => {
    const busy = await probe().then(
      (raw) => readWorkspaceRuntimes(raw).busy.size > 0,
      () => false
    );
    setParked(busy);
    return busy || latest.current;
  }, [probe]);
  useEffect(() => void recheck(), [recheck, workspaceRoot]);
  return useMemo(() => ({ working: inFront || parked, recheck }), [inFront, parked, recheck]);
}
