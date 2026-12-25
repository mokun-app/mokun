/**
 * The user's "Restore checkpoint" and the per-file Undo. Both overwrite project
 * files, so both first name what something other than this chat wrote since and
 * wait for the user's answer (`onChanged`).
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcGenerationMethods } from "../protocol/generation.js";

export type RewindParams = IpcGenerationMethods["rewindTo"]["params"];
export type RevertFileParams = IpcGenerationMethods["revertCheckpointFile"]["params"];

/** The refusal of a client that has not asked the user yet; one that never will shows `reason`. */
function changedRefusal(changedFiles: string[]) {
  return {
    success: false,
    reason: `Changed since this chat last wrote them: ${changedFiles.join(", ")}. Restore in Mokun on your computer to overwrite or keep them.`,
    changedFiles
  };
}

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
    const changed = manager.changedSince(runId, relPath);
    if (changed.length > 0) return changedRefusal(changed);
  }

  const result = manager.revertFile(runId, relPath);
  if ("error" in result) return { success: false, reason: result.error };
  return {
    success: true,
    outcome: result.outcome,
    path: result.relPath,
    ...(result.paths ? { paths: result.paths } : {}),
    remainingFiles: result.remainingFiles
  };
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

  const changed = onChanged === "overwrite" ? [] : manager.changedSince(runId);
  if (changed.length > 0 && onChanged !== "keep") return changedRefusal(changed);

  const results = manager.rewindTo(runId, changed);
  const filesChanged = results.reduce(
    (sum, run) => sum + run.restored.length + run.deleted.length,
    0
  );
  const fileErrors = results.flatMap((run) => run.errors);
  const keptFiles = results.flatMap((run) => run.kept);
  const shellRan = results.some((run) => run.shellRan);

  const messageIndex = state.messages.findIndex(
    (message) => message.role === "user" && message.checkpointRunId === runId
  );
  let conversationRewound = false;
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
    deps.agentController.truncateConversationHistory(retainedMessages, state.messages);
    conversationRewound = true;
  }

  deps.store.applyNotice("checkpoint_restored", {
    filesChanged,
    runs: results.length,
    conversationRewound,
    notRestored: fileErrors.length,
    ...(fileErrors.length > 0 ? { notRestoredFiles: fileErrors.join("; ") } : {}),
    shellRan
  });
  if (keptFiles.length > 0) {
    deps.store.applyNotice("checkpoint_kept", { keptFiles: keptFiles.join("; ") });
  }
  // The files are restored already; a chat that came back whole would describe changes long undone.
  if (conversationRewound) deps.persistSession?.();

  return {
    success: true,
    filesChanged,
    runsUndone: results.length,
    conversationRewound,
    shellRan,
    errors: fileErrors,
    kept: keptFiles
  };
}
