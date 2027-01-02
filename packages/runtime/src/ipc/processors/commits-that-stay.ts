/**
 * A restore or an edit cuts the conversation; commits made in the cut part stay in the repository.
 * The user reads which, and the model reads that they exist: it no longer knows that it made them.
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import { commitsSince, type LocalCommit } from "../workspace-git-committed.js";

/** The commits made since the run `runId` began; none when that is not known. */
export async function commitsSinceRun(
  manager: IpcServerDeps["checkpointManager"],
  runId: string | undefined
): Promise<LocalCommit[]> {
  const since = manager?.listRuns().find((run) => run.runId === runId)?.startedAt;
  return manager && since !== undefined ? commitsSince(manager.workspaceRoot, since) : [];
}

/** The model gets the hashes alone: a commit's subject may come from somebody else. */
export function noteCommitsThatStay(
  deps: Pick<IpcServerDeps, "agentController">,
  commits: readonly LocalCommit[]
): void {
  if (commits.length === 0) return;
  deps.agentController.noteHarnessNotice(
    {
      kind: "checkpoint_commits_stay",
      args: { commits: commits.map(({ hash, subject }) => `${hash} ${subject}`).join("; ") }
    },
    `[The user took this conversation back to this point. Commits made after it are still in the repository: ${commits.map(({ hash }) => hash).join(", ")}. You may have made them in the part that was removed.]`
  );
}
