/**
 * What an escalation of a shell call does under a chat's grants: which grant
 * covers it, the answer an ask offers, the run inside the sandbox instead, and
 * what the model is told about it.
 */
import path from "node:path";
import { escalationOperationOf } from "../tools/shell/shell-escalation-operations.js";
import { SIMULATOR_OPERATION } from "../tools/shell/shell-simulator-script.js";
import { classifyShellSafety, isPermanentlyAllowable } from "../tools/shell/shell-safety-policy.js";
import { isShellCommandAllowed } from "../tools/shell/shell-allowlist-policy.js";
import { isBlanketSafeCommandBase } from "../tools/shell/shell-read-only.js";
import type { SandboxWidening } from "../sandbox/types.js";
import { type SessionShellRule, wideningRule, sessionShellRule } from "./session-shell-rules.js";
import { suggestShellEscalationGrants } from "../tools/shell/shell-allow-prefix-policy.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { PACKAGE_DOWNLOADS } from "../sandbox/network-policy.js";
import { shellSandboxSettingsAreClosed } from "../sandbox/sandbox-platform.js";
import type { SessionShellGrants } from "./session-shell-grants.js";

/**
 * Whether the chat's escalation grants cover `command`. A grant is the exact
 * command the user approved, the bare name of an inert tool
 * (`suggestShellEscalationGrants`), or a reviewed operation
 * (`escalationOperationOf`: `git fetch`, `docker compose up`, builds for the iOS simulator).
 * The exact one covers only that command, word for word, so a flag or operand
 * added later (`--upload-pack=...`) asks again; an operation covers the
 * wordings its table lists; an inert base covers what follows it. The allowlist matcher
 * still refuses what no allowance may cover (a flagged command, a file
 * redirect, nested execution).
 */
export function escalationGrantCovers(
  command: string,
  granted: readonly string[],
  workspaceRoot: string,
  cwd?: string
): boolean {
  const asked = command.trim();
  const operation = escalationOperationOf(asked, workspaceRoot, cwd);
  // An operation grant covers this wording of it; the matcher's refusals still apply.
  if (operation !== undefined && granted.some((grant) => grant.trim() === operation)) {
    // The matcher refuses every script that writes a log; this reader knows each of its commands.
    if (operation === SIMULATOR_OPERATION) {
      return isPermanentlyAllowable(classifyShellSafety(command, workspaceRoot));
    }
    return isShellCommandAllowed(command, [asked], workspaceRoot);
  }
  const covering = granted.filter(
    (grant) => grant.trim() === asked || isBlanketSafeCommandBase(grant.trim().toLowerCase())
  );
  return covering.length > 0 && isShellCommandAllowed(command, covering, workspaceRoot);
}

/**
 * The chat-scoped answer an escalation ask offers for a command that is neither
 * destructive nor a secret class (those are asked every time): the widening its
 * denials named (the sandbox stays on), else the operation the command is, else
 * the exact-command grant.
 */
export function sessionEscalationRule(
  command: string,
  pending?: SandboxWidening,
  workspaceRoot?: string,
  cwd?: string
): SessionShellRule | undefined {
  const widening = pending ? wideningRule(pending) : undefined;
  if (widening) return widening;
  const operation = escalationOperationOf(command, workspaceRoot, cwd);
  // The trailing mark tells the user the grant is for the operation, not this one wording.
  if (operation !== undefined) {
    return sessionShellRule([operation], `${operation} …`);
  }
  const grants = suggestShellEscalationGrants(command);
  // An answer that would leave this same line asking again is none.
  return workspaceRoot === undefined || escalationGrantCovers(command, grants, workspaceRoot, cwd)
    ? sessionShellRule(grants)
    : undefined;
}

/** The directory a shell call starts in: the chat's start folder, then the call's own `working_directory`. */
export function shellStartDirectory(
  workspaceRoot: string,
  startDirectory: string | undefined,
  args: Record<string, unknown>
): string {
  const own = typeof args.working_directory === "string" ? args.working_directory : ".";
  return path.resolve(startDirectory ?? workspaceRoot, own);
}

/** The call asks to leave the sandbox. */
export function callEscalates(call: ProviderToolCall): boolean {
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: call.function.name
  });
  return args.escalate === true;
}

/** The call with its leave-sandbox flag dropped: the user chose a widening over leaving. */
export function withoutEscalate(call: ProviderToolCall): ProviderToolCall {
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: call.function.name
  });
  const { escalate: _escalate, ...rest } = args;
  return { ...call, function: { ...call.function, arguments: JSON.stringify(rest) } };
}

/**
 * An `escalate=true` shell call the sandbox may already contain: the same call
 * without `escalate`. undefined = leave the call as it is. Two cases:
 *
 * - a widened chat, once per command since the widening last grew, unless
 *   the sandbox denied it in that time: a run that failed there for any other
 *   reason must not turn every later escalate of it into another silent run;
 * - a foreground command whose programs the sandbox has not stopped in this
 *   chat, once per program. A model escalates from habit or because a memory
 *   told it to; asking then names nothing and leaves the sandbox for something
 *   that may not need it. The one run inside either succeeds, or its denial
 *   says what the next ask is about (a credential file, a host).
 *
 * `needsToLeave`: the command cannot work inside, so a run there only fails.
 */
export function downgradedEscalation(
  call: ProviderToolCall,
  grants: SessionShellGrants,
  host: { osSandboxActive: boolean } | undefined,
  needsToLeave = false
): ProviderToolCall | undefined {
  if (host?.osSandboxActive !== true || needsToLeave) return undefined;
  if (call.function.name !== "shell_exec" && call.function.name !== "shell_start") return undefined;
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: call.function.name
  });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (args.escalate !== true || !command) return undefined;
  if (grants.widened() && grants.claimWidenedRun(command)) return withoutEscalate(call);
  return call.function.name === "shell_exec" && grants.claimSandboxFirst(command)
    ? withoutEscalate(call)
    : undefined;
}

/** The registries send nothing the user did not ask for: a chat that may download is closed otherwise. */
function onlyDownloadsOpened({ credentialFiles, hosts }: SandboxWidening): boolean {
  return credentialFiles.length === 0 && hosts.every((host) => host === PACKAGE_DOWNLOADS);
}

/**
 * The chat's shell runs in the closed OS sandbox: active, its settings closed,
 * the user opened it to nothing but package downloads, and it may write no folder beyond the workspace.
 */
export function chatShellSandboxClosed(
  grants: SessionShellGrants,
  host:
    | { osSandboxActive: boolean; shellReach?: { writeRoots?: readonly string[] | undefined } }
    | undefined
): boolean {
  return (
    host?.osSandboxActive === true &&
    shellSandboxSettingsAreClosed() &&
    onlyDownloadsOpened(grants.granted()) &&
    (host.shellReach?.writeRoots?.length ?? 0) === 0
  );
}

/**
 * What the data-flow check of a shell call is told: whether the chat's sandbox
 * is closed, whether it is active with its network closed (it may hold
 * widenings, which open files and the user's hosts, never the network), and
 * which local origins the chat's own servers listen on.
 */
export function chatShellSandboxFacts(
  grants: SessionShellGrants,
  host:
    | (NonNullable<Parameters<typeof chatShellSandboxClosed>[1]> & {
        devServerOrigins?: readonly string[];
      })
    | undefined
): {
  shellSandboxClosed: boolean;
  shellNetworkClosed: boolean;
  ownServerOrigins?: readonly string[];
} {
  return {
    ...(host?.devServerOrigins ? { ownServerOrigins: host.devServerOrigins } : {}),
    shellSandboxClosed: chatShellSandboxClosed(grants, host),
    shellNetworkClosed: host?.osSandboxActive === true && shellSandboxSettingsAreClosed()
  };
}

/**
 * The result with the line that tells the model its escalated command ran
 * inside the sandbox: under the chat's widening, so it stops escalating; with
 * something opened for this run alone, so it does not count on it later; or as
 * the one first run there, so it knows what a retry with `escalate` means.
 */
export function widenedRunNote(
  result: string,
  grants: SessionShellGrants,
  openedOnce?: string
): string {
  // A structured result (a command still running in the background) stays parseable.
  if (result.trimStart().startsWith("{")) return result;
  if (openedOnce !== undefined) {
    return `${result}\nRan inside the sandbox; the user opened ${openedOnce} for this run only. Another command that needs it: send it with escalate=true and the user is asked again.`;
  }
  if (!grants.widened()) {
    return `${result}\nRan inside the sandbox first: it had not stopped this program in this chat. If this result shows a denial or is missing what only the host has (credentials, sign-ins, other folders, the network), send the command again with escalate=true; the user is asked then.`;
  }
  const label = wideningRule(grants.granted())?.label ?? "";
  return `${result}\nRan inside the sandbox with this project's grants (${label}); commands that need only these run without escalate=true. A denial for anything else (another folder, device, process list or host) is not covered by them: send the command again with escalate=true and the user is asked.`;
}
