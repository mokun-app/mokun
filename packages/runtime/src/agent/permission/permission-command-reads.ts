/**
 * The question a sandboxed command raises by naming one of the user's folders
 * the shell cannot read (`sandbox/user-folder-reads.ts`): the same question an
 * outside read of a file tool asks. A plain yes opens the path for that run,
 * "always" remembers the folder for the project's reads, a no closes it.
 */

import { shellStartDirectory } from "../../permissions/session-shell-escalation.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { closedPathsNamedBy, userFolderReadRules } from "../../sandbox/user-folder-reads.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { PathBoundaryVerdict } from "../policy/path-boundary-policy.js";
import { outsideReadVerdict } from "../policy/path-boundary-read.js";
import type { PermissionAskHostContext } from "./permission-ask-types.js";
import { sandboxedCommandOf } from "./permission-network-offer.js";
import type { OpenedSandbox } from "./permission-user-ask.js";

/** The boundary ask of a command that stays in the sandbox; undefined when it names nothing closed. */
export function commandReadBoundary(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined,
  openRoots: readonly string[]
): PathBoundaryVerdict | undefined {
  const command = sandboxedCommandOf(toolCall);
  if (!command || !workspaceRoot || host?.osSandboxActive !== true) return undefined;
  const toolName = toolCall.function.name;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName });
  const closure = userFolderReadRules({ workspaceRoot, openedReads: [...openRoots] });
  const start = shellStartDirectory(workspaceRoot, host.shellReach?.startDirectory, args);
  const named = closedPathsNamedBy(command, closure, start);
  return named.length > 0
    ? { ...outsideReadVerdict(named, toolName), opensForCommand: true }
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
