import { bootstrapStack, formatBootstrapToolResult } from "../../stack-bootstrap/bootstrap.js";
import { runWithScaffoldWriteHook } from "../../stack-bootstrap/scaffold-utils.js";
import { CheckpointRefusedError } from "./tool-write-context.js";
import { attachWrittenPaths } from "../../write-result-contract.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

const BOOTSTRAP_CHECKPOINT_PATHS = [
  ".mokun/stack-bootstrap.json",
  "package.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "Package.swift",
  "Gemfile"
] as const;

export async function handleBootstrapStackToolCall(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  context?: {
    /**
     * Executor write-plane hook: checkpoints each file before it is written
     * and throws when its pre-image cannot be captured (fail closed).
     */
    beforeWrite?: (relPath: string) => void;
  }
): Promise<string | null> {
  if (name !== "workspace_bootstrap_stack") return null;
  const action = typeof args.action === "string" ? args.action : "bootstrap";
  const stack = typeof args.stack === "string" ? args.stack : "";
  const force = args.force === true;

  // Handler-owned checkpoints (EffectSpec checkpointedBy: "handler"). The
  // manifests installers rewrite are snapshotted up front; every scaffold file
  // goes through the same hook at its write site (scaffold-utils).
  if (action === "bootstrap" || !args.action) {
    try {
      for (const rel of BOOTSTRAP_CHECKPOINT_PATHS) context?.beforeWrite?.(rel);
    } catch (error) {
      return JSON.stringify({
        success: false,
        error: unknownErrorMessage(error, "checkpoint refused")
      });
    }
  }

  let result: Awaited<ReturnType<typeof bootstrapStack>>;
  const written: string[] = [];
  const refused: string[] = [];
  try {
    result = await runWithScaffoldWriteHook(
      context?.beforeWrite,
      () =>
        bootstrapStack(workspaceRoot, {
          action,
          stack,
          force
        }),
      written,
      refused
    );
  } catch (error) {
    if (error instanceof CheckpointRefusedError) {
      if (written.length === 0) return JSON.stringify({ success: false, error: error.message });
      // Report exactly what already landed — never "nothing was changed".
      return JSON.stringify(
        attachWrittenPaths(
          {
            success: false,
            partial: true,
            error: `${error.message} The scaffold stopped there; these files were already written (checkpointed — Restore checkpoint removes them): ${written.join(", ")}.`
          },
          written
        )
      );
    }
    throw error;
  }
  return formatBootstrapToolResult(result, refused);
}
