/**
 * Steer step of the per-call pre-guard pipeline: a shell command that reads
 * or searches workspace files runs like any other command; the first one per
 * run gets the workspace-tool preference as a note on its result (never a block).
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  classifyWorkspaceShellFileAccess,
  SHELL_FILE_ACCESS_NOTE
} from "../../../tools/shell/shell-file-access.js";
import { parseNormalizedToolArguments } from "../../../tools/tool-arg-normalize.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";

function isEscalated(tc: ProviderToolCall): boolean {
  return (
    parseNormalizedToolArguments(tc.function.arguments ?? "", { toolName: tc.function.name })
      .escalate === true
  );
}

export function steerOnShellFileAccess(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  shellCommand: string | null
): void {
  const { loopCtx, workspaceRoot, sink } = state.options;
  if (!shellCommand || loopCtx.notes.has("shell_file_access")) return;
  if (isEscalated(tc)) return;
  if (classifyWorkspaceShellFileAccess(shellCommand, workspaceRoot) === null) return;
  loopCtx.notes.mark("shell_file_access");
  sink.addSteerNote?.(tc.id, SHELL_FILE_ACCESS_NOTE);
}
