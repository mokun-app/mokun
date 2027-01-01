/**
 * The user's "Restore checkpoint" and the per-file Undo and Redo. All overwrite
 * project files, so all first name what something other than this chat wrote since and
 * wait for the user's answer (`onChanged`).
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcGenerationMethods } from "../protocol/generation.js";
import { changedRefusal } from "./checkpoint-changed-refusal.js";
import { filesCommittedSince } from "../workspace-git-committed.js";
import { messageDraft } from "../../sessions/session-fork.js";
import { backgroundCommandsSince } from "../../tools/shell/shell-task-registry.js";
import { offerRewindUndo } from "./checkpoint-rewind-undo.js";

export type RewindParams = IpcGenerationMethods["rewindTo"]["params"];
export type RevertFileParams = IpcGenerationMethods["revertCheckpointFile"]["params"];

export function revertCheckpointFile(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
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
  return {
    success: true,
    outcome: result.outcome,
    path: result.relPath,
    ...(result.paths ? { paths: result.paths } : {}),
    remainingFiles: result.remainingFiles,
    redoable: result.redoable
  };
}

export function undoneCheckpointFiles(
  deps: Pick<IpcServerDeps, "checkpointManager">,
  params: { runId: string }
): { paths: string[]; discarded: string[] } {
  return deps.checkpointManager?.undoneFiles(params.runId) ?? { paths: [], discarded: [] };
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
}

/** Puts the files back to before `runId`, or refuses while `onChanged` still has to be answered. */
export function restoreCheckpointFiles(
  manager: CheckpointManagerPort,
  runId: string,
  onChanged: RewindParams["onChanged"]
): RestoredFiles | ReturnType<typeof changedRefusal> {
  const changed = onChanged === "overwrite" ? [] : manager.changedSince(runId);
  if (changed.length > 0 && onChanged !== "keep") return changedRefusal(changed);

  // The files the question named, so the notice counts the same ones.
  const named = new Set(manager.previewRewind(runId).files);
  const results = manager.rewindTo(runId, changed);
  const written = results.flatMap((run) => [...run.restored, ...run.deleted]);
  return {
    success: true,
    filesChanged: new Set(written.filter((file) => named.has(file))).size,
    runsUndone: results.length,
    shellRan: results.some((run) => run.shellRan),
    errors: results.flatMap((run) => run.errors),
    kept: results.flatMap((run) => run.kept),
    undoable: results.every((run) => run.undoable)
  };
}

/**
 * Commands the part of the chat from `runId` on left running. Read before the restore, which drops
 * the run: a server started for the undone files goes on with files that are not there any more.
 */
export function commandsStartedSince(
  manager: CheckpointManagerPort,
  store: IpcServerDeps["store"],
  runId: string
): string[] {
  const since = manager.listRuns().find((run) => run.runId === runId)?.startedAt;
  return since === undefined ? [] : backgroundCommandsSince(store.getState().sessionId, since);
}

/** Tells the chat what a restore did and what it left alone. */
export function noticeRestoredFiles(
  store: IpcServerDeps["store"],
  restored: RestoredFiles,
  conversationRewound: boolean,
  stillRunning: readonly string[] = []
): void {
  const { errors, kept } = restored;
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
  params: RewindParams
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

  const stillRunning = commandsStartedSince(manager, deps.store, runId);
  const restored = restoreCheckpointFiles(manager, runId, onChanged);
  if (!restored.success) return restored;

  const messageIndex = state.messages.findIndex(
    (message) => message.role === "user" && message.checkpointRunId === runId
  );
  let restoreHistory: (() => void) | undefined;
  if (messageIndex >= 0) {
    const retainedMessages = state.messages.slice(0, messageIndex);
    deps.store.setState((prev) => ({
      ...prev,
      messages: retainedMessages,
      streamingText: null,
      streamingReasoning: null,
      activeTool: null,
      activeToolCallId: null,
      generating: false,
      isLoading: false,
      composerQueue: []
    }));
    restoreHistory = deps.agentController.truncateConversationHistory(
      retainedMessages,
      state.messages
    );
  }
  const conversationRewound = messageIndex >= 0;

  noticeRestoredFiles(deps.store, restored, conversationRewound, stillRunning);
  if (restoreHistory && restored.undoable) {
    offerRewindUndo(deps.store, {
      messages: state.messages,
      restoreHistory,
      filesRestored: restored.runsUndone > 0
    });
  }
  // The files are restored already; a chat that came back whole would describe changes long undone.
  if (conversationRewound) deps.persistSession?.();

  const rewoundTo = state.messages[messageIndex];
  return {
    ...restored,
    conversationRewound,
    ...(rewoundTo ? messageDraft(rewoundTo) : {})
  };
}
