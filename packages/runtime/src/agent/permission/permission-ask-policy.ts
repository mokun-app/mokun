/**
 * Deterministic permission-ask preflight — runtime owner for shell safety /
 * allowlist / auto-approve ordering.
 *
 * CLI keeps only pending-dialog lifecycle and client transport. Headless and
 * GUI must share this verdict model.
 */

import { shellCommitOwesQuestion } from "./permission-commit-ask.js";
import { pushIsAllowed } from "./permission-push-ask.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type {
  PermissionAskHostContext,
  PermissionAskPreflight,
  PermissionAskPreflightInput
} from "./permission-ask-types.js";
import { findConsentBearingWrite } from "../policy/path-boundary-policy.js";
import { shellStartDirectory } from "../../permissions/session-shell-escalation.js";
import { gitGrantCovers } from "../../permissions/session-shell-rules.js";
import { classifyWorkspaceShellFileAccess } from "../../tools/shell/shell-file-access.js";
import { resolveShellTaskHandlerName } from "../../tools/shell/shell-task-actions.js";
import { isRunningTaskUnsandboxed } from "../../tools/shell/shell-task-registry.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import {
  browserHostRememberRule,
  isAllowedSiteCall,
  isOwnPageBrowserCall
} from "./permission-browser-ask.js";
import { privateNavigationHostsOf } from "../../tools/approval/private-navigation.js";
import { buildAskVerdict, consentWriteAsk } from "./permission-ask-dialog.js";
import {
  askSafetyVerdict,
  sessionAllowsEscalation,
  allowlistCovers,
  standingConsentAllows
} from "./permission-ask-standing-consent.js";
import {
  isPermanentlyAllowable,
  isShellSafetyFlagged,
  shellSafetyWarningPhrase,
  type ShellSafetyVerdict
} from "../../tools/shell/shell-safety-policy.js";

export type {
  PermissionAskHostContext,
  PermissionAskPreflight,
  PermissionAskPreflightInput,
  PermissionAskPrompt,
  PermissionRememberRule
} from "./permission-ask-types.js";

/** Shell management tools that never execute a new command. */
export const AUTO_APPROVE_SHELL_CONTROL_TOOLS = new Set([
  "shell_read",
  "shell_wait",
  "shell_kill",
  "shell_list"
]);

export { browserHostRememberRule };

/** The host context with the chat's shell reach: the working folder as start directory, every granted write folder as a write root. */
export function withShellReach(
  host: PermissionAskHostContext,
  workingFolders: readonly string[] = [],
  writeRoots: readonly string[] = []
): PermissionAskHostContext {
  const roots = [...workingFolders, ...writeRoots];
  if (roots.length === 0) return host;
  return { ...host, shellReach: { startDirectory: workingFolders[0], writeRoots: roots } };
}

/** What the call's tool name and arguments say it does, before any safety judgment. */
interface CallShape {
  effectiveToolName: string | undefined;
  policyToolName: string;
  command: string;
  executesShellCommand: boolean;
  isStdinDelivery: boolean;
  stdinInput: string;
  escalate: boolean;
  workingDirectory: string | undefined;
}

function callShapeOf(toolName: string, parsedArgs: Record<string, unknown>): CallShape {
  const effectiveToolName =
    toolName === "shell_task" ? resolveShellTaskHandlerName(parsedArgs.action) : toolName;
  // Other command-bearing tools keep the shared safety classification. The
  // canonical shell_task frontdoor is the exception: only shell_exec/start
  // execute its command field, and shell_task currently has no such actions.
  const command =
    toolName !== "shell_task" && typeof parsedArgs.command === "string"
      ? parsedArgs.command.trim()
      : "";
  // shell_task only delegates task control actions; it can never smuggle a
  // shell command through the canonical frontdoor.
  const policyToolName = effectiveToolName ?? toolName;
  const executesShellCommand = policyToolName === "shell_exec" || policyToolName === "shell_start";
  // Stdin to a running task is executed by whatever reads it (often a shell),
  // so its payload gets the same classification as a command.
  const isStdinDelivery = policyToolName === "shell_stdin";
  return {
    effectiveToolName,
    policyToolName,
    command,
    executesShellCommand,
    isStdinDelivery,
    stdinInput: isStdinDelivery && typeof parsedArgs.input === "string" ? parsedArgs.input : "",
    escalate: executesShellCommand && parsedArgs.escalate === true,
    workingDirectory:
      typeof parsedArgs.working_directory === "string" ? parsedArgs.working_directory : undefined
  };
}

/** A malformed shell call is denied; a shell control call never asks. */
function shapeVerdict(
  toolName: string,
  shape: CallShape,
  forced: boolean
): PermissionAskPreflight | undefined {
  const malformed =
    (toolName === "shell_task" && !shape.effectiveToolName) ||
    ((toolName === "shell_exec" || toolName === "shell_start") && !shape.command);
  if (malformed) {
    return { kind: "deny", resolution: { allowed: false, code: "malformed_shell_call" } };
  }
  const { effectiveToolName } = shape;
  return !forced && effectiveToolName && AUTO_APPROVE_SHELL_CONTROL_TOOLS.has(effectiveToolName)
    ? { kind: "allow" }
    : undefined;
}

/** What the safety classification of one call settled. */
interface CallSafety {
  safety: ShellSafetyVerdict;
  flagged: boolean;
  /** The verdict without the wish to leave the sandbox. */
  safetyFlagged: boolean;
  uncontainedStdin: boolean;
  workspaceFileAccess: ReturnType<typeof classifyWorkspaceShellFileAccess> | null;
}

/** Classify BEFORE any auto-approval path. */
function classifyCallSafety(
  input: PermissionAskPreflightInput,
  parsedArgs: Record<string, unknown>,
  shape: CallShape,
  forced: boolean
): CallSafety {
  const { command, executesShellCommand, isStdinDelivery, escalate } = shape;
  const uncontainedStdin =
    isStdinDelivery &&
    input.osSandboxActive &&
    (input.stdinTargetUnsandboxed ?? isRunningTaskUnsandboxed)(
      input.workspaceRoot,
      asScalarString(parsedArgs.task_id).trim()
    );
  const safety = askSafetyVerdict(input, shape);
  // Stdin lands in an already-running process whose containment is unknown
  // (it may have been started with escalate): never relax its payload
  // classification for the OS sandbox.
  const safetyFlagged = isShellSafetyFlagged(
    safety,
    input.osSandboxActive && !forced && !isStdinDelivery && input.credentialWidened !== true
  );
  const flagged = safetyFlagged || escalate;
  // A credential file is already `flagged`; other reach limits are path rules,
  // which only workspace tools are judged against. Uncontained, under such a
  // rule, a shell read/search is asked and no standing consent answers it.
  const guardedRead = !input.osSandboxActive && input.pathRulesGuardReads === true;
  const workspaceFileAccess =
    executesShellCommand && command && !escalate && guardedRead
      ? classifyWorkspaceShellFileAccess(command, input.workspaceRoot)
      : null;
  return { safety, flagged, safetyFlagged, uncontainedStdin, workspaceFileAccess };
}

/**
 * Whether standing consent answers the call: the sandbox, auto-approve, the
 * allowlist, a session git, MCP or escalation grant. escalate=true is a one-shot
 * leave-sandbox, stdin to a task outside an active sandbox continues it, and a
 * forced ask is the user's own decision: no standing-consent path answers them,
 * nor a path-guarded shell read. A navigation to a device on the user's network
 * is asked in every mode.
 */
function standingAllows(
  input: PermissionAskPreflightInput,
  parsedArgs: Record<string, unknown>,
  shape: CallShape,
  call: CallSafety & { forced: boolean; privateHosts: readonly string[] }
): boolean {
  const { command, executesShellCommand, isStdinDelivery, escalate } = shape;
  const { forced, flagged, safety } = call;
  if (command && input.refusedBefore?.(command)) return false;
  const startDirectory = shellStartDirectory(
    input.workspaceRoot,
    input.shellReach?.startDirectory,
    parsedArgs
  );
  if (
    executesShellCommand &&
    shellCommitOwesQuestion(input, command, startDirectory) &&
    !allowlistCovers(input, command, startDirectory)
  ) {
    return false;
  }
  const answerable =
    !forced &&
    !escalate &&
    !call.uncontainedStdin &&
    !call.workspaceFileAccess &&
    !call.privateHosts.length;
  if (
    answerable &&
    standingConsentAllows(input, {
      command,
      executesShellCommand,
      isStdinDelivery,
      flagged,
      escalate,
      startDirectory
    })
  ) {
    return true;
  }
  if (!forced && gitGrantCovers(input.sessionGitGrants, input.toolName, parsedArgs)) return true;
  if (
    !forced &&
    pushIsAllowed(input.toolName, parsedArgs, input.workspaceRoot, input.pullRequestPush)
  )
    return true;
  if (!forced && input.sessionMcpGrants?.includes(input.toolName)) return true;
  if (answerable && isAllowedSiteCall(input, parsedArgs)) return true;
  // A grant covers a prefix, not what a later command does with it: a flagged
  // command under the same prefix (`curl -d @.env`) still asks.
  return (
    escalate &&
    !forced &&
    isPermanentlyAllowable(safety) &&
    sessionAllowsEscalation(input, command, parsedArgs)
  );
}

/**
 * Classify BEFORE any auto-approval path. Destructive / credential-touching
 * commands can never be waved through — not by the allowlist and not by
 * shellAutoApprove.
 */
export function resolvePermissionAskPreflight(
  input: PermissionAskPreflightInput
): PermissionAskPreflight {
  const toolName = input.toolName;
  const parsedArgs = parseNormalizedToolArguments(input.toolArgumentsJson ?? "", {
    toolName
  });
  // Consent-bearing configs (project hooks) always reach the user: no
  // auto-approval, allowlist, or remembered folder answers for them.
  const consentWrite = findConsentBearingWrite({
    toolName,
    args: parsedArgs,
    workspaceRoot: input.workspaceRoot
  });
  if (consentWrite) return consentWriteAsk(toolName, consentWrite, parsedArgs);
  // The app this conversation is building (its own running dev server, or its
  // file in the workspace): looking, clicking and typing there is testing, not
  // acting on the world (a navigation away from it is judged by its target page).
  const forced = input.forced === true;
  if (!forced && isOwnPageBrowserCall(input, parsedArgs)) return { kind: "allow" };
  const shape = callShapeOf(toolName, parsedArgs);
  const early = shapeVerdict(toolName, shape, forced);
  if (early) return early;
  // Handler already fail-closes on workspace escape; prompting for every
  // in-workspace download (fonts, images, zips) is the same class as asking
  // for web_fetch. Out-of-workspace paths never execute.
  if (!forced && toolName === "download_file") return { kind: "allow" };

  const classified = classifyCallSafety(input, parsedArgs, shape, forced);
  const privateHosts = privateNavigationHostsOf(
    toolName,
    input.toolArgumentsJson,
    input.browserPage?.url,
    input.workspaceRoot
  );
  if (standingAllows(input, parsedArgs, shape, { ...classified, forced, privateHosts })) {
    return { kind: "allow" };
  }
  return buildAskVerdict(input, {
    toolName,
    policyToolName: shape.policyToolName,
    parsedArgs,
    command: shape.command,
    forced,
    escalate: shape.escalate,
    safety: classified.safety,
    flagged: classified.flagged,
    safetyFlagged: classified.safetyFlagged,
    workspaceFileAccess: classified.workspaceFileAccess,
    privateHosts,
    safetyWarningPhrase: shellSafetyWarningPhrase(classified.safety)
  });
}
