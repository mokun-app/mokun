/**
 * The user's "Restore checkpoint" and the per-file Undo and Redo. All overwrite
 * project files, so all first name what something other than this chat wrote since and
 * wait for the user's answer (`onChanged`).
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcGenerationMethods } from "../protocol/generation.js";
import { changedRefusal } from "./checkpoint-changed-refusal.js";
import { filesCommittedSince, type LocalCommit } from "../workspace-git-committed.js";
import { answerChangeNotice } from "../user-undo-notices.js";
import { noteCommitsThatStay } from "./commits-that-stay.js";
import { filesStashedSince } from "../workspace-git-stashed.js";
import { cutConversation } from "../../agent/user-message-resubmit.js";
import { messageDraft } from "../../sessions/session-fork.js";
import { backgroundCommandsSince } from "../../tools/shell/shell-task-registry.js";
import { offerRewindUndo } from "./checkpoint-rewind-undo.js";

export type RewindParams = IpcGenerationMethods["rewindTo"]["params"];
export type RevertFileParams = IpcGenerationMethods["revertCheckpointFile"]["params"];

export function revertCheckpointFile(
  deps: Pick<IpcServerDeps, "agentController" | "checkpointManager" | "store">,
  params: RevertFileParams
): IpcGenerationMethods["revertCheckpointFile"]["result"] {
  const runId = params.runId?.trim();
  const relPath = params.path?.trim();
  if (!runId || !relPath) {
    return { success: false, reason: "revertCheckpointFile requires runId and path" };
  }
  const manager = deps.checkpointManager;
  if (!manager) return { success: false, reason: "checkpoints unavailable" };
  if (deps.store.getState().generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }

  if (params.onChanged !== "overwrite") {
    const changed = params.redo
      ? manager.changedSinceUndo(runId, relPath)
      : manager.changedSince(runId, relPath);
    if (changed.length > 0) return changedRefusal(changed);
  }

  const result = params.redo
    ? manager.redoFile(runId, relPath)
    : manager.revertFile(runId, relPath);
  if ("error" in result) return { success: false, reason: result.error };
  // To the model the edit would just be gone, and it would restore it.
  deps.agentController
    .warmSideCallLane()
    .noteHistoryFact(
      answerChangeNotice(result.paths ?? [result.relPath], params.redo ? "redo" : "undo")
    );
  return {
    success: true,
    outcome: result.outcome,
    path: result.relPath,
    ...(result.paths ? { paths: result.paths } : {}),
    remainingFiles: result.remainingFiles,
    redoable: result.redoable
  };
}

export async function undoneCheckpointFiles(
  deps: Pick<IpcServerDeps, "checkpointManager">,
  params: { runId: string }
): Promise<IpcGenerationMethods["undoneCheckpointFiles"]["result"]> {
  const manager = deps.checkpointManager;
  if (!manager) return { paths: [], discarded: [], stashed: [] };
  const files = manager.undoneFiles(params.runId);
  const since = manager.listRuns().find(({ runId }) => runId === params.runId)?.startedAt;
  const stashed =
    since === undefined
      ? []
      : await filesStashedSince(manager.workspaceRoot, files.discarded, since);
  return { ...files, stashed };
}

type CheckpointManagerPort = NonNullable<IpcServerDeps["checkpointManager"]>;

export interface RestoredFiles {
  success: true;
  filesChanged: number;
  runsUndone: number;
  shellRan: boolean;
  errors: string[];
  kept: string[];
  /** Everything the restore replaced is stored (`undoRewind`). */
  undoable: boolean;
  /**
   * Commands the undone part of the chat left running: a server started for the undone files goes
   * on with files that are not there any more.
   */
  stillRunning: string[];
}

/**
 * Puts the files of the chat `sessionId` back to before `runId`, or refuses while `onChanged`
 * still has to be answered.
 */
export function restoreCheckpointFiles(
  manager: CheckpointManagerPort,
  sessionId: string,
  runId: string,
  onChanged: RewindParams["onChanged"]
): RestoredFiles | ReturnType<typeof changedRefusal> {
  const changed = onChanged === "overwrite" ? [] : manager.changedSince(runId);
  if (changed.length > 0 && onChanged !== "keep") return changedRefusal(changed);

  // The files the question named, so the notice counts the same ones.
  const named = new Set(manager.previewRewind(runId).files);
  // Read before the restore, which drops the run.
  const since = manager.listRuns().find((run) => run.runId === runId)?.startedAt;
  const results = manager.rewindTo(runId, changed);
  const written = results.flatMap((run) => [...run.restored, ...run.deleted]);
  return {
    success: true,
    filesChanged: new Set(written.filter((file) => named.has(file))).size,
    runsUndone: results.length,
    shellRan: results.some((run) => run.shellRan),
    errors: results.flatMap((run) => run.errors),
    kept: results.flatMap((run) => run.kept),
    undoable: results.every((run) => run.undoable),
    stillRunning: since === undefined ? [] : backgroundCommandsSince(sessionId, since)
  };
}

/** Tells the chat what a restore did and what it left alone. */
export function noticeRestoredFiles(
  store: IpcServerDeps["store"],
  restored: RestoredFiles,
  conversationRewound: boolean
): void {
  const { errors, kept, stillRunning } = restored;
  store.applyNotice("checkpoint_restored", {
    filesChanged: restored.filesChanged,
    runs: restored.runsUndone,
    conversationRewound,
    notRestored: errors.length,
    ...(errors.length > 0 ? { notRestoredFiles: errors.join("; ") } : {}),
    shellRan: restored.shellRan
  });
  if (kept.length > 0) store.applyNotice("checkpoint_kept", { keptFiles: kept.join("; ") });
  if (restored.filesChanged > 0 && stillRunning.length > 0) {
    store.applyNotice("checkpoint_still_running", { commands: stillRunning.join("; ") });
  }
}

/** What a restore would put back, for the question the client asks first. */
export async function previewRewind(
  deps: Pick<IpcServerDeps, "checkpointManager">,
  params: { runId: string }
): Promise<IpcGenerationMethods["previewRewind"]["result"]> {
  const manager = deps.checkpointManager;
  if (!manager) return { files: [], committed: [], undoable: false };
  const preview = manager.previewRewind(params.runId);
  const since = manager.listRuns().find((run) => run.runId === params.runId)?.startedAt;
  const committed =
    since === undefined
      ? []
      : await filesCommittedSince(manager.workspaceRoot, preview.files, since);
  return { ...preview, committed };
}

export function rewindTo(
  deps: Pick<IpcServerDeps, "agentController" | "checkpointManager" | "persistSession" | "store">,
  params: RewindParams,
  commits: readonly LocalCommit[] = []
): unknown {
  const { runId, onChanged } = params;
  if (!runId || typeof runId !== "string") {
    throw new Error("rewindTo requires runId");
  }
  const manager = deps.checkpointManager;
  if (!manager) {
    return { success: false, reason: "checkpoints unavailable" };
  }
  const state = deps.store.getState();
  if (state.generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }

  const restored = restoreCheckpointFiles(manager, state.sessionId, runId, onChanged);
  if (!restored.success) return restored;

  const messageIndex = state.messages.findIndex(
    (message) => message.role === "user" && message.checkpointRunId === runId
  );
  let restoreHistory: (() => void) | undefined;
  if (messageIndex >= 0) {
    const retainedMessages = cutConversation(deps.store, messageIndex);
    restoreHistory = deps.agentController.truncateConversationHistory(
      retainedMessages,
      state.messages
    );
  }
  const conversationRewound = messageIndex >= 0;

  const rewoundTo = state.messages[messageIndex];
  const draft = rewoundTo ? messageDraft(rewoundTo) : {};
  noticeRestoredFiles(deps.store, restored, conversationRewound);
  if (conversationRewound) noteCommitsThatStay(deps, commits);
  if (restoreHistory && restored.undoable) {
    offerRewindUndo(deps.store, {
      messages: state.messages,
      todos: state.todos,
      restoreHistory,
      filesRestored: restored.runsUndone > 0,
      ...draft
    });
  }
  // The files are restored already; a chat that came back whole would describe changes long undone.
  if (conversationRewound) deps.persistSession?.();

  return {
    ...restored,
    conversationRewound,
    ...draft
  };
}
