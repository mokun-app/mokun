/**
 * Pure rules about chat projects the app decides client-side: the delete guard (the shared space
 * stays, one project must remain) and which project the shell serves after one goes. The runtime
 * owns the records.
 */

import type { ChatProjectSummary } from "../../application/session-store.js";

export function projectDeletable(
  project: Pick<ChatProjectSummary, "isSharedChatSpace" | "workspaceRoot">,
  projects: readonly unknown[]
): boolean {
  return !project.isSharedChatSpace && projects.length > 1 && Boolean(project.workspaceRoot);
}

/** The project the shell serves after `deleted` goes: pinned first, then the most recently changed; never a design. */
export function nextProjectAfterDelete<
  P extends { id: string; pinned?: boolean | undefined; updatedAt?: number | undefined }
>(deletedId: string, projects: readonly P[]): P | undefined {
  return [...projects]
    .filter((candidate) => candidate.id !== deletedId)
    .sort(
      (left, right) =>
        Number(right.pinned ?? false) - Number(left.pinned ?? false) ||
        (right.updatedAt ?? 0) - (left.updatedAt ?? 0)
    )[0];
}
