/**
 * A chat's own git worktree, as the runtime reports it: the `createSession`
 * request and answer for "New chat in a worktree" and the
 * `discardSessionWorktree` answer (`ipc/protocol/sessions.ts`). The runtime
 * removes the folder and unbinds the chat; this only reads what it said.
 */

import { isRecord } from "./is-record.js";

/** What the runtime would lose; each risk is asked about on its own, then the request is resent with that risk's flag. */
export type DiscardRisk =
  | { kind: "uncommittedFiles"; count: number }
  | { kind: "unmergedCommits"; count: number };

export type DiscardOutcome =
  | {
      kind: "discarded";
      branch: string;
      branchDeleted: boolean;
      /** The worktree is gone but git refused to delete the branch. */
      branchDeleteError: string | null;
    }
  | { kind: "needsForce"; risk: DiscardRisk }
  | { kind: "refused"; code: string; message: string };

/** The losses the user has accepted so far; a flag is only ever set by that risk's own confirm. */
export interface AcceptedRisks {
  forceDirty: boolean;
  forceUnmerged: boolean;
}

export const NO_ACCEPTED_RISKS: AcceptedRisks = { forceDirty: false, forceUnmerged: false };

export interface DiscardOptions extends AcceptedRisks {
  deleteBranch: boolean;
}

/** `accepted` plus the one loss `risk` names. */
export function acceptRisk(accepted: AcceptedRisks, risk: DiscardRisk): AcceptedRisks {
  return risk.kind === "uncommittedFiles"
    ? { ...accepted, forceDirty: true }
    : { ...accepted, forceUnmerged: true };
}

/** A refused request and a transport failure read the same: a message, no state change. */
export function refusedOutcome(message: string, code = "transport"): DiscardOutcome {
  return { kind: "refused", code, message };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function readDiscardOutcome(result: unknown): DiscardOutcome {
  if (!isRecord(result)) return refusedOutcome("", "malformed");
  if (result.success === true) {
    const error = result.branchDeleteError;
    return {
      kind: "discarded",
      branch: typeof result.branch === "string" ? result.branch : "",
      branchDeleted: result.branchDeleted === true,
      branchDeleteError: typeof error === "string" && error.length > 0 ? error : null
    };
  }
  const code = typeof result.code === "string" ? result.code : "";
  if (code === "worktree_dirty") {
    return {
      kind: "needsForce",
      risk: { kind: "uncommittedFiles", count: count(result.dirtyFiles) }
    };
  }
  if (code === "branch_unmerged") {
    return {
      kind: "needsForce",
      risk: { kind: "unmergedCommits", count: count(result.unmergedCommits) }
    };
  }
  return refusedOutcome(typeof result.error === "string" ? result.error : "", code);
}

export function discardParams(
  sessionId: string,
  options: DiscardOptions
): { sessionId: string; deleteBranch?: true; forceDirty?: true; forceUnmerged?: true } {
  return {
    sessionId,
    ...(options.deleteBranch ? { deleteBranch: true as const } : {}),
    ...(options.forceDirty ? { forceDirty: true as const } : {}),
    ...(options.forceUnmerged ? { forceUnmerged: true as const } : {})
  };
}

/** Only a chat the runtime bound to its own worktree can discard one. */
export function hasOwnWorktree(session: { worktreePath?: unknown }): boolean {
  return typeof session.worktreePath === "string" && session.worktreePath.length > 0;
}

/** `createSession` params for a chat in its own worktree; an empty name lets the runtime propose one. */
export function worktreeSessionParams(branchName: string): {
  useWorktree: true;
  branchName?: string;
} {
  const name = branchName.trim();
  return { useWorktree: true, ...(name.length > 0 ? { branchName: name } : {}) };
}

export interface CreatedSession {
  sessionId: string;
  /** The chat exists but its worktree could not be made. */
  worktreeError: string | null;
}

export function readCreatedSession(result: unknown): CreatedSession | null {
  if (!isRecord(result)) return null;
  const sessionId = result.sessionId;
  if (typeof sessionId !== "string" || sessionId.length === 0) return null;
  const error = result.worktreeError;
  return {
    sessionId,
    worktreeError: typeof error === "string" && error.length > 0 ? error : null
  };
}
