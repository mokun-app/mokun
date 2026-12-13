/**
 * Edit-recovery policy plane: tracks `workspace_replace` match_miss streaks and the
 * last diagnostic anchor so the precision-edit steer can name the exact bytes.
 * Nothing here blocks a call — a missed needle is retried freely and a re-read is
 * always allowed.
 */

import { PRECISION_EDIT_TOOL_NAMES } from "../edit-guidance.js";
import type { ServingClass } from "../task-harness-types.js";
import { parseToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";
import { classifyToolResultOutcome } from "../tool-result-outcome.js";
import { truncate } from "../../utils/text-utils.js";
import { normalizeRecoveryPath } from "./anchor-recovery-policy.js";

/** Precision tools whose failures feed the recovery steer. */
export const EDIT_RECOVERY_PRECISION_TOOLS = PRECISION_EDIT_TOOL_NAMES;

/** Consecutive match_miss results on one path before the streak steer arms. */
export const MAX_CONSECUTIVE_MATCH_MISS = 2;

/** Capable/hosted: one failed match is normal — steer only after sustained thrash. */
export const CAPABLE_MATCH_MISS_STREAK = 5;

export interface EditRecoveryLimits {
  matchMissStreak: number;
  /**
   * Restore the file when an edit raises its `error`-severity diagnostics.
   * Fragile models dig deeper from a broken edit; capable models fix forward
   * from the reported errors.
   */
  rollbackOnDiagnosticRegression: boolean;
}

export function resolveEditRecoveryLimits(
  servingClass: ServingClass = "local_fragile"
): EditRecoveryLimits {
  if (servingClass === "local_fragile") {
    return {
      matchMissStreak: MAX_CONSECUTIVE_MATCH_MISS,
      rollbackOnDiagnosticRegression: true
    };
  }
  return {
    matchMissStreak: CAPABLE_MATCH_MISS_STREAK,
    rollbackOnDiagnosticRegression: false
  };
}

/** Cap diagnostic snippets kept for the steer — keep control-tail small. @provenance cap */
export const MATCH_MISS_ANCHOR_CHAR_CAP = 1_200;

export interface MatchMissAnchor {
  suggestedOldString?: string;
  preview?: string;
  nextAction: string;
}

function clipAnchorText(value: string | undefined): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  if (value.length <= MATCH_MISS_ANCHOR_CHAR_CAP) return value;
  return truncate(value, MATCH_MISS_ANCHOR_CHAR_CAP, "\n…[truncated]");
}

export interface EditRecoveryState {
  /** Path → consecutive match_miss count since last successful write. */
  consecutiveMatchMissByPath: Map<string, number>;
  /** Path → last diagnostic verbatim anchor for remediation (compact). */
  lastMatchMissAnchorByPath: Map<string, MatchMissAnchor>;
  /**
   * Per-path precision failure counts for this submit (one counter plane).
   */
  pathFailureCounts: Map<string, number>;
  /** Emit precision-edit RecoveryMode at most once per path per escalation tier. */
  fallbackAnnouncedPaths: Set<string>;
}

export function createEditRecoveryState(): EditRecoveryState {
  return {
    consecutiveMatchMissByPath: new Map(),
    lastMatchMissAnchorByPath: new Map(),
    pathFailureCounts: new Map(),
    fallbackAnnouncedPaths: new Set()
  };
}

/**
 * Record a precision-edit tool failure. Returns the per-path failure count
 * (or tool-scoped count when path is missing).
 */
export function recordPrecisionEditFailure(
  state: EditRecoveryState,
  toolName: string,
  relativePath?: string
): number {
  if (!EDIT_RECOVERY_PRECISION_TOOLS.has(toolName)) return 0;
  const pathKey = normalizeRecoveryPath(relativePath) ?? `tool:${toolName}`;
  const next = (state.pathFailureCounts.get(pathKey) ?? 0) + 1;
  state.pathFailureCounts.set(pathKey, next);
  return next;
}

/**
 * Detect whether a precision-edit tool result is a failure.
 * Outcome / diagnostic envelope plane only — no prose substring matching.
 */
export function detectPrecisionEditFailure(toolName: string, resultContent: string): boolean {
  if (!EDIT_RECOVERY_PRECISION_TOOLS.has(toolName)) return false;
  const trimmed = resultContent.trimStart();
  const outcome = classifyToolResultOutcome(resultContent);
  if (outcome.status === "success") return false;
  if (trimmed.startsWith("--- ") || trimmed.includes("\n+++ ")) return false;
  if (outcome.status === "blocked" || outcome.status === "failure") return true;
  const diagnostic = parseToolDiagnosticEnvelope(resultContent);
  return diagnostic?.severity === "error";
}

export function recordMatchMissFailure(
  state: EditRecoveryState,
  relativePath: string | undefined,
  anchor: MatchMissAnchor | undefined
): number {
  const pathKey = normalizeRecoveryPath(relativePath);
  if (!pathKey) return 0;
  const streak = (state.consecutiveMatchMissByPath.get(pathKey) ?? 0) + 1;
  state.consecutiveMatchMissByPath.set(pathKey, streak);
  if (anchor) {
    const clippedSuggested = clipAnchorText(anchor.suggestedOldString);
    const clippedPreview = clipAnchorText(anchor.preview);
    const stored: MatchMissAnchor = { nextAction: anchor.nextAction };
    if (clippedSuggested) stored.suggestedOldString = clippedSuggested;
    if (clippedPreview) stored.preview = clippedPreview;
    state.lastMatchMissAnchorByPath.set(pathKey, stored);
  }
  return streak;
}

export function consecutiveMatchMissCount(
  state: EditRecoveryState,
  relativePath: string | undefined
): number {
  const pathKey = normalizeRecoveryPath(relativePath);
  if (!pathKey) return 0;
  return state.consecutiveMatchMissByPath.get(pathKey) ?? 0;
}

export function isMatchMissStreakActive(
  state: EditRecoveryState,
  relativePath: string | undefined,
  servingClass: ServingClass = "local_fragile"
): boolean {
  const limits = resolveEditRecoveryLimits(servingClass);
  return consecutiveMatchMissCount(state, relativePath) >= limits.matchMissStreak;
}

export function getMatchMissAnchor(
  state: EditRecoveryState,
  relativePath: string | undefined
): MatchMissAnchor | undefined {
  const pathKey = normalizeRecoveryPath(relativePath);
  if (!pathKey) return undefined;
  return state.lastMatchMissAnchorByPath.get(pathKey);
}

/** A successful write proves the path is editable again — drop its match_miss state. */
export function clearEditRecoveryForPath(
  state: EditRecoveryState,
  relativePath: string | undefined
): void {
  const pathKey = normalizeRecoveryPath(relativePath);
  if (!pathKey) return;
  state.consecutiveMatchMissByPath.delete(pathKey);
  state.lastMatchMissAnchorByPath.delete(pathKey);
  state.pathFailureCounts.delete(pathKey);
}
