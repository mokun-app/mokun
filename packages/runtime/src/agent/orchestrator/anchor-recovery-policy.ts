import { normalizeWorkspaceRelPath } from "../../tools/workspace/workspace-scan-utils.js";

/**
 * Stale-write recovery helpers for the edit-recovery plane. The write tools own
 * read-before-write (`Safety Guard: File … was modified outside the agent`):
 * a write they accept is fresh by construction, so the harness only tracks the
 * open obligation and steers — it never re-enforces the tool's own check.
 */

export function normalizeRecoveryPath(filePath: string | undefined): string | undefined {
  const normalized = filePath === undefined ? undefined : normalizeWorkspaceRelPath(filePath);
  return normalized || undefined;
}

export function isMatchingRecoveryPath(
  candidate: string | undefined,
  target: string | undefined
): boolean {
  const normalizedCandidate = normalizeRecoveryPath(candidate);
  const normalizedTarget = normalizeRecoveryPath(target);
  return Boolean(
    normalizedCandidate && normalizedTarget && normalizedCandidate === normalizedTarget
  );
}
