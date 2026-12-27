/** What the other folders' runtimes say, and every row's status with it. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { withUnseenCompletions } from "../application/session-activity.js";
import {
  NO_WORKSPACE_RUNTIMES,
  codeChatActivity,
  readWorkspaceRuntimes,
  type WorkspaceRuntimes
} from "../features/sessions/code-project-tree.js";
import { onKeepAliveResync } from "../infrastructure/tauri/desktop-bridge.js";
import { probeWorkspaceRuntimes } from "../infrastructure/tauri/workspace-runtimes-bridge.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

/** The probe of the other folders' runtimes, re-asked on the triggers above. */
export function useWorkspaceRuntimes(
  enabled: boolean,
  ready: boolean,
  workspaceRoot: string,
  listRevision: number
): { runtimes: WorkspaceRuntimes; refresh: () => void } {
  const [runtimes, setRuntimes] = useState<WorkspaceRuntimes>(NO_WORKSPACE_RUNTIMES);
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) {
      setRuntimes(NO_WORKSPACE_RUNTIMES);
      return;
    }
    let current = true;
    void probeWorkspaceRuntimes().then(
      (raw) => {
        if (current) setRuntimes(readWorkspaceRuntimes(raw));
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [enabled, asked, ready, workspaceRoot, listRevision]);
  // The shell let a parked runtime go (the pool was full): the tree says Asleep again.
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let stop: (() => void) | null = null;
    void onKeepAliveResync(refresh).then(
      (unlisten) => {
        if (current) stop = unlisten;
        else unlisten();
      },
      () => undefined
    );
    return () => {
      current = false;
      stop?.();
    };
  }, [enabled, refresh]);
  return { runtimes, refresh };
}

/** Every row's status: the live one of the folder in front, else the probed one. */
export function useRowActivity(
  view: ShellNodesInput["view"],
  enabled: boolean,
  runtimes: WorkspaceRuntimes
) {
  const unseen = view.stream.scalars.unseenCompletions;
  const liveActivity = useMemo(
    () => withUnseenCompletions(view.sessionActivity, unseen),
    [view.sessionActivity, unseen]
  );
  const rowActivity = useMemo(
    () => (enabled ? codeChatActivity(liveActivity, runtimes) : liveActivity),
    [enabled, liveActivity, runtimes]
  );
  return { liveActivity, rowActivity };
}
