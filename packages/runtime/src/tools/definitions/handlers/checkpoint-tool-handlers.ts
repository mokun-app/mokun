import type { RevertTransactionResult } from "../../../checkpoints/checkpoint-manager.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";

interface CheckpointToolOwner {
  currentRunId?(): string | undefined;
  revertCurrentTransaction?(input: {
    runId?: string;
    paths?: string[];
    lastTransaction?: boolean;
    cause: string;
  }): RevertTransactionResult;
}

/**
 * Requested revert subset after the shared path-arg canonicalization. A bare
 * string is one path — never "no subset", which would widen the revert to
 * every agent-owned file. `undefined` only when no subset was requested.
 */
function requestedPaths(args: Record<string, unknown>): string[] | undefined | "invalid" {
  const raw = args.paths;
  if (raw === undefined || raw === null) return undefined;
  if (Array.isArray(raw) && raw.length === 0) return undefined;
  if (typeof raw === "string" && (raw.trim() === "" || raw.trim() === "[]")) return undefined;
  const canonical = canonicalizePathBearingArgs("workspace_revert", args).paths;
  const paths = Array.isArray(canonical)
    ? canonical.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  return paths.length > 0 ? paths : "invalid";
}

export function handleCheckpointTool(
  name: string,
  args: Record<string, unknown>,
  owner?: CheckpointToolOwner,
  /** Model-facing path → the physical target the writers used (chat scope, working folder). */
  resolvePath?: (requested: string) => string
): string | null {
  if (name !== "workspace_revert") return null;
  if (!owner?.revertCurrentTransaction) {
    return JSON.stringify({ success: false, error: "Workspace checkpoints are unavailable." });
  }
  const scope = typeof args.scope === "string" ? args.scope.trim() : "";
  const cause = typeof args.cause === "string" ? args.cause.trim() : "";
  if (!cause) return JSON.stringify({ success: false, error: "workspace_revert requires cause" });
  if (!(["last_transaction", "current_submit", "checkpoint"] as const).includes(scope as never)) {
    return JSON.stringify({ success: false, error: "workspace_revert scope is invalid" });
  }
  const checkpointId =
    typeof args.checkpoint_id === "string" && args.checkpoint_id.trim()
      ? args.checkpoint_id.trim()
      : undefined;
  if (scope === "checkpoint" && !checkpointId) {
    return JSON.stringify({ success: false, error: "scope=checkpoint requires checkpoint_id" });
  }
  const paths = requestedPaths(args);
  if (paths === "invalid") {
    return JSON.stringify({
      success: false,
      error: "workspace_revert paths must be a list of workspace-relative file paths"
    });
  }
  const result = owner.revertCurrentTransaction({
    ...(checkpointId ? { runId: checkpointId } : {}),
    ...(paths ? { paths: resolvePath ? paths.map(resolvePath) : paths } : {}),
    ...(scope === "last_transaction" ? { lastTransaction: true } : {}),
    cause
  });
  return JSON.stringify(result);
}
