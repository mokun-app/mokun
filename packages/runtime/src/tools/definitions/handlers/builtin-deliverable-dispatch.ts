import { toolImageDeps } from "../../tool-result-vision.js";
import {
  describeShellPathChanges,
  shellSkillStateDir,
  wrapShellCommandForActiveSkills
} from "../../../skills/skill-shell-cwd.js";
import {
  runsSkillScript,
  withoutUnattestedRecoveryBlock
} from "../../../skills/skill-build-recovery.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import type { BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import type { HandlerWriteContext } from "./tool-write-context.js";
import { handleArtifactTool } from "./artifact-tool-handlers.js";
import { skillGrantRoots } from "../../../utils/skill-grant-roots.js";
import { readableSkillsOf, type BuiltinCallScope } from "./builtin-control-dispatch.js";
import { handleBootstrapStackToolCall } from "./bootstrap-stack-tool-handlers.js";
import { handleDocumentTool } from "./document-tool-handlers.js";
import { handleGitTool } from "./git-tool-handlers.js";
import { handleInlineWidgetTool } from "./inline-widget-handlers.js";
import { handleNotebookTool } from "./notebook-tool-handlers.js";
import { handleProjectMapToolCall } from "./project-map-tool-handlers.js";
import { handleWorkspaceScanTool } from "./scan-tool-handlers.js";
import { handleShellTool, resolveShellStartOptions } from "./shell-tool-handlers.js";
import { handleSpreadsheetTool } from "./spreadsheet-tool-handlers.js";
import { handleWorkplanToolCall } from "./workplan-tool-handlers.js";
import { handleWorkspaceRemoveTool } from "./workspace-remove-tool-handlers.js";
import { handleWorkspaceWriteTool } from "./workspace-write-tool-handlers.js";

/**
 * Deliverable writers checkpoint through the plane's sink: a refused
 * pre-image stops the write instead of being ignored.
 */
export function deliverableCheckpointOf(
  deps: Pick<BuiltinToolExecutorDeps, "checkpointManager">,
  writeContext: HandlerWriteContext
): { checkpointManager?: HandlerWriteContext["deliverableSink"] } {
  return deps.checkpointManager ? { checkpointManager: writeContext.deliverableSink } : {};
}

/** Verification scans, project map / workplan / stack bootstrap, inline widgets and artifacts. */
export async function dispatchScanAndArtifactTools(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "attachImageFromPath"
    | "browserPane"
    | "checkpointManager"
    | "designMediumEntry"
    | "getScanSession"
    | "getWarmTurnSurface"
    | "sessionId"
  >,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, grants, readOnlyRoots, writeContext } = scope;
  const { sessionId } = deps;
  const scanSession = deps.getScanSession?.();
  const visionDeps = toolImageDeps(deps, sessionId);
  const scanResult = await handleWorkspaceScanTool(name, workspaceRoot, args, {
    grants,
    ...(deps.browserPane ? { browserPane: deps.browserPane } : {}),
    ...visionDeps,
    ...scanSession
  });
  if (scanResult !== null) return scanResult;

  const projectMapResult = await handleProjectMapToolCall(name, workspaceRoot, args);
  if (projectMapResult !== null) return projectMapResult;

  const workplanResult = await handleWorkplanToolCall(name, workspaceRoot, args, sessionId ?? "");
  if (workplanResult !== null) return workplanResult;

  const bootstrapResult = await handleBootstrapStackToolCall(name, workspaceRoot, args, {
    beforeWrite: writeContext.beforeWrite
  });
  if (bootstrapResult !== null) return bootstrapResult;

  const inlineResult = handleInlineWidgetTool(name, args);
  if (inlineResult !== null) return inlineResult;

  return handleArtifactTool(name, workspaceRoot, args, {
    readOnlyRoots,
    grants,
    ...(sessionId ? { sessionId } : {}),
    ...(deps.designMediumEntry ? { designMediumEntry: deps.designMediumEntry } : {}),
    film: visionDeps,
    ...deliverableCheckpointOf(deps, writeContext)
  });
}

/** The cwd comes from the same resolver the shell starts with, so wrapper and shell agree. */
function shellWrapOptions(
  workspaceRoot: string,
  args: Record<string, unknown>,
  grants: BuiltinCallScope["grants"]
): { cwd: string; explicitCwd: boolean } {
  const start = resolveShellStartOptions(workspaceRoot, args, grants);
  return {
    cwd: ("options" in start ? start.options.cwd : undefined) ?? workspaceRoot,
    explicitCwd: typeof args.working_directory === "string" && args.working_directory.trim() !== ""
  };
}

/** A started task is a JSON handle; a settled foreground run is plain text, so the note is a trailing line. */
export function withShellPathNote(result: string, note: string): string {
  try {
    const parsed: unknown = JSON.parse(result);
    if (
      isRecord(parsed) &&
      typeof parsed.success === "boolean" &&
      typeof parsed.task_id === "string"
    ) {
      return JSON.stringify({ ...parsed, path_note: note });
    }
  } catch (error) {
    noteSuppressedError("builtin-deliverable-dispatch.withShellPathNote", error, "probe");
  }
  return `${result}\n${note}`;
}

type ShellDispatchDeps = Pick<
  BuiltinToolExecutorDeps,
  "getActiveSkillPaths" | "getReadableSkillPaths" | "sandboxWidening"
>;

/**
 * Shell tools: a command is wrapped for the active skills before it starts, and
 * its result names the paths that wrapping changed. A recovery block stays only
 * on a command that ran a skill's script.
 */
async function dispatchShellTool(
  name: string,
  args: Record<string, unknown>,
  deps: ShellDispatchDeps,
  scope: BuiltinCallScope,
  offeredTools: string[] | undefined
): Promise<string | null> {
  const { workspaceRoot, grants, deliverableScope } = scope;
  const activeSkills = deps.getActiveSkillPaths?.() ?? [];
  const wrap =
    name.startsWith("shell_") && typeof args.command === "string"
      ? wrapShellCommandForActiveSkills(
          args.command,
          activeSkills,
          workspaceRoot,
          deliverableScope,
          shellWrapOptions(workspaceRoot, args, grants)
        )
      : null;
  const shellArgs = wrap ? { ...args, command: wrap.command } : args;
  const skillStateDir = wrap && workspaceRoot ? shellSkillStateDir(activeSkills) : undefined;
  const shellResult = await handleShellTool(name, workspaceRoot, shellArgs, {
    ...(offeredTools ? { offeredTools: new Set(offeredTools) } : {}),
    ...(skillStateDir ? { skillStateDir } : {}),
    ...(wrap?.envPrefix ? { envPrefix: wrap.envPrefix } : {}),
    ...(deps.sandboxWidening ? { sandboxWidening: deps.sandboxWidening } : {}),
    skillReadRoots: skillGrantRoots(readableSkillsOf(deps)),
    grants
  });
  if (shellResult === null) return null;
  const note = wrap ? describeShellPathChanges(wrap.changes) : null;
  const attested =
    wrap !== null &&
    (runsSkillScript(args.command as string, activeSkills) ||
      runsSkillScript(wrap.command, activeSkills));
  const output = attested ? shellResult : withoutUnattestedRecoveryBlock(shellResult);
  return note ? withShellPathNote(output, note) : output;
}

/** Office documents, spreadsheets, shell, workspace writes / removals, notebooks and git. */
export async function dispatchOfficeShellWriteTools(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "checkpointManager"
    | "getActiveSkillPaths"
    | "getReadableSkillPaths"
    | "getWarmTurnSurface"
    | "sandboxWidening"
    | "sessionId"
    | "skillOwnsOutput"
  >,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, grants, readOnlyRoots, workingFolder, deliverableScope, writeContext } =
    scope;
  const { sessionId } = deps;
  const documentResult = await handleDocumentTool(name, workspaceRoot, args, {
    grants,
    ...deliverableCheckpointOf(deps, writeContext)
  });
  if (documentResult !== null) return documentResult;

  const spreadsheetResult = await handleSpreadsheetTool(name, workspaceRoot, args, {
    grants,
    ...deliverableCheckpointOf(deps, writeContext)
  });
  if (spreadsheetResult !== null) return spreadsheetResult;

  const offeredTools = deps.getWarmTurnSurface?.()?.tools?.map((tool) => tool.function.name);
  const shellResult = await dispatchShellTool(name, args, deps, scope, offeredTools);
  if (shellResult !== null) return shellResult;

  const writeResult = await handleWorkspaceWriteTool(name, args, {
    ...(offeredTools ? { offeredTools: new Set(offeredTools) } : {}),
    workspaceRoot,
    readOnlyRoots,
    workingFolder,
    grants,
    deliverableScope,
    skillOwnsOutput: deps.skillOwnsOutput === true,
    ...(sessionId ? { sessionId } : {})
  });
  if (writeResult !== null) return writeResult;

  const notebookResult = await handleNotebookTool(name, args, {
    workspaceRoot,
    readOnlyRoots,
    workingFolder,
    grants,
    deliverableScope,
    ...(sessionId ? { sessionId } : {})
  });
  if (notebookResult !== null) return notebookResult;

  const removeResult = await handleWorkspaceRemoveTool(name, args, {
    workspaceRoot,
    ...(sessionId ? { sessionId } : {}),
    readOnlyRoots,
    workingFolder,
    grants,
    deliverableScope,
    writes: writeContext
  });
  if (removeResult !== null) return removeResult;

  return handleGitTool(name, workspaceRoot, args);
}
