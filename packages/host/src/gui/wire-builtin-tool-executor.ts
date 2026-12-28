// ── Builtin tool executor binding ────────────────────────────────────────
// The closure a session's `AgentController` calls for every builtin tool:
// threads memory, skills, checkpoints, documents, web search, native
// image generation and user-input parking into `executeBuiltinTool`. Bound to
// ONE `SessionScope`: every session fact comes from the scope, never from
// `ctx`'s focused-session view. Controller callbacks resolve `scope.controller`
// lazily — the controller is constructed after this closure.
import { browserPanesOf } from "./chrome-browser-pane.js";

import {
  awaitSandboxForToolCall,
  chatDeliverableScope,
  ensureChatSessionRoot,
  createResearchPlanner,
  createWebContentDigester,
  executeBuiltinTool,
  getLocalEmbeddingProvider,
  isSemanticMemoryEnabled,
  parkUserInputAsk,
  prepareShellSandboxForWorkspace,
  type AgentState,
  type ProviderToolCall,
  type SearchCallOptions,
  type WorkspaceGrant,
  webFetchErrorPage,
  pageFavicon,
  sessionMessaging,
  projectChatHistory
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { researchSearchSourcesFor } from "./research-search-wiring.js";
import { sessionMessagingHost } from "./session-messaging-wiring.js";
import { projectKnowledgeSources } from "./knowledge-roots.js";
import {
  managedProjectRootOf,
  memoryEnabledFor,
  projectMemoryHashes,
  projectOf
} from "@mokun/runtime";
import { memoryOfferFor } from "./memory-offer.js";
import { knowledgeIndexOf } from "./scoped-knowledge-index.js";
import { synthesizedSkillInstaller } from "./skill-install-wiring.js";
import { attachToolImage } from "./attachment-wiring.js";
import { appStatusFor } from "./app-status-wiring.js";
import { applyEffectiveShellSandbox } from "./shell-sandbox-wiring.js";
import { webSearchResultText } from "@mokun/runtime";
import {
  chatProjectRootFor,
  getEffectiveWorkspaceRoot,
  getSessionRepoRoot
} from "./session-worktree-wiring.js";
import {
  mainEndpointUrlOf,
  mainGatewayOf,
  resolveGuiServingClass,
  resolveLiveModelProfile
} from "@mokun/runtime";
import { sessionWorkspaceGrants } from "./session-grants.js";
import { latestUserAttachmentDeps, latestUserMessage } from "./latest-user-turn.js";

export type PendingUserInput = NonNullable<AgentState["pendingUserInput"]>;

/**
 * This chat's project memory. The Mokun Chat space's opt-in flips it live; the
 * tools stay on the surface, and a save while it is off offers the opt-in once.
 */
function memoryToolDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  project: ReturnType<typeof projectOf>
) {
  return {
    ...(ctx.memoryService ? { memoryService: ctx.memoryService } : {}),
    memoryAvailable: () => memoryEnabledFor(ctx, projectOf(ctx, scope)),
    offerMemory: memoryOfferFor(ctx, scope, (request) => parkUserInputAsk(scope.store, request)),
    workspaceHash: project.hash,
    memoryWorkspaceHashes: projectMemoryHashes(project)
  };
}

/** `search_mcp_tools` / `call_mcp_tool` / `run_mcp_script`, answered by the chat's controller at call time. */
function mcpCapabilityDeps(scope: SessionScope) {
  return {
    searchMcpTools: (args: Record<string, unknown>) => scope.controller.searchMcpTools(args),
    callMcpTool: (args: Record<string, unknown>) => scope.controller.callMcpTool(args),
    runMcpScript: (args: Record<string, unknown>) => scope.controller.runMcpScript(args)
  };
}

/** web_fetch's live engine setting, and the local embedder that ranks a page's passages unless semantic embeddings are off. */
function webFetchDeps(ctx: GuiRuntimeContext) {
  return {
    getWebFetchEngine: () => ctx.settings.webFetchEngine,
    ...(isSemanticMemoryEnabled(ctx.settings.semanticMemoryEnabled)
      ? { passageEmbedder: getLocalEmbeddingProvider() }
      : {})
  };
}

type BuiltinDeps = Parameters<typeof executeBuiltinTool>[0];

/** What `read_skill_file` may read, and the design medium entry that opens skills for it (chat only). */
function skillReadDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): Pick<BuiltinDeps, "getActiveSkillPaths" | "getReadableSkillPaths" | "designMediumEntry"> {
  return {
    getActiveSkillPaths: () => scope.skillService.getActiveSkillPaths(),
    getReadableSkillPaths: () => scope.skillService.getReadableSkillPaths(),
    ...(ctx.isChatMode
      ? {
          designMediumEntry: {
            enabled: () => ctx.settings.designEverywhere === true,
            openSkill: (skillId: string) => scope.skillService.openSkill(skillId),
            servingClass: () => resolveGuiServingClass(ctx, scope.store)
          }
        }
      : {})
  };
}

/**
 * Deps of the web digester and research planner: append-turns on the live conversation (the
 * controller is assigned to the scope after this is built, hence the lazy surface); the serving
 * class decides whether a structured reply decodes under a grammar.
 */
function warmSideCallDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mainGateway: ReturnType<typeof mainGatewayOf>
) {
  return {
    gateway: mainGateway,
    getModelId: () => scope.store.getState().activeModel,
    getWarmSurface: () => Promise.resolve(scope.controller?.getWarmTurnSurface()),
    getServingClass: () => resolveGuiServingClass(ctx, scope.store)
  };
}

/** An incognito chat's searches stay in memory (`SearchCallOptions.incognito`). */
function searchFor(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  query: string,
  options: SearchCallOptions | undefined
): ReturnType<GuiRuntimeContext["webSearchInstance"]["search"]> {
  return ctx.webSearchInstance.search(
    query,
    scope.incognito ? { ...options, incognito: true } : options
  );
}

/** web_search / web_fetch and the side calls that read what they return. */
function webToolDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  warmSideCalls: ReturnType<typeof warmSideCallDeps>
): Pick<
  BuiltinDeps,
  | "researchSearchSources"
  | "webSearch"
  | "summarizeWebContent"
  | "getWebFetchEngine"
  | "passageEmbedder"
  | "runResearchPlanner"
> {
  return {
    researchSearchSources: () => researchSearchSourcesFor(ctx, scope),
    webSearch: {
      search: async (query: string, searchOptions?: SearchCallOptions) => {
        const result = await searchFor(ctx, scope, query, searchOptions);
        const toon = (ctx.settings.toonOutput ?? "off") === "on";
        return webSearchResultText(result, toon ? ctx.toonDelimiterChar() : undefined);
      },
      fetchUrl: async (url: string) => {
        const result = await ctx.webSearchInstance.fetchUrl(url);
        if (!result.success) {
          return webFetchErrorPage(
            result.requestedUrl,
            result.error ?? "fetch failed",
            result.finalUrl
          );
        }
        return {
          content: result.content || "",
          requestedUrl: result.requestedUrl,
          finalUrl: result.finalUrl,
          redirected: result.redirected,
          ...(result.icons ? { icons: result.icons } : {})
        };
      },
      favicon: pageFavicon
    },
    summarizeWebContent: createWebContentDigester(warmSideCalls),
    ...webFetchDeps(ctx),
    runResearchPlanner: createResearchPlanner(warmSideCalls)
  };
}

/** The handles on the chat's controller, which is assigned to the scope after this closure exists. */
function controllerDeps(
  scope: SessionScope
): Pick<
  BuiltinDeps,
  | "enableMcpServerForTask"
  | "mcpCapabilities"
  | "getRunGoalState"
  | "commitRunGoal"
  | "getWarmTurnSurface"
  | "getScanSession"
  | "noteSessionFileWriteBaseline"
> {
  return {
    enableMcpServerForTask: (server, reason) =>
      scope.controller.enableMcpServerForTask(server, reason),
    mcpCapabilities: mcpCapabilityDeps(scope),
    getRunGoalState: () => scope.controller?.getRunGoalState() ?? null,
    commitRunGoal: (goal, meta) => scope.controller?.commitRunGoal(goal, meta),
    getWarmTurnSurface: () => scope.controller?.getWarmTurnSurface(),
    getScanSession: () => scope.controller?.getScanSession(),
    noteSessionFileWriteBaseline: (relPath, preWriteContent) =>
      scope.controller?.noteSessionFileWriteBaseline(relPath, preWriteContent)
  };
}

/** What a tool call knows about its own conversation: identity, peers, panes and images. */
function conversationDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): Pick<
  BuiltinDeps,
  | "projectChats"
  | "sessionId"
  | "incognito"
  | "sessionWriteScope"
  | "sessionMessaging"
  | "analysisKernels"
  | "debugSessions"
  | keyof ReturnType<typeof browserPanesOf>
  | "userTerminalRoots"
  | "attachImageFromPath"
  | "keepToolImage"
  | "chatDeliverableScope"
> {
  const { sessionId } = scope;
  return {
    projectChats: projectChatHistory((query, sessions, limit) =>
      ctx.sessionSearchService.search(query, limit, { sessions, conversationOnly: true })
    ),
    sessionId,
    ...(scope.incognito ? { incognito: true } : {}),
    sessionWriteScope: {
      repoRoot: getSessionRepoRoot(ctx, scope),
      onConflictWarning: (warning) => scope.controller?.noteCrossSessionWriteWarning(warning)
    },
    sessionMessaging: sessionMessaging(sessionMessagingHost(ctx, scope)),
    analysisKernels: scope.analysisKernels,
    debugSessions: scope.debugSessions,
    ...browserPanesOf(scope),
    // The terminal panel runs in the process root; a worktree chat's tools do not.
    userTerminalRoots: () => [ctx.workspaceRoot],
    attachImageFromPath: (sessionId, sourcePath) => attachToolImage(ctx, sessionId, sourcePath),
    keepToolImage: (sessionId, sourcePath) =>
      ctx.attachments.retainToolImage(sessionId, sourcePath),
    chatDeliverableScope: ctx.isChatMode ? chatDeliverableScope(sessionId) : null
  };
}

/** The files a tool call may reach, the index over them and what follows a write. */
function workspaceFileDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  call: {
    project: ReturnType<typeof projectOf>;
    grants: WorkspaceGrant[];
    knowledgeIndex: ReturnType<typeof knowledgeIndexOf>;
  }
): Pick<
  BuiltinDeps,
  | "grants"
  | "skillOwnsOutput"
  | "projectKnowledgeIndex"
  | "projectKnowledgeSources"
  | "noteDocumentsTouched"
  | "checkpointManager"
  | "codeRepairSession"
  | "refreshChatWorkspaceContext"
> {
  const { project, grants, knowledgeIndex } = call;
  return {
    // One grant list; every tool consumer resolves its roots from it.
    grants,
    skillOwnsOutput: scope.skillService.getActiveSkillOutputPolicy().suppressArtifactTools,
    ...(knowledgeIndex ? { projectKnowledgeIndex: knowledgeIndex } : {}),
    projectKnowledgeSources: projectKnowledgeSources(project),
    noteDocumentsTouched: (paths) => ctx.projectKnowledgeFreshness?.prioritize(paths),
    checkpointManager: scope.checkpointManager,
    codeRepairSession: scope.codeRepairSession,
    // Agent-managed project container: after the agent edits the project
    // manifest (instructions/documents), rebuild the chat workspace
    // summary so the change is live on the very next turn.
    refreshChatWorkspaceContext: async () => {
      await ctx.refreshWorkspaceSummary(project.root);
    }
  };
}

/** Loading, reading and installing skills for this chat, and the app status a skill asks about. */
function skillToolDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): Pick<
  BuiltinDeps,
  | "installSynthesizedSkill"
  | "getActiveSkillPaths"
  | "getReadableSkillPaths"
  | "designMediumEntry"
  | "noteSkillFileRead"
  | "noteDeliverableWrite"
  | "readAppStatus"
  | "loadSkill"
> {
  const { store } = scope;
  return {
    installSynthesizedSkill: synthesizedSkillInstaller(ctx, managedProjectRootOf(ctx, scope)),
    ...skillReadDeps(ctx, scope),
    noteSkillFileRead: (relativePath) => scope.skillService.noteSkillFileRead(relativePath),
    noteDeliverableWrite: (logicalPath) => scope.skillService.noteDeliverableWrite(logicalPath),
    readAppStatus: () => appStatusFor(ctx, scope),
    loadSkill: async (skillIdOrName) => {
      const result = scope.skillService.loadSkill(skillIdOrName);
      if (!result.success) return result;
      // Hook consent first: the body's hooks notice states what will run.
      await scope.controller?.prepareSkillHooks();
      const snapshots = scope.skillService.getActiveSkillSnapshots();
      store.setState((prev) => ({
        ...prev,
        activeSkills: snapshots.length > 0 ? snapshots : undefined
      }));
      const body = result.skillId ? scope.skillService.renderBody(result.skillId) : null;
      return body ? { ...result, body: body.text } : result;
    }
  };
}

/** Bound builtin executor — typed to the same ProviderToolCall surface as AgentController. */
export function createBoundExecuteBuiltinTool(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): (toolCall: ProviderToolCall) => Promise<string> {
  // Side calls (web digest, research planner, stack infer) are append-turns on
  // the live conversation: they must run where the session's model runs.
  const mainGateway = mainGatewayOf(ctx, scope.store);
  const { sessionId, store } = scope;
  const warmSideCalls = warmSideCallDeps(ctx, scope, mainGateway);
  return async (toolCall: ProviderToolCall): Promise<string> => {
    applyEffectiveShellSandbox(ctx, mainEndpointUrlOf(ctx, store, mainGateway));
    // Chat: the session folder is the workspace; it exists once the chat works.
    if (ctx.isChatMode) ensureChatSessionRoot(chatProjectRootFor(ctx, scope), sessionId);
    const workspaceRoot = getEffectiveWorkspaceRoot(ctx, scope);
    const project = projectOf(ctx, scope);
    const grants = sessionWorkspaceGrants(ctx, scope);
    const knowledgeIndex = knowledgeIndexOf(ctx, scope);
    await awaitSandboxForToolCall(toolCall.function.name, () =>
      prepareShellSandboxForWorkspace(workspaceRoot)
    );
    return executeBuiltinTool(
      {
        workspaceRoot,
        sandboxWidening: scope.shellGrants,
        preferredEditFormat: resolveLiveModelProfile(ctx, store, store.getState().activeModel)
          .preferredEditFormat,
        ...controllerDeps(scope),
        ...webToolDeps(ctx, scope, warmSideCalls),
        requestUserInput: async (request) => parkUserInputAsk(scope.store, request),
        ...latestUserAttachmentDeps(store),
        getLatestUserMessage: () => latestUserMessage(store),
        ...memoryToolDeps(ctx, scope, project),
        ...conversationDeps(ctx, scope),
        ...workspaceFileDeps(ctx, scope, { project, grants, knowledgeIndex }),
        ...skillToolDeps(ctx, scope),
        // Resolved lazily at call time — docsyncController initializes after
        // this closure is defined, and the service may be toggled off.
        ...(ctx.docsyncController.service
          ? {
              docsyncService: {
                search: ctx.docsyncController.service.search.bind(ctx.docsyncController.service)
              }
            }
          : {})
      },
      toolCall
    );
  };
}
