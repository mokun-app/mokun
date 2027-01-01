/**
 * One sub-agent run, start to settle: the session loop, the inbox drain (a
 * message acknowledged as "read at its next turn" is never dropped), the
 * user's `SubagentStop` hooks, and — for a writing agent — its own git
 * worktree with the merge back into the parent.
 */

import { agentTypeNames, requestedAgentType } from "./sub-agent-run-report.js";
import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { formatHooksNotRun, type ProjectHookRunner } from "../hooks/project-hooks.js";
import { runAsSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { runWithToolWorkspace } from "../../tools/tool-workspace-scope.js";
import {
  createSubAgentWorktree,
  keepSubAgentWorktree,
  removeSubAgentWorktree,
  type SubAgentWorktree
} from "../sub-agent/sub-agent-worktree.js";
import {
  formatSubAgentMerge,
  mergeSubAgentWorktree,
  type SubAgentMergeResult,
  type SubAgentMergeTarget
} from "../sub-agent/sub-agent-worktree-merge.js";
import { appendParentMessage, type SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import type {
  SubAgentEventHandler,
  SubAgentRunResult,
  SubAgentStop,
  SubAgentStoppedPass
} from "../sub-agent/types.js";
import { trackStopHook } from "./phases/finalize-turn-stop-hook.js";
import { RunRecovery, spendRecovery } from "../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";
import { settleUnlessAborted } from "../turn/tool-call/tool-executor.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export interface SubAgentRunDrive {
  session: SubAgentSession;
  run: () => Promise<SubAgentRunResult>;
  onProgress?: SubAgentEventHandler;
  worker: { id: string; name: string };
  abortSignal: AbortSignal;
  /** The parent run's abort signal: the owner of the hooks this run starts. */
  runSignal?: AbortSignal | undefined;
  workspaceRoot: string;
  sessionKey: string;
  hookRunner: Pick<ProjectHookRunner, "run"> | undefined;
  /** Set for a writing agent: run it in a worktree and merge through these checkpoint hooks. */
  worktreeMerge: SubAgentMergeTarget | undefined;
}

/** A run that threw after its worktree merged: the files already in the parent, and the merge report. */
export class SubAgentRunFailure extends Error {
  constructor(
    cause: unknown,
    readonly applied: string[],
    readonly mergeNote: string
  ) {
    super(unknownErrorMessage(cause), { cause });
  }
}

export interface SubAgentRunOutcome {
  result: SubAgentRunResult;
  /** Paths written in the PARENT workspace (worktree runs: what the merge applied). */
  written: Set<string>;
}

/** `run`, whose every result also states the earlier passes that stopped short. */
function carryStoppedPasses(
  run: () => Promise<SubAgentRunResult>
): () => Promise<SubAgentRunResult> {
  const stoppedPasses: SubAgentStoppedPass[] = [];
  let previous: SubAgentRunResult | undefined;
  let stoppedBy: SubAgentStop | undefined;
  return async () => {
    if (previous?.stoppedBy) {
      const { output, stopMarker } = previous;
      stoppedPasses.push({ output, ...(stopMarker ? { marker: stopMarker } : {}) });
    }
    const pass = await run();
    previous = pass;
    stoppedBy = pass.stoppedBy ?? stoppedBy;
    if (!stoppedBy) return pass;
    return { ...pass, stoppedBy, ...(stoppedPasses.length > 0 ? { stoppedPasses } : {}) };
  };
}

async function driveInPlace(drive: SubAgentRunDrive): Promise<SubAgentRunOutcome> {
  const { session, abortSignal, hookRunner } = drive;
  const written = new Set<string>();
  // A later pass answers a queued message or a hook's reason, not the whole
  // task: one that finishes does not undo that an earlier pass stopped short.
  const again = carryStoppedPasses(() => runAsSubAgentWorker(drive.worker, drive.run));
  let result = await again();
  const answerInbox = async (): Promise<void> => {
    while (session.inbox.length > 0 && !abortSignal.aborted) {
      for (const path of result.filesWritten) written.add(path);
      for (const message of session.inbox.splice(0)) {
        appendParentMessage(session, message);
        drive.onProgress?.({ kind: "parent_message", text: message });
      }
      result = await again();
    }
  };
  await answerInbox();
  // SubagentStop (Claude semantics): a blocking hook hands its reason back to
  // the sub-agent, which keeps working — bounded per run.
  const hookRounds = new RunRecovery();
  for (let hookRan = false; hookRunner && !abortSignal.aborted; hookRan = true) {
    const stop = await settleUnlessAborted(
      abortSignal,
      () =>
        trackStopHook(
          drive.runSignal ?? abortSignal,
          hookRunner.run("SubagentStop", {
            cwd: drive.workspaceRoot,
            session_id: drive.sessionKey,
            agent_id: session.state.id,
            agent_type: requestedAgentType(session),
            matcher: agentTypeNames(session),
            stop_hook_active: hookRan,
            last_assistant_message: result.finalMessage.slice(
              0,
              latinEquivalentCutIndex(result.finalMessage, 8_000)
            )
          })
        ),
      () => undefined
    );
    if (!stop) break;
    const sendBack = spendRecovery(hookRounds, RECOVERY_BUDGETS.subAgentStopHook, {
      kind: "verify_nudge",
      subject: session.state.id,
      causeCode: "subagent_stop_hook",
      cause: stop.reason ?? "a SubagentStop hook ran",
      remedy: "hand the hook's reason back to the sub-agent"
    });
    const notRun = formatHooksNotRun(stop.notRun);
    const hookNotes = [
      notRun,
      stop.additionalContext && `[SubagentStop hook]\n${stop.additionalContext}`
    ]
      .filter(Boolean)
      .join("\n\n");
    if (hookNotes) result = { ...result, finalMessage: `${result.finalMessage}\n\n${hookNotes}` };
    if (!stop.blocked || !sendBack.allowed) {
      // A message may have arrived while the hook ran.
      if (session.inbox.length === 0) break;
      await answerInbox();
      continue;
    }
    for (const path of result.filesWritten) written.add(path);
    appendParentMessage(
      session,
      `[SubagentStop hook] ${stop.reason ?? "A stop hook asked you to continue."}`
    );
    result = await again();
  }
  for (const path of result.filesWritten) written.add(path);
  return { result, written };
}

function setSessionCwd(session: SubAgentSession, cwd: string): void {
  (session.config as { cwd?: string }).cwd = cwd;
}

async function settleWorktree(
  worktree: SubAgentWorktree,
  target: SubAgentMergeTarget
): Promise<SubAgentMergeResult> {
  const merge = await mergeSubAgentWorktree(worktree, target);
  // Conflicting versions stay readable in the worktree until the parent merged them.
  if (merge.conflicts.length > 0) {
    try {
      keepSubAgentWorktree(
        worktree,
        merge.conflicts.map((conflict) => conflict.path)
      );
    } catch (error) {
      noteSuppressedError("sub-agent-run-drive.keep-worktree", error, "best-effort");
    }
  } else {
    // The files are in the parent already: a cleanup failure must not lose that booking.
    await removeSubAgentWorktree(worktree).catch((error: unknown) =>
      noteSuppressedError("sub-agent-run-drive.remove-worktree", error, "best-effort")
    );
  }
  return merge;
}

export async function driveSubAgentRun(drive: SubAgentRunDrive): Promise<SubAgentRunOutcome> {
  if (!drive.worktreeMerge) return driveInPlace(drive);
  let worktree: Awaited<ReturnType<typeof createSubAgentWorktree>>;
  try {
    worktree = await createSubAgentWorktree(drive.workspaceRoot, drive.session.state.id);
  } catch (error) {
    worktree = { skipped: unknownErrorMessage(error) };
  }
  if ("skipped" in worktree) {
    console.info(
      `[sub-agent] shared workspace for ${drive.session.state.name}: ${worktree.skipped}`
    );
    return driveInPlace(drive);
  }
  const parentCwd = drive.session.config.cwd ?? drive.workspaceRoot;
  setSessionCwd(drive.session, worktree.root);
  let outcome: SubAgentRunOutcome;
  try {
    outcome = await runWithToolWorkspace({ root: worktree.root }, () => driveInPlace(drive));
  } catch (error) {
    // A run that fails after writing (a throwing stop hook) still lands its
    // files and releases the worktree; the failure carries what landed.
    const merge = await settleWorktree(worktree, drive.worktreeMerge);
    throw new SubAgentRunFailure(error, merge.applied, formatSubAgentMerge(merge));
  } finally {
    setSessionCwd(drive.session, parentCwd);
  }
  const merge = await settleWorktree(worktree, drive.worktreeMerge);
  // The merge takes a while too, and a finished run cannot go back into its worktree.
  const unread =
    drive.session.inbox.length > 0 && !drive.abortSignal.aborted
      ? "A message sent while this run was merging is not answered in this report; it is delivered when the agent is resumed."
      : "";
  const note = [formatSubAgentMerge(merge), unread].filter(Boolean).join("\n\n");
  return {
    result: {
      ...outcome.result,
      filesWritten: merge.applied,
      ...(note
        ? {
            finalMessage: `${outcome.result.finalMessage}\n\n${note}`,
            output: `${outcome.result.output}\n\n${note}`
          }
        : {})
    },
    written: new Set(merge.applied)
  };
}
