/**
 * Session approval modes — how much the user wants to be
 * asked, decided in ONE place the permission middleware and the ask preflight
 * both read.
 *
 * - `accept-edits` (default, today's behavior): in-workspace file edits run,
 *   shell / deletes / git mutations ask unless the sandbox or allowlist covers them.
 * - `ask`: file edits ask too, and so does every shell command that is not provably
 *   inspect-only: a sandboxed `mv` changes the folder as much as a move tool does.
 * - `full-auto`: medium-risk calls run without a dialog — but a flagged
 *   (destructive / secret) shell command still asks, a shell command outside an
 *   active OS sandbox still asks, `escalate` still asks, secret writes stay denied.
 * - `plan`: read and investigate only; every mutating call is refused until the
 *   user switches to an edit mode (the plan is approved).
 */

import { REFUSED_NEXT_STEP } from "./permission-resolution.js";
import { defaultSettings } from "../settings/default-settings.js";
import { isShellCommandAllowed } from "../tools/shell/shell-allowlist-policy.js";
import { isProvablyReadOnlyShellCommand } from "../tools/shell/shell-read-only.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { resolveToolCallEffects } from "../tools/tool-effects.js";
import {
  EXECUTING_OR_WRITING_BUILTIN_TOOLS,
  toolCallDeclaredReadOnly,
  unrowedToolMayChangeUserWork,
  type ReadOnlyCallContext
} from "../tools/tool-effects-read-only.js";
import type { ApprovalMode } from "../contracts/permission-types.js";

export const DEFAULT_APPROVAL_MODE: ApprovalMode = "accept-edits";

/** What a permission dialog's "allow edits in this chat" switches the chat to. */
export const ACCEPT_EDITS_MODE: ApprovalMode = "accept-edits";
export const APPROVAL_MODES: readonly ApprovalMode[] = ["ask", "accept-edits", "full-auto", "plan"];

/** Tail notice while the chat is in plan mode (no tool names — every surface). */
export const PLAN_MODE_NOTICE =
  "[PLAN MODE] The user wants a plan before any change. Investigate with read-only steps, then reply with a concrete plan: goal, the files you would change and how, risks, and how you would verify. Changes are refused until the user approves the plan.";

/** The user approved the plan: the proceed turn, admitted like any user send. */
export const PLAN_APPROVAL_PROCEED_MESSAGE = "Proceed with the plan.";

export function parseApprovalMode(value: unknown): ApprovalMode | undefined {
  return typeof value === "string" && (APPROVAL_MODES as readonly string[]).includes(value)
    ? (value as ApprovalMode)
    : undefined;
}

/** A shell call whose whole command is provably inspect-only (`shell-read-only.ts`). */
export function isReadOnlyShellCall(toolName: string, argumentsJson: string | undefined): boolean {
  if (toolName !== "shell_exec" && toolName !== "shell_start") return false;
  const { command } = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  return typeof command === "string" && isProvablyReadOnlyShellCommand(command);
}

/**
 * Plan mode: the refusal text for a mutating call, else undefined (the call may
 * run — it still goes through the normal permission rules and asks).
 */
export function planModeRefusal(
  mode: ApprovalMode,
  toolName: string,
  argumentsJson: string | undefined,
  context: ReadOnlyCallContext = {}
): string | undefined {
  // Fail closed: only a call DECLARED read-only runs — a tool with no effect
  // row (MCP, shell stdin, instruction / image / MCP-server tools) does not.
  // A shell command runs only when the shell predicate proves it inspect-only.
  if (
    mode !== "plan" ||
    toolCallDeclaredReadOnly(toolName, argumentsJson ?? "", context) ||
    isReadOnlyShellCall(toolName, argumentsJson)
  ) {
    return undefined;
  }
  const effect = EXECUTING_OR_WRITING_BUILTIN_TOOLS.has(toolName)
    ? "runs project code or writes state"
    : "changes the workspace";
  return (
    `[plan mode] ${toolName} ${effect} and is not run while the user reviews a plan. ` +
    "Investigate with read-only tools, then reply with the plan; the user approves it to switch to an edit mode. " +
    REFUSED_NEXT_STEP
  );
}

/**
 * `ask` mode: a call that may change the user's files or run their code asks even
 * where the risk map would allow it — a file edit, a shell call unless its whole
 * command is provably inspect-only, a verifier or smoke run, any tool no effect
 * declaration covers. Declared read-only and Mokun-internal calls do not.
 */
export function approvalModeRequiresAsk(
  mode: ApprovalMode,
  toolName: string,
  argumentsJson: string | undefined
): boolean {
  if (mode !== "ask") return false;
  const effects = resolveToolCallEffects(toolName, argumentsJson ?? "");
  if (!effects) return unrowedToolMayChangeUserWork(toolName);
  if (effects.writesFiles === true) return true;
  return effects.shellWrites === true && !isReadOnlyShellCall(toolName, argumentsJson);
}

/**
 * Ask mode: a shell command that may change files keeps its ask where the sandbox
 * or shell auto-approve would run it — containment is no answer to "ask before edits".
 */
export function approvalModeHoldsShellAsk(input: {
  approvalMode?: ApprovalMode;
  toolName: string;
  toolArgumentsJson: string | undefined;
}): boolean {
  return approvalModeRequiresAsk(
    input.approvalMode ?? DEFAULT_APPROVAL_MODE,
    input.toolName,
    input.toolArgumentsJson
  );
}

/**
 * Whether the allow list answers a shell ask. In ask mode Mokun's shipped entries (`mv`, `mkdir`,
 * `npm`, …) do not count: they would wave through the edits the user chose to approve. Entries the
 * user added (an "always" answer, a settings edit) still do.
 */
export function approvalModeAllowListCovers(
  input: { approvalMode?: ApprovalMode; allowedCommands: readonly string[]; workspaceRoot: string },
  command: string
): boolean {
  const shipped = new Set(defaultSettings.allowedCommands);
  const list =
    (input.approvalMode ?? DEFAULT_APPROVAL_MODE) === "ask"
      ? input.allowedCommands.filter((entry) => !shipped.has(entry))
      : [...input.allowedCommands];
  return isShellCommandAllowed(command, list, input.workspaceRoot);
}

/** `full-auto`: whether an ask that the preflight would show can run instead. */
export function approvalModeAutoAllows(
  mode: ApprovalMode,
  call: {
    executesShellCommand: boolean;
    isStdinDelivery: boolean;
    flagged: boolean;
    escalate: boolean;
    osSandboxActive: boolean;
  }
): boolean {
  if (mode !== "full-auto") return false;
  if (call.escalate || call.flagged) return false;
  if (call.executesShellCommand || call.isStdinDelivery) return call.osSandboxActive;
  return true;
}

export type { ApprovalMode };
