/** The git strip of a chat in its own worktree: the bar, with the merge into the project folder and its dialog. */

import { useEffect, useRef, useState, type JSX } from "react";
import type { WorktreeSummary } from "../../domain/session-worktree.js";
import { MergeWorktreeDialog } from "../sessions/MergeWorktreeDialog.js";
import { useWorktreeMerge, type WorktreeMergePort } from "../sessions/use-worktree-merge.js";
import { GitStripBar, type GitStripBarProps } from "./GitStrip.js";

export interface StripWorktree {
  running: boolean;
  merge: WorktreeMergePort;
}

/** What a merge would bring; read again when the strip changes or the run ends. */
function useWorktreeSummary(
  sessionId: string,
  { running, merge }: StripWorktree,
  strip: GitStripBarProps["strip"]
): WorktreeSummary | null {
  const [summary, setSummary] = useState<WorktreeSummary | null>(null);
  const load = useRef(merge.load);
  load.current = merge.load;
  // A run changes the folder with every step, and a merge waits for its end anyway.
  const state = running ? "running" : JSON.stringify(strip);
  useEffect(() => {
    let current = true;
    void load.current(sessionId).then((answer) => {
      if (current) setSummary(answer.ok ? answer.summary : null);
    });
    return () => {
      current = false;
    };
  }, [sessionId, state]);
  return summary;
}

export function WorktreeStripBar({
  sessionId,
  worktree,
  ...bar
}: Omit<GitStripBarProps, "merge" | "onMerge"> & {
  sessionId: string;
  worktree: StripWorktree;
}): JSX.Element {
  const summary = useWorktreeSummary(sessionId, worktree, bar.strip);
  const flow = useWorktreeMerge(sessionId, worktree.merge);
  return (
    <>
      <GitStripBar
        {...bar}
        merge={summary && { summary, running: worktree.running }}
        onMerge={() => {
          if (summary) flow.open(summary);
        }}
      />
      <MergeWorktreeDialog mode={bar.mode} flow={flow} />
    </>
  );
}
