/**
 * Shared parsers for the per-call verification guards (parent + sub-agent).
 *
 * `workspace_verify_project` / `workspace_browser_verify` own ephemeral verify
 * servers; only the shell-command parser lives here.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export function parseShellCommandFromToolCall(toolCall: ProviderToolCall): string | null {
  if (toolCall.function.name !== "shell_exec" && toolCall.function.name !== "shell_start") {
    return null;
  }
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  return typeof args.command === "string" ? args.command.trim() : null;
}
