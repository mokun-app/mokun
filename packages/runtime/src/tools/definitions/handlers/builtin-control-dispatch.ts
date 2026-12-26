import path from "node:path";

import { navigationToolMention } from "../../tool-selectors.js";
import { toolImageDeps } from "../../tool-result-vision.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import type { BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { resolveWriteTarget } from "../../artifact/write-target.js";
import type { HandlerWriteContext } from "./tool-write-context.js";
import { handleCheckpointTool } from "./checkpoint-tool-handlers.js";
import { handleLspNavigationTool } from "./lsp-nav-tool-handlers.js";
import { handleMcpCapabilityTool } from "./mcp-capability-tool-handlers.js";
import { handleRunGoalTool } from "./run-goal-tool-handlers.js";
import {
  buildWorkspaceGrants,
  primaryWriteGrantPath,
  resolveGrantedReadRoots,
  resolveReadOnlySandboxRoots,
  resolveWorkspaceGrants
} from "../../sandbox-roots.js";
import { skillGrantRoots, type SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import { handleSessionMessageTool } from "./session-message-tool-handlers.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import { resolveSessionHandlerName } from "../../session-actions.js";
import { handleSkillLoaderTool } from "./skill-loader-tool-handlers.js";
import { handleUserInputTool } from "./user-input-tool-handlers.js";
import { handleWorkbenchTool } from "./workbench-tool-handlers.js";
import { handleAppStatusTool } from "./app-status-tool-handlers.js";
import { handleWorkspaceReadTool } from "./workspace-read-tool-handlers.js";

/** What every dispatch stage of one builtin call shares: one grant list and its projections. */
export interface BuiltinCallScope {
  workspaceRoot: string;
  grants: ReturnType<typeof resolveWorkspaceGrants>;
  workingFolder: ReturnType<typeof primaryWriteGrantPath>;
  readOnlyRoots: string[];
  deliverableScope: ChatDeliverableScope | null;
  /** Write plane hook for handler-owned writers (per-file pre-images). */
  writeContext: HandlerWriteContext;
}

/** One grant list per call; every consumer reads it or a projection of it (sandbox-roots.ts). */
export function createBuiltinCallScope(
  deps: Pick<
    BuiltinToolExecutorDeps,
    "chatDeliverableScope" | "grants" | "readOnlyRoots" | "workingFolder" | "workspaceRoot"
  >,
  writeContext: HandlerWriteContext
): BuiltinCallScope {
  const grants = resolveWorkspaceGrants(deps);
  return {
    workspaceRoot: deps.workspaceRoot,
    grants,
    workingFolder: primaryWriteGrantPath({ grants }),
    readOnlyRoots: resolveReadOnlySandboxRoots({ grants }),
    deliverableScope: deps.chatDeliverableScope ?? null,
    writeContext
  };
}

/**
 * How an empty exact-word search names the folder index's meaning search: the
 * offered tool from the live tool block; without one, chat keeps the legacy
 * tool and the code wire only offers the navigate frontdoor.
 */
function resolveMeaningSearchMention(
  deps: Pick<BuiltinToolExecutorDeps, "chatDeliverableScope" | "getWarmTurnSurface">
): string {
  const offered = deps.getWarmTurnSurface?.()?.tools?.map((tool) => tool.function.name);
  const registryToolNames =
    offered ?? (deps.chatDeliverableScope ? undefined : ["workspace_navigate"]);
  return navigationToolMention("knowledge", registryToolNames ? { registryToolNames } : {});
}

/** Skill, MCP, user-input, run-goal, session-message, workbench and checkpoint tools. */
export async function dispatchControlTools(
  name: string,
  args: Record<string, unknown>,
  deps: BuiltinToolExecutorDeps,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, grants, deliverableScope, writeContext } = scope;
  const skillLoaderResult = await handleSkillLoaderTool(name, args, deps, writeContext);
  if (skillLoaderResult !== null) return skillLoaderResult;
  const appStatusResult = await handleAppStatusTool(name, deps);
  if (appStatusResult !== null) return appStatusResult;
  const mcpCapabilityResult = await handleMcpCapabilityTool(name, args, deps.mcpCapabilities ?? {});
  if (mcpCapabilityResult !== null) return mcpCapabilityResult;

  const userInputResult = await handleUserInputTool(name, args, deps);
  if (userInputResult !== null) return userInputResult;
  const runGoalResult = handleRunGoalTool(name, args, deps);
  if (runGoalResult !== null) return runGoalResult;
  if (name === "session") {
    const legacyName = resolveSessionHandlerName(args.action);
    if (!legacyName) {
      return JSON.stringify({
        success: false,
        error: "session requires action list|read|send|suggest"
      });
    }
    return runFrontdoorDelegate(legacyName, () =>
      dispatchControlTools(legacyName, args, deps, scope)
    );
  }
  const sessionMessageResult = handleSessionMessageTool(name, args, deps.sessionMessaging);
  if (sessionMessageResult !== null) return sessionMessageResult;
  const workbenchResult = await handleWorkbenchTool(name, workspaceRoot, args, deps, grants);
  if (workbenchResult !== null) return workbenchResult;

  // Model-facing revert paths resolve to the same physical targets the writers used.
  return handleCheckpointTool(name, args, deps.checkpointManager, (requested) =>
    path.resolve(
      workspaceRoot,
      resolveWriteTarget(requested, { workspaceRoot, grants, deliverableScope }, "entry").path
    )
  );
}

/** The skills this chat may read: the file tools and the shell are opened to the same folders. */
export function readableSkillsOf(
  deps: Pick<BuiltinToolExecutorDeps, "getActiveSkillPaths" | "getReadableSkillPaths">
): SkillPathLookup[] {
  return (deps.getReadableSkillPaths ?? deps.getActiveSkillPaths)?.() ?? [];
}

/** Workspace read and LSP navigation tools. */
export async function dispatchWorkspaceReadTools(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "attachImageFromPath"
    | "chatDeliverableScope"
    | "getActiveSkillPaths"
    | "getLatestAttachmentDocumentPath"
    | "getLatestAttachmentImagePath"
    | "getReadableSkillPaths"
    | "getWarmTurnSurface"
    | "noteDocumentsTouched"
    | "preferredEditFormat"
    | "projectKnowledgeIndex"
    | "sessionId"
  >,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, grants, workingFolder, deliverableScope, writeContext } = scope;
  const { sessionId, projectKnowledgeIndex } = deps;
  const readableSkills = readableSkillsOf(deps);
  const readResult = await handleWorkspaceReadTool(name, args, {
    workspaceRoot,
    // Readable skill packages are read-only grants of the workspace read tools only;
    // other consumers of the call scope (knowledge sources, writers) never see them.
    // The symbol writers behind this handler filter the list to its write grants.
    grants: [...grants, ...buildWorkspaceGrants({ skillRoots: skillGrantRoots(readableSkills) })],
    readOnlyRoots: resolveGrantedReadRoots(grants, readableSkills),
    workingFolder,
    deliverableScope,
    readableSkillPaths: readableSkills,
    ...(deps.preferredEditFormat ? { preferredEditFormat: deps.preferredEditFormat } : {}),
    ...toolImageDeps(deps, sessionId),
    ...(deps.getLatestAttachmentDocumentPath
      ? { getLatestAttachmentDocumentPath: deps.getLatestAttachmentDocumentPath }
      : {}),
    ...(deps.getLatestAttachmentImagePath
      ? { getLatestAttachmentImagePath: deps.getLatestAttachmentImagePath }
      : {}),
    ...(deps.noteDocumentsTouched ? { noteDocumentsTouched: deps.noteDocumentsTouched } : {}),
    // The folder index is wired → its meaning-based search exists for an empty exact-word search to point to.
    // Named in the caller's vocabulary: the live tool block decides between the
    // chat tool and the code-wire frontdoor (`workspace_navigate mode=knowledge`).
    ...(projectKnowledgeIndex ? { meaningSearchTool: resolveMeaningSearchMention(deps) } : {}),
    beforeWrite: writeContext.beforeWrite
  });
  if (readResult !== null) return readResult;

  return handleLspNavigationTool(name, args, { workspaceRoot });
}
