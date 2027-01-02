/**
 * What a shell result says when the OS sandbox or the registry proxy stood in
 * the way: the escalate guidance, the refused hosts, and the denial noted on the
 * chat's widening state.
 */

import {
  deniedResourceOf,
  showsSandboxDenial,
  storePlaceholderNote
} from "../../sandbox/denial-signatures.js";
import { asksRemoteSignedIn } from "../../sandbox/shell/git-segment.js";
import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { sandboxEscalateHint } from "../../sandbox/escalate-guidance.js";
import { sandboxDenialFacts } from "../../sandbox/denial-targets.js";
import { refusedHostsHint } from "../../sandbox/escalate-guidance.js";
import { unreadableUserPath } from "../../sandbox/user-folder-reads.js";
import { inSandboxSwitchNote } from "../../sandbox/in-sandbox-switches.js";
import { processViewNote } from "../../sandbox/process-view-note.js";
import type {
  ReadOnlyDocument,
  SandboxWidening,
  SandboxWideningScope,
  ShellContainment
} from "../../sandbox/types.js";
import { takeProxyRefusals } from "../../sandbox/registry-proxy-grants.js";
import { proxyRefusedSince } from "../../sandbox/registry-proxy-grants.js";
import type { ShellTask } from "./shell-task-types.js";

/** The spawn was sandboxed and failed — enough to suspect a denial the adapter words its own way. */
export interface SandboxHintContext {
  /** How the spawn plan wrapped this command (`ShellTask.containment`). */
  containment: ShellContainment;
  /** The command failed; a run that did not fail is told only which hosts the proxy refused it. */
  failed: boolean;
  /** The command line; names a program whose service the profile withholds. */
  command?: string;
  /** Where the command ran; relative paths in its denial lines resolve against it. */
  cwd?: string;
  /** Tools this run offers: the escalate hint steers a denied fetch to them, and names no other. */
  offeredTools?: ReadonlySet<string>;
  /** The chat's widenings the spawn ran under: a denial it shows is noted there. */
  widening?: SandboxWideningScope;
  /** Project documents the spawn kept read-only; a denial naming one says so. */
  readOnlyDocuments?: readonly ReadOnlyDocument[];
  /** When the command started (ms since epoch): a proxy refusal since then is its denial. */
  startedAt?: number;
}

/** The one place a task becomes a hint context: only a sandboxed spawn has one. */
export function sandboxHintContextFor(
  task: Pick<ShellTask, "containment" | "command"> &
    Partial<Pick<ShellTask, "cwd" | "widening" | "readOnlyDocuments" | "startedAt">>,
  failed: boolean,
  offeredTools?: ReadonlySet<string>
): SandboxHintContext | undefined {
  return task.containment
    ? {
        containment: task.containment,
        failed,
        command: task.command,
        ...(task.cwd ? { cwd: task.cwd } : {}),
        ...(task.widening ? { widening: task.widening } : {}),
        ...(task.readOnlyDocuments ? { readOnlyDocuments: task.readOnlyDocuments } : {}),
        ...(task.startedAt !== undefined ? { startedAt: task.startedAt } : {}),
        ...(offeredTools ? { offeredTools } : {})
      }
    : undefined;
}

/**
 * What a denial named, handed to the chat's widening state so the next escalate
 * ask can offer it. A failed command is the only evidence: the proxy's refusals
 * are read once a denial shows, and only an offline containment has any.
 */
function noteSandboxDenial(
  context: SandboxHintContext | undefined,
  output: string
): SandboxWidening | undefined {
  const scope = context?.widening;
  if (!context || !scope) return undefined;
  const facts = sandboxDenialFacts({
    output,
    cwd: context.cwd,
    roots: scope.roots,
    refusedHosts: context.containment.offline ? takeProxyRefusals(scope.store.hostToken()) : []
  });
  const signInClosed = deniedResourceOf(output) === "credential";
  scope.store.noteDenied(signInClosed ? { ...facts, signInClosed } : facts, context.command ?? "");
  return facts.credentialFiles.length > 0 || facts.hosts.length > 0 ? facts : undefined;
}

/**
 * A command that asked a remote and found the user's sign-in closed. A pipeline
 * or a list reports only its last command, so the failure may not show.
 */
function signInRefused(context: SandboxHintContext, output: string): boolean {
  return (
    deniedResourceOf(output) === "credential" &&
    expandShellCommandSegments(context.command ?? "").some(asksRemoteSignedIn)
  );
}

/** The registry proxy refused a host for this chat while the command ran: a network denial without any output. */
function refusedByProxyDuringRun(context: SandboxHintContext): boolean {
  const scope = context.widening;
  return (
    context.containment.offline === true &&
    scope !== undefined &&
    context.startedAt !== undefined &&
    proxyRefusedSince(scope.store.hostToken(), context.startedAt)
  );
}

/**
 * The hosts the proxy refused a command that did not fail: a pipeline reports
 * its last stage, so `curl … | head` exits 0 on a bare `403`. Said once per host
 * and chat — a tool's own background request (telemetry, an update check) is
 * refused on every run.
 */
function refusedHostsNote(context: SandboxHintContext): string {
  const scope = context.widening;
  if (!scope || !refusedByProxyDuringRun(context)) return "";
  const hosts = takeProxyRefusals(scope.store.hostToken()).filter(
    (host) => !scope.store.hostDenied(host)
  );
  if (hosts.length === 0) return "";
  scope.store.noteDenied({ credentialFiles: [], hosts }, context.command ?? "");
  return refusedHostsHint(hosts, context);
}

/**
 * The escalate guidance when a command that ran inside a containment failed and
 * its output shows a denial, else undefined-equivalent (the output unchanged).
 * `hintSource` is the full captured output when the caller only holds a slice
 * of it (a shell_read window).
 *
 * Both halves are required: the spawn fact (`context`, only a contained spawn
 * has one, and it says the command failed) and a denial shape from the owner
 * (`showsSandboxDenial`) or a proxy refusal while it ran (silent clients such
 * as `curl -s` print nothing to match). Without containment (escalated,
 * unsandboxed) a "not permitted" is the program's own error and escalating
 * cannot help; a silent failure (`which`, `cmp -s`) and a killed task are never
 * blamed on the sandbox, and a run that did not fail is told only the hosts the
 * proxy refused it (`refusedHostsNote`) and a closed sign-in (`signInRefused`). The unified log carries no
 * violation record for a `sandbox-exec -p` profile (measured), so there is no
 * denial feed to read.
 */
export function appendOsSandboxHint(
  output: string,
  hintSource = output,
  context?: SandboxHintContext
): string {
  if (!context) return output;
  // A program that hangs in the sandbox prints no denial to match: its note
  // rides on every result of the command, a running or killed one included.
  const hangNote = inSandboxSwitchNote(context.containment.helper, context.command);
  if (hangNote && !output.includes(hangNote)) return `${output.trimEnd()}\n\n${hangNote}`;
  const viewNote = processViewNote(context.containment.helper, context.command);
  if (context.failed !== true && !signInRefused(context, hintSource)) {
    const note = [refusedHostsNote(context), viewNote].filter(Boolean).join("\n\n");
    return note ? `${output.trimEnd()}\n\n${note}` : output;
  }
  const placeholder = storePlaceholderNote(hintSource);
  if (placeholder && !showsSandboxDenial(context.containment, hintSource)) {
    return output.includes(placeholder) ? output : `${output.trimEnd()}\n\n${placeholder}`;
  }
  const unreadablePath = unreadableUserPath(
    hintSource,
    context.cwd,
    context.containment.userFolders
  );
  if (
    !unreadablePath &&
    !showsSandboxDenial(context.containment, hintSource) &&
    !refusedByProxyDuringRun(context)
  )
    return viewNote ? `${output.trimEnd()}\n\n${viewNote}` : output;
  const facts = noteSandboxDenial(context, hintSource);
  const hint = sandboxEscalateHint(context.containment.helper, {
    ...context,
    ...(context.containment.pinnedSocketPaths
      ? { pinnedSocketPaths: context.containment.pinnedSocketPaths }
      : {}),
    output: hintSource,
    ...(unreadablePath ? { unreadablePath } : {}),
    ...(facts ? { facts } : {})
  });
  if (output.includes(hint)) return output;
  return `${output.trimEnd()}\n\n${hint}`;
}
