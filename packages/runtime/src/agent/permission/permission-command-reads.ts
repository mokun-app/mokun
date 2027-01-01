/**
 * The question a sandboxed command raises by naming one of the user's folders
 * the shell cannot read (`sandbox/user-folder-reads.ts`): the same question an
 * outside read of a file tool asks. A plain yes opens the path for that run,
 * "always" remembers the folder for the project's reads, a no closes it. A command
 * that changes such a folder gets no reading question: a yes to it could not let the
 * command run, which needs the question about leaving the sandbox.
 */

import {
  callEscalates,
  shellStartDirectory,
  withoutEscalate
} from "../../permissions/session-shell-escalation.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ReadClosure } from "../../sandbox/types.js";
import {
  changesClosedPath,
  closedPathsNamedBy,
  userFolderReadRules
} from "../../sandbox/user-folder-reads.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { PathBoundaryVerdict } from "../policy/path-boundary-policy.js";
import { outsideReadVerdict } from "../policy/path-boundary-read.js";
import type { PermissionAskHostContext } from "./permission-ask-types.js";
import { sandboxedCommandOf } from "./permission-network-offer.js";
import type { OpenedSandbox } from "./permission-user-ask.js";

/** A command that stays in the sandbox, where it starts and which of the user's folders are closed to it. */
function confinedCommand(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined,
  openRoots: readonly string[]
): { command: string; closure: ReadClosure; start: string } | undefined {
  const command = sandboxedCommandOf(toolCall);
  if (!command || !workspaceRoot || host?.osSandboxActive !== true) return undefined;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  return {
    command,
    closure: userFolderReadRules({ workspaceRoot, openedReads: [...openRoots] }),
    start: shellStartDirectory(workspaceRoot, host.shellReach?.startDirectory, args)
  };
}

/** An escalated command that changes a folder the sandbox keeps closed: a first run inside it can only fail. */
export function escalatesToChangeClosedPath(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined,
  openRoots: readonly string[]
): boolean {
  if (!callEscalates(toolCall)) return false;
  const confined = confinedCommand(withoutEscalate(toolCall), host, workspaceRoot, openRoots);
  return (
    confined !== undefined && changesClosedPath(confined.command, confined.closure, confined.start)
  );
}

/** The boundary ask of a command that stays in the sandbox; undefined when it names nothing closed. */
export function commandReadBoundary(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined,
  openRoots: readonly string[]
): PathBoundaryVerdict | undefined {
  const confined = confinedCommand(toolCall, host, workspaceRoot, openRoots);
  if (!confined) return undefined;
  const { command, closure, start } = confined;
  const named = closedPathsNamedBy(command, closure, start);
  return named.length > 0 && !changesClosedPath(command, closure, start)
    ? { ...outsideReadVerdict(named, toolCall.function.name), opensForCommand: true }
    : undefined;
}

/** The approved run's sandbox with the asked paths open; unchanged for any other approval. */
export function withOpenedReads(
  opened: OpenedSandbox | undefined,
  boundary: PathBoundaryVerdict | undefined,
  grants: SessionShellGrants
): OpenedSandbox | undefined {
  const reads = boundary?.opensForCommand ? boundary.readPaths : undefined;
  if (!reads) return opened;
  const store = opened?.once?.store ?? grants.forOneRun({ credentialFiles: [], hosts: [] });
  const label = [...(opened?.once ? [opened.once.label] : []), ...reads].join(", ");
  return { once: { store: { ...store, openedReads: () => reads }, label } };
}
