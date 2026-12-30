import type { BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { handleAnalysisTool, type AnalysisKernelDeps } from "./analysis-tool-handlers.js";
import type { BuiltinCallScope } from "./builtin-control-dispatch.js";
import { handleDebugTool, type DebugToolDeps } from "./debug-tool-handlers.js";
import { deliverableCheckpointOf } from "./builtin-deliverable-dispatch.js";
import { handleEditDocumentTool } from "./edit-document-tool-handler.js";
import { handleMemoryTool } from "./memory-tool-handlers.js";
import { handlePresentationTool } from "./presentation-tool-handlers.js";
import { handleProjectChatTool } from "./project-chat-tool-handlers.js";
import { handleProjectKnowledgeTool } from "./project-knowledge-tool-handlers.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";

/** The web handler's deps, shared with `deep_research`. */
export function buildWebToolDeps(
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "checkpointManager"
    | "getWebFetchEngine"
    | "passageEmbedder"
    | "summarizeWebContent"
    | "webSearch"
  >,
  scope: BuiltinCallScope
): WebToolHandlerDeps {
  return {
    workspaceRoot: scope.workspaceRoot,
    grants: scope.grants,
    deliverableScope: scope.deliverableScope,
    webSearch: deps.webSearch,
    ...(deps.summarizeWebContent ? { summarizeWebContent: deps.summarizeWebContent } : {}),
    ...(deps.passageEmbedder ? { passageEmbedder: deps.passageEmbedder } : {}),
    ...deliverableCheckpointOf(deps, scope.writeContext),
    ...(deps.getWebFetchEngine && deps.getWebFetchEngine()
      ? { webFetchEngine: deps.getWebFetchEngine() }
      : {})
  };
}

/** What the tools keep of a chat between calls: its analysis kernels and its debugger. */
export interface KeptProgramDeps extends AnalysisKernelDeps, DebugToolDeps {}

/** Tools whose program keeps running between calls: `debug_program`, and `run_analysis` with its kernels. */
export async function dispatchAnalysisTool(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "analysisKernels"
    | "checkpointManager"
    | "debugSessions"
    | "getAttachmentDocumentPaths"
    | "getLatestAttachmentDocumentPath"
    | "sessionId"
  >,
  scope: BuiltinCallScope
): Promise<string | null> {
  const debugResult = await handleDebugTool(name, args, scope.workspaceRoot, deps);
  if (debugResult !== null) return debugResult;
  return handleAnalysisTool(name, args, {
    workspaceRoot: scope.workspaceRoot,
    grants: scope.grants,
    ...(deps.sessionId ? { sessionId: deps.sessionId } : {}),
    analysisKernels: deps.analysisKernels,
    ...deliverableCheckpointOf(deps, scope.writeContext),
    ...(deps.getAttachmentDocumentPaths
      ? { getAttachmentDocumentPaths: deps.getAttachmentDocumentPaths }
      : {}),
    ...(deps.getLatestAttachmentDocumentPath
      ? { getLatestAttachmentDocumentPath: deps.getLatestAttachmentDocumentPath }
      : {})
  });
}

/** Memory, project-knowledge and project-chat tools. */
export async function dispatchKnowledgeTools(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<
    BuiltinToolExecutorDeps,
    | "docsyncService"
    | "memoryAvailable"
    | "memoryService"
    | "memoryWorkspaceHashes"
    | "noteDocumentsTouched"
    | "offerMemory"
    | "projectKnowledgeIndex"
    | "projectChats"
    | "projectKnowledgeSources"
    | "refreshChatWorkspaceContext"
    | "sessionId"
    | "workspaceHash"
  >,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, readOnlyRoots, grants } = scope;
  const { sessionId, projectKnowledgeIndex, projectKnowledgeSources = [], docsyncService } = deps;
  const memoryResult = await handleMemoryTool(name, args, deps);
  if (memoryResult !== null) return memoryResult;

  const knowledgeResult = await handleProjectKnowledgeTool(name, args, {
    workspaceRoot,
    readOnlyRoots,
    grants,
    ...(projectKnowledgeIndex ? { projectKnowledgeIndex } : {}),
    ...(projectKnowledgeSources.length ? { projectKnowledgeSources } : {}),
    ...(deps.noteDocumentsTouched ? { noteDocumentsTouched: deps.noteDocumentsTouched } : {}),
    ...(docsyncService ? { docsyncService } : {}),
    ...(deps.refreshChatWorkspaceContext
      ? { refreshChatWorkspaceContext: deps.refreshChatWorkspaceContext }
      : {}),
    writeContext: scope.writeContext
  });
  if (knowledgeResult !== null) return knowledgeResult;

  return handleProjectChatTool(name, args, {
    workspaceRoot,
    ...(sessionId ? { currentSessionId: sessionId } : {}),
    ...(deps.projectChats ? { projectChats: deps.projectChats } : {})
  });
}

/** Presentation and Office-document edit tools. */
export async function dispatchDeliverableEditTools(
  name: string,
  args: Record<string, unknown>,
  deps: Pick<BuiltinToolExecutorDeps, "checkpointManager">,
  scope: BuiltinCallScope
): Promise<string | null> {
  const { workspaceRoot, grants, writeContext } = scope;
  const presentationResult = await handlePresentationTool(name, args, {
    workspaceRoot,
    grants,
    ...deliverableCheckpointOf(deps, writeContext)
  });
  if (presentationResult !== null) return presentationResult;

  return handleEditDocumentTool(name, args, {
    workspaceRoot,
    grants,
    ...deliverableCheckpointOf(deps, writeContext)
  });
}
