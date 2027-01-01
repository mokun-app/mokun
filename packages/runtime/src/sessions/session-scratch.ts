/**
 * A session's own scratch folder below `.mokun/tmp/`: where it is, its
 * creation before the model is told about it, and its removal when the
 * session ends. The harness owns the cleanup, so the model
 * never has to `rm` it — a delete chained after other commands cannot be proven
 * to stay in the workspace (`shell-workspace-removal.ts`) and would ask.
 */
import { lstatSync, rmSync } from "node:fs";
import path from "node:path";

import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { onRuntimeEnd, onSessionEnd } from "../utils/session-end.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { HARNESS_SCRATCH_PREFIX } from "../workspace/harness-owned-paths.js";

/** The scratch folder of `sessionId`, relative to the workspace root. */
export function sessionScratchRel(sessionId: string): string {
  return `${HARNESS_SCRATCH_PREFIX}/${sessionId.trim().slice(0, 8)}`;
}

/**
 * Create the session's scratch folder, so a `cd` into it never fails and lets
 * the rest of a `;`-chained command run in the wrong place. A symlink on the
 * way is refused, never followed.
 */
export function openSessionScratch(workspaceRoot: string, sessionId: string): void {
  if (!workspaceRoot || !sessionId.trim()) return;
  try {
    openHarnessOwnedDirSync(workspaceRoot, sessionScratchRel(sessionId));
  } catch (error) {
    noteSuppressedError("session-scratch.openSessionScratch", error, "best-effort");
  }
}

/**
 * Remove the session's scratch folder under `workspaceRoot`. Only a real
 * directory at exactly that place goes: a symlink there (or in `.mokun/tmp`
 * itself) is left alone, so the delete never follows a link out of the folder.
 */
export function removeSessionScratch(workspaceRoot: string, sessionId: string): void {
  if (!sessionId.trim()) return;
  const scratchRoot = path.join(workspaceRoot, HARNESS_SCRATCH_PREFIX);
  const folder = path.join(workspaceRoot, sessionScratchRel(sessionId));
  try {
    if (!lstatSync(scratchRoot).isDirectory() || !lstatSync(folder).isDirectory()) return;
    rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    noteSuppressedError("session-scratch.removeSessionScratch", error, "best-effort");
  }
}

const keptScratch = new Map<string, () => void>();

/**
 * The chat is out of memory but not over: a command it left in the background still writes into
 * its scratch folder, and the user may come back for the output. The folder goes when the chat is
 * deleted or the process ends, unless `inUse` says that another process has the chat open by then.
 */
export function keepSessionScratch(
  workspaceRoot: string,
  sessionId: string,
  inUse: () => boolean
): void {
  keptScratch.set(sessionId, () => {
    if (!inUse()) removeSessionScratch(workspaceRoot, sessionId);
  });
}

function releaseSessionScratch(sessionId: string): void {
  const release = keptScratch.get(sessionId);
  keptScratch.delete(sessionId);
  release?.();
}

onSessionEnd(releaseSessionScratch);
onRuntimeEnd(() => [...keptScratch.keys()].forEach(releaseSessionScratch));
