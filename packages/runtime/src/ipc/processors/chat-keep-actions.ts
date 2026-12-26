import fs from "node:fs";
import path from "node:path";

import { keepChatArtifact, moveTree, type KeepMover } from "../../chat/chat-keep.js";
import { findLibraryCopyPairs, mergeLibraryCopyPair } from "../../chat/chat-keep-reconcile.js";
import { resolveChatFileAcrossRoots, resolveChatFileRef } from "../../chat/chat-files.js";
import { deletedStoreRoot } from "../../chat/library-deleted.js";
import { removeChatLibraryEntry } from "../../chat/library-remove.js";
import { chatProjectLibraryRoot } from "../../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
/** An answered call (never `handled: false`). */
type Answered = { handled: true; result: unknown };

type Checkpoints = NonNullable<IpcServerDeps["checkpointManager"]>;
type UserChange = ReturnType<Checkpoints["userChange"]> | undefined;

/** The chat's own deps: the focused chat's, or a live background one's; none for a chat that is not live. */
function chatScope(deps: IpcServerDeps, sessionId: string) {
  return deps.store.getState().sessionId === sessionId ? deps : deps.sessionDeps?.(sessionId);
}

function chatCheckpoints(deps: IpcServerDeps, sessionId: string): Checkpoints | undefined {
  return chatScope(deps, sessionId)?.checkpointManager ?? undefined;
}

/** Whether the chat is generating or waiting on an answer. */
function chatBusy(deps: IpcServerDeps, sessionId: string): boolean {
  const state = chatScope(deps, sessionId)?.store.getState();
  return state ? state.generating || state.isLoading : false;
}

/**
 * A change of the user's own in the chat's checkpoints: a rewind of the agent
 * leaves it in place, and it can be undone on its own.
 */
function userChange(
  deps: IpcServerDeps,
  sessionId: string,
  label: string,
  writeRoots: string[]
): UserChange {
  return chatCheckpoints(deps, sessionId)?.userChange(
    { label, change: "edit", duringRun: chatBusy(deps, sessionId) },
    { writeRoots }
  );
}

/** A move the user's change records; the plain move where it cannot. */
function checkpointedMove(change: UserChange): KeepMover {
  return (from, to) => {
    if (change) {
      try {
        if (change.move(from, to).performed) return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
      }
    }
    moveTree(from, to);
  };
}

/** A delete the user's change can restore (the run's trash); a plain delete where it cannot. */
function checkpointedRemove(change: UserChange) {
  return (target: string): void => {
    try {
      if (change?.remove(target).performed) return;
    } catch (error) {
      noteSuppressedError("chat-keep-actions.remove", error, "best-effort");
    }
    fs.rmSync(target, { recursive: true, force: true });
  };
}

/** Keep (`promoteChatArtifact`): the file moves into the project library and the chat follows it. */
export function keepAction(
  deps: IpcServerDeps,
  projectRoots: readonly string[],
  sessionId: string,
  requested: string
): Answered {
  // The file may live under another runtime's root (shared session).
  const file = resolveChatFileAcrossRoots(projectRoots, sessionId, requested);
  const change = userChange(deps, sessionId, "Save to the project", [
    chatProjectLibraryRoot(file.projectRoot)
  ]);
  const kept = keepChatArtifact(file.projectRoot, sessionId, file.ref, {
    move: checkpointedMove(change)
  });
  change?.settle();
  deps.notifyWorkspaceFilesChanged?.([kept.abs, file.abs]);
  return {
    handled: true,
    result: {
      success: true,
      path: kept.newRef,
      absolutePath: kept.abs,
      oldPath: kept.oldRef,
      updated: false
    }
  };
}

/**
 * Delete a library file (`removeChatLibraryEntry`): it moves into the project's
 * recently-deleted store (`listDeletedProjectFiles`), recorded as the user's own
 * change where the chat has checkpoints.
 */
export function removeEntryAction(
  deps: IpcServerDeps,
  projectRoot: string,
  sessionId: string,
  requested: string
): Answered {
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  const file = resolveChatFileRef(projectRoot, sessionId, requested);
  const change = userChange(deps, sessionId, "Delete from the project library", [
    libraryRoot,
    deletedStoreRoot(projectRoot)
  ]);
  const record = removeChatLibraryEntry(
    projectRoot,
    sessionId,
    requested,
    checkpointedMove(change)
  );
  change?.settle();
  deps.notifyWorkspaceFilesChanged?.([
    path.join(libraryRoot, file.ref.split("/")[1] ?? ""),
    file.abs
  ]);
  return { handled: true, result: { success: true, deletedId: record.id } };
}

/** Merge the identical chat/library copy pairs of a project (`mergeChatLibraryCopies`); the differing ones are reported. */
export function mergeCopiesAction(deps: IpcServerDeps, projectRoot: string): Answered {
  const pairs = findLibraryCopyPairs(projectRoot);
  const identical = pairs.filter((pair) => pair.identical);
  const busy = identical.find((pair) => chatBusy(deps, pair.sessionId));
  if (busy) {
    return {
      handled: true,
      result: {
        success: false,
        error: "A chat of a copy pair is generating; try again when it is idle"
      }
    };
  }
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  const changed: string[] = [];
  for (const pair of identical) {
    const change = userChange(deps, pair.sessionId, "Merge chat and library copies", [libraryRoot]);
    mergeLibraryCopyPair(projectRoot, pair, checkpointedRemove(change));
    change?.settle();
    changed.push(path.join(projectRoot, ...pair.libraryRef.split("/")));
  }
  if (changed.length > 0) deps.notifyWorkspaceFilesChanged?.(changed);
  return {
    handled: true,
    result: {
      success: true,
      merged: identical.length,
      differing: pairs
        .filter((pair) => !pair.identical)
        .map(({ sessionId, unit, libraryRef }) => ({ sessionId, unit, libraryRef }))
    }
  };
}
