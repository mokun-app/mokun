/**
 * What already answers a shell ask without a dialog (sandbox, auto-approve,
 * allowlist, approval mode, grants) and the safety verdict the ask is judged on.
 */

import type { PermissionAskPreflightInput } from "./permission-ask-types.js";
import {
  approvalModeAutoAllows,
  approvalModeHoldsShellAsk,
  DEFAULT_APPROVAL_MODE
} from "../../permissions/approval-mode.js";
import { removesOnlySessionOwned } from "../../tools/approval/owned-resource-commands.js";
import {
  escalationGrantCovers,
  shellStartDirectory
} from "../../permissions/session-shell-escalation.js";
import {
  isShellCommandAllowed,
  type ShippedAllowReach
} from "../../tools/shell/shell-allowlist-policy.js";
import { isReadOnlyWithinRoots } from "../../tools/shell/shell-read-only-roots.js";
import {
  classifyShellSafety,
  classifyShellStdinSafety,
  type ShellSafetyVerdict
} from "../../tools/shell/shell-safety-policy.js";

/** An escalation already allowed for this chat. */
export function sessionAllowsEscalation(
  input: PermissionAskPreflightInput,
  command: string,
  args: Record<string, unknown>
): boolean {
  const cwd = shellStartDirectory(input.workspaceRoot, input.shellReach?.startDirectory, args);
  const granted = input.sessionEscalationPrefixes ?? [];
  return escalationGrantCovers(command, granted, input.workspaceRoot, cwd);
}

export type StandingConsentFacts = {
  command: string;
  executesShellCommand: boolean;
  isStdinDelivery: boolean;
  flagged: boolean;
  escalate: boolean;
  /** Where the shell starts the line (a granted working directory or the workspace). */
  startDirectory: string;
};

/** The folders a line may read without a dialog, from the directory the shell really starts in. */
export function grantedReach(
  input: Pick<PermissionAskPreflightInput, "workspaceRoot" | "shellReach" | "shippedEverywhere">,
  startDirectory: string
): ShippedAllowReach {
  return {
    roots: [input.workspaceRoot, ...(input.shellReach?.writeRoots ?? [])],
    startDirectory,
    everywhere: input.shippedEverywhere
  };
}

/** The allowed commands answer `command` started in `startDirectory`. */
export function allowlistCovers(
  input: Pick<
    PermissionAskPreflightInput,
    "workspaceRoot" | "shellReach" | "shippedEverywhere" | "allowedCommands"
  >,
  command: string,
  startDirectory: string
): boolean {
  const reach = grantedReach(input, startDirectory);
  return isShellCommandAllowed(command, input.allowedCommands, input.workspaceRoot, reach);
}

/** The approval mode answers a file tool's read outside the project, so it answers a command that opens the sandbox too. */
function modeOpensSandbox(input: PermissionAskPreflightInput): boolean {
  return approvalModeAutoAllows(input.approvalMode ?? DEFAULT_APPROVAL_MODE, {
    executesShellCommand: false,
    isStdinDelivery: false,
    flagged: false,
    escalate: false,
    osSandboxActive: input.osSandboxActive
  });
}

/**
 * Auto-approve semantics for an unforced shell ask:
 *  - OS sandbox: a NEW unflagged command runs contained. Stdin is not covered:
 *    the receiving task may run outside the sandbox.
 *  - shellAutoApprove (the user's consent): shell INPUT — a new command and
 *    stdin to a running task — when the payload is unflagged.
 *  - the allowlist (its shipped prefixes inside the granted folders only), a
 *    provably read-only line that stays in them, and the approval mode's own
 *    auto-allow.
 * Never covered: deletes, moves, reverts and MCP enablement keep their own
 * consent; a git push / PR create and a non-read-only MCP tool arrive here
 * forced (`publishOwedAsk`), so no mode answers them.
 */
export function standingConsentAllows(
  input: PermissionAskPreflightInput,
  facts: StandingConsentFacts
): boolean {
  const { command, executesShellCommand, isStdinDelivery, flagged, escalate } = facts;
  const opensSandbox = input.opensFolders === true || input.asksForPackages === true;
  if (opensSandbox && !modeOpensSandbox(input)) return false;
  const heldAsk = flagged || approvalModeHoldsShellAsk(input);
  if (input.osSandboxActive && executesShellCommand && !heldAsk) return true;
  if (input.shellAutoApprove && (executesShellCommand || isStdinDelivery) && !heldAsk) return true;
  if (command && allowlistCovers(input, command, facts.startDirectory)) return true;
  const reach = grantedReach(input, facts.startDirectory);
  if (
    command &&
    executesShellCommand &&
    !flagged &&
    !escalate &&
    isReadOnlyWithinRoots(command, reach.roots, reach.startDirectory)
  ) {
    return true;
  }
  return approvalModeAutoAllows(input.approvalMode ?? DEFAULT_APPROVAL_MODE, {
    executesShellCommand,
    isStdinDelivery,
    flagged,
    escalate,
    osSandboxActive: input.osSandboxActive
  });
}

const NO_SAFETY_FINDING: ShellSafetyVerdict = {
  level: "none",
  scope: "unknown",
  matched: "",
  reason: ""
};

/**
 * What the ask is judged on. A removal of what this session itself created is
 * not flagged — unless the call is the user's own decision (escalate, forced).
 */
export function askSafetyVerdict(
  input: PermissionAskPreflightInput,
  call: {
    command: string;
    stdinInput: string;
    executesShellCommand: boolean;
    escalate: boolean;
    /** The directory the command starts in, when the call names one. */
    workingDirectory?: string | undefined;
  }
): ShellSafetyVerdict {
  const { command, stdinInput } = call;
  const classified = command
    ? classifyShellSafety(command, input.workspaceRoot, {
        ...input.shellReach,
        workingDirectory: call.workingDirectory,
        scratchFolder: input.ownScratchFolder
      })
    : stdinInput
      ? classifyShellStdinSafety(stdinInput, input.workspaceRoot)
      : NO_SAFETY_FINDING;
  const ownRemoval =
    call.executesShellCommand &&
    !call.escalate &&
    input.forced !== true &&
    classified.level === "destructive" &&
    removesOnlySessionOwned(command, input, input.workspaceRoot);
  return ownRemoval ? NO_SAFETY_FINDING : classified;
}
