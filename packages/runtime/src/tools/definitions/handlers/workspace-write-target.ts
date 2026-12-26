/** The write tools' shared dependencies and the physical target a path resolves to. */

import { type WorkspaceGrant } from "../../sandbox-roots.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import {
  resolveWriteTarget,
  type WriteTarget,
  type WriteTargetProfile
} from "../../artifact/write-target.js";

export interface WorkspaceWriteToolDeps {
  workspaceRoot: string;
  /** Read-only reference folders — never a write target (see sandbox-roots). */
  readOnlyRoots?: string[];
  /** Session working folder — extra writable sandbox root (chat Cowork). */
  workingFolder?: string | null;
  /** Canonical grant list (wins over the legacy folder pair) — includes the project library. */
  grants?: readonly WorkspaceGrant[];
  sessionId?: string;
  /** Chat session marker — off-scope creates are redirected into artifacts/. */
  deliverableScope?: ChatDeliverableScope | null;
  /** Active skill owns visual output — skip artifacts/ remapping. */
  skillOwnsOutput?: boolean;
  /** Tools this request offers; failure messages name only these. */
  offeredTools?: ReadonlySet<string> | undefined;
}

/**
 * Physical target via the shared resolver — the executor write plane
 * checkpoints exactly this path (see write-target.ts).
 */
export function targetFor(
  rawPath: string,
  deps: WorkspaceWriteToolDeps,
  profile: WriteTargetProfile,
  content?: string
): WriteTarget {
  return resolveWriteTarget(
    rawPath,
    {
      workspaceRoot: deps.workspaceRoot,
      ...(deps.grants ? { grants: deps.grants } : {}),
      workingFolder: deps.workingFolder ?? null,
      readOnlyRoots: deps.readOnlyRoots ?? [],
      deliverableScope: deps.deliverableScope ?? null,
      skillOwnsOutput: deps.skillOwnsOutput === true
    },
    profile,
    content
  );
}
