/**
 * A chat's own git worktree, as the runtime reports it: the start picker's
 * requests (`createSession`, `startSessionWorktree`), what a merge would bring
 * over and the merge itself, and the `discardSessionWorktree` answer
 * (`ipc/protocol/sessions.ts`). The runtime does the git work and unbinds the
 * chat; this only reads what it said.
 */

import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";
import { formatLocale } from "./ui-locale.js";

/** What the runtime would lose; each risk is asked about on its own, then the request is resent with that risk's flag. */
export type DiscardRisk =
  { kind: "uncommittedFiles"; count: number } | { kind: "unmergedCommits"; count: number };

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

/** What was picked for a new chat: a worktree of its own (an empty name lets the runtime propose one). */
export interface WorktreePick {
  branchName: string;
}

export type StartWorktreeOutcome = { ok: true } | { ok: false; reason: string };

export function readStartWorktree(result: unknown): StartWorktreeOutcome {
  if (isRecord(result) && result.success === true) return { ok: true };
  const reason = isRecord(result) && typeof result.error === "string" ? result.error : "";
  return { ok: false, reason: reason || uiText("app.domain.unknownError") };
}

/** What a chat offers a worktree before its first message depends on. */
export interface WorktreeStartFacts {
  surface: "chat" | "code";
  ready: boolean;
  /** The transcript on screen is the focused chat's and complete. */
  settled: boolean;
  messageCount: number;
  generating: boolean;
  /** The folder is a git repository (the runtime sent a `gitStrip`). */
  inRepository: boolean;
  ownWorktree: boolean;
  imported: boolean;
}

export function offersWorktreeStart(facts: WorktreeStartFacts): boolean {
  return (
    facts.surface === "code" &&
    facts.ready &&
    facts.settled &&
    facts.messageCount === 0 &&
    !facts.generating &&
    facts.inRepository &&
    !facts.ownWorktree &&
    !facts.imported
  );
}

/** What a merge of the chat's worktree would bring into `base` (`loadSessionWorktree`). */
export interface WorktreeSummary {
  branch: string;
  base: string;
  commits: number;
  files: number;
  uncommitted: string[];
}

export type WorktreeSummaryOutcome =
  { ok: true; summary: WorktreeSummary } | { ok: false; reason: string };

function paths(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function name(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function readWorktreeSummary(result: unknown): WorktreeSummaryOutcome {
  if (!isRecord(result) || result.success !== true) {
    const reason = isRecord(result) ? name(result.error) : "";
    return { ok: false, reason: reason || uiText("app.domain.unknownError") };
  }
  return {
    ok: true,
    summary: {
      branch: name(result.branch),
      base: name(result.base),
      commits: count(result.commits),
      files: count(result.files),
      uncommitted: paths(result.uncommitted)
    }
  };
}

export function nothingToMerge(summary: WorktreeSummary): boolean {
  return summary.commits === 0 && summary.uncommitted.length === 0;
}

export type MergeOutcome =
  | { kind: "merged"; base: string; worktreeRemoved: boolean }
  | { kind: "refused"; code: string; message: string; files: string[] };

export function readMergeOutcome(result: unknown): MergeOutcome {
  if (isRecord(result) && result.success === true) {
    return {
      kind: "merged",
      base: name(result.base),
      worktreeRemoved: result.worktreeRemoved === true
    };
  }
  const raw = isRecord(result) ? result : {};
  return {
    kind: "refused",
    code: name(raw.code),
    message: name(raw.error),
    files: paths(raw.files)
  };
}

export function mergeParams(
  sessionId: string,
  message: string | undefined
): { sessionId: string; message?: string } {
  const text = message?.trim();
  return { sessionId, ...(text ? { message: text } : {}) };
}

/** "a, b and c" in the launch's language. */
function fileList(files: readonly string[]): string {
  return new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(files);
}

/** The words for a merge that changed nothing; a conflict has its own dialog. */
export function mergeRefusalText(outcome: Extract<MergeOutcome, { kind: "refused" }>): string {
  if (outcome.code === "project_changes" && outcome.files.length > 0) {
    return uiText("sessions.worktree.projectChanges", { files: fileList(outcome.files) });
  }
  if (outcome.code === "identity_missing") return uiText("changesReview.identityMissing");
  return outcome.message || uiText("sessions.worktree.mergeFailed");
}

export function mergedNotice(outcome: Extract<MergeOutcome, { kind: "merged" }>): string {
  return uiText(
    outcome.worktreeRemoved ? "sessions.worktree.merged" : "sessions.worktree.mergedKept",
    { base: outcome.base }
  );
}

/** The message that asks the chat to resolve a conflict in its own worktree. */
export function combineRequestText(
  summary: Pick<WorktreeSummary, "branch" | "base">,
  files: readonly string[]
): string {
  return uiText("sessions.worktree.combineRequest", {
    base: summary.base,
    branch: summary.branch,
    files: fileList(files)
  });
}

/** "3 files, 2 commits". */
export function mergeCountsText(summary: WorktreeSummary): string {
  return uiText("sessions.worktree.mergeCounts", {
    files: uiText("sessions.worktree.fileCount", { count: summary.files }),
    commits: uiText("sessions.worktree.commitCount", { count: summary.commits })
  });
}
