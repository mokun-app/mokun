/**
 * The network a command's own question opens with it. A command that spells out
 * a host the sandbox refuses would be asked twice: once to run, once more after
 * the refusal. Where the command is asked anyway, the one question names both.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { PolicyEvaluation } from "../../permissions/policy-engine.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import { approvalModeHoldsShellAsk } from "../../permissions/approval-mode.js";
import { offerableHosts } from "../../permissions/command-hosts.js";
import { shellStartDirectory } from "../../permissions/session-shell-escalation.js";
import { getShellSandboxRuntimeConfig } from "../../sandbox/sandbox-runtime-config.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { allowlistCovers } from "./permission-ask-standing-consent.js";
import type { PermissionAskHostContext } from "./permission-ask-types.js";

/** The command of a shell call that stays in the sandbox; undefined for any other call. */
export function sandboxedCommandOf(toolCall: ProviderToolCall): string | undefined {
  const toolName = toolCall.function.name;
  if (toolName !== "shell_exec" && toolName !== "shell_start") return undefined;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  return command && args.escalate !== true ? command : undefined;
}

/** The project's allowed commands, as they are now, already answer this call. */
export function commandIsAllowlisted(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string
): boolean {
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!host || !command) return false;
  const start = shellStartDirectory(workspaceRoot, host.shellReach?.startDirectory, args);
  return allowlistCovers({ ...host, workspaceRoot }, command, start);
}

/**
 * The hosts the question about this call offers to open. Empty for a call no
 * mode or rule asks about: it runs in the closed sandbox, and only a denial
 * there raises a question.
 */
export function hostsOfferedWith(
  toolCall: ProviderToolCall,
  evaluation: PolicyEvaluation,
  grants: SessionShellGrants,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined
): string[] {
  const command = sandboxedCommandOf(toolCall);
  if (!command || host?.osSandboxActive !== true || evaluation.decision !== "ask") return [];
  if (getShellSandboxRuntimeConfig().fullNetwork) return [];
  const asked =
    evaluation.fromSettingsRule === true ||
    (approvalModeHoldsShellAsk({
      ...host,
      toolName: toolCall.function.name,
      toolArgumentsJson: toolCall.function.arguments
    }) &&
      !commandIsAllowlisted(toolCall, host, workspaceRoot ?? ""));
  return asked ? offerableHosts(command, grants.granted().hosts) : [];
}
