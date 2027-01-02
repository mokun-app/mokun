import { dryRunOf } from "@mokun/runtime";
import { pullRequestPushOf } from "./pull-request-care-wiring.js";
import { agentAwarePermissionController } from "@mokun/runtime";
import { browserPagesOf } from "./chrome-browser-pane.js";
import { ensurePermissionSettings, rememberUserAllowRule } from "./permission-settings-wiring.js";
import {
  devServerOriginsOfSession,
  ownedResourcesOfSession,
  sessionScratchRel,
  prepareShellSandboxForWorkspace,
  isOsShellSandboxActive,
  allowedCommandsFor,
  loadMcpAllowedTools,
  managedChatProjectRoot,
  loadAllowedPathEntries,
  mcpToolSentenceKey,
  mcpToolSentenceStore,
  rememberedProjectFor,
  resolveGrantedReadRoots,
  resolveWriteSandboxRoots,
  saveAllowedPathEntries,
  type AgentControllerDeps,
  type SubAgentModelServing
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { chatFolderFacts } from "@mokun/runtime";
import { effectiveWorkingFolder, projectRootOf, projectSettingsFor } from "@mokun/runtime";
import { knowledgeIndexOf } from "./scoped-knowledge-index.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { applyEffectiveShellSandbox, effectiveShellAutoApprove } from "./shell-sandbox-wiring.js";
import { addGlobalMcpServer } from "./wire-agent-controller-mcp.js";
import { modelChoicesFor, prepareServingWithReasoning } from "./model-catalog-wiring.js";
import {
  buildServingContext,
  gatewayForRoleIn,
  mainConnectionOf,
  mainGatewayOf,
  mainPickOf,
  resolveGuiMaxContextMessages,
  resolveMaxPromptTokens,
  resolveServedContextWindow
} from "@mokun/runtime";
import { sessionWorkspaceGrants } from "./session-grants.js";

type McpSurface = ReturnType<ReturnType<GuiRuntimeContext["mcpStacks"]["stackFor"]>["surface"]>;

/**
 * "Always allow this folder" answered in a chat: kept for the project it was
 * answered in, not for every project.
 */
function rememberPermissionPath(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  pathPrefix: string,
  access: "read" | "write"
): void {
  const project = rememberedProjectFor(pathPrefix, access, projectRootOf(ctx, scope));
  const entries = loadAllowedPathEntries(ctx.configDir);
  const known = entries.some(
    (entry) =>
      entry.pathPrefix === pathPrefix && entry.access === access && entry.project === project
  );
  if (!known) {
    saveAllowedPathEntries(ctx.configDir, [
      ...entries,
      { pathPrefix, access, ...(project ? { project } : {}) }
    ]);
  }
}

/** Every folder a read opens without a question: the session's grants and its readable skill packages. */
function sessionReadRoots(ctx: GuiRuntimeContext, scope: SessionScope): string[] {
  return resolveGrantedReadRoots(
    sessionWorkspaceGrants(ctx, scope),
    scope.skillService.getReadableSkillPaths()
  );
}

/** What this conversation created itself: its containers and its scratch folder. */
function sessionOwnedOf(sessionId: string) {
  return {
    ownedResources: ownedResourcesOfSession(sessionId),
    ownScratchFolder: sessionScratchRel(sessionId)
  };
}

/** The serving stack this conversation's pick resolves to: gateways, window, budgets. */
export function servingDeps(
  ctx: GuiRuntimeContext,
  store: SessionScope["store"]
): Pick<
  AgentControllerDeps,
  | "gateway"
  | "gatewayForRole"
  | "getProviderBaseUrl"
  | "getProviderApiKey"
  | "getSettingsProvider"
  | "getMaxPromptTokens"
  | "getServedContextTokens"
  | "prepareServingModel"
  | "getServingContext"
  | "getReasoningCapability"
  | "getMaxContextMessages"
> {
  return {
    gateway: mainGatewayOf(ctx, store),
    gatewayForRole: (role) => gatewayForRoleIn(ctx, store, role),
    getProviderBaseUrl: () => mainConnectionOf(ctx, store).baseUrl,
    // Slot save/restore must send the real bearer, not the display redaction.
    getProviderApiKey: () => mainConnectionOf(ctx, store, { redact: false }).apiKey || undefined,
    getSettingsProvider: () => mainPickOf(ctx, store).provider,
    getMaxPromptTokens: () => resolveMaxPromptTokens(ctx, store),
    // The window the server actually loaded — the completion budget is sized
    // against this so `prompt + max_tokens` can never exceed what exists.
    getServedContextTokens: (role, modelId) =>
      resolveServedContextWindow(ctx, store, role, modelId),
    prepareServingModel: (role, modelId, options) =>
      prepareServingWithReasoning(ctx, store, role, modelId, options),
    // Serving-stack advisories: what the KV/context/profile signals need from this root.
    getServingContext: () => buildServingContext(ctx, store),
    getReasoningCapability: (modelId: string) =>
      ctx.reasoningCapabilityCache.get(modelId, mainConnectionOf(ctx, store).baseUrl),
    getMaxContextMessages: () => resolveGuiMaxContextMessages(ctx, store)
  };
}

/**
 * Models a sub-agent spawn of this chat may name: the picker's choices whose
 * credential works, read once per conversation (the spawn description lists
 * them and must stay byte-stable).
 * @provenance cap
 */
const SUB_AGENT_MODEL_CATALOG_MAX = 24;

/** The model catalog and serving hands of this conversation's spawns. */
export function subAgentModelServing(
  ctx: GuiRuntimeContext,
  store: SessionScope["store"]
): SubAgentModelServing {
  const catalog = modelChoicesFor(ctx, ctx.settings, store)
    .filter((choice) => !choice.paused)
    .slice(0, SUB_AGENT_MODEL_CATALOG_MAX)
    .map(({ paused: _paused, ...choice }) => choice);
  return {
    catalog,
    mainPick: () => mainPickOf(ctx, store),
    gatewayForProvider: (provider) => ctx.roleGateways.gatewayForProvider(provider),
    maxPromptTokensFor: (pick) => resolveMaxPromptTokens(ctx, store, pick)
  };
}

/** This conversation's MCP surface and the consent paths that reach it. */
export function mcpDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mcpRoot: string,
  mcp: McpSurface
): Pick<
  AgentControllerDeps,
  | "mcpTools"
  | "getMcpAllowedTools"
  | "renderMcpPrompt"
  | "pinnedMcpToolNames"
  | "mcpConfiguredServerNames"
  | "mcpDisabledServerNames"
  | "mcpDisabledToolsByServer"
  | "mcpConnectedServerNames"
  | "getMcpUnavailableServers"
  | "getMcpServerFailures"
  | "cancelSideEffects"
  | "getChatMcpServers"
  | "connectMcpConnector"
> {
  return {
    mcpTools: mcp.tools,
    // Read from the file, like the commands: a tool taken back in another window stops counting here.
    getMcpAllowedTools: () => loadMcpAllowedTools(ctx.configDir),
    renderMcpPrompt: (server, prompt, words) =>
      ctx.mcpStacks.renderPrompt(mcpRoot, server, prompt, words),
    pinnedMcpToolNames: mcp.pinned,
    mcpConfiguredServerNames: mcp.configured,
    mcpDisabledServerNames: mcp.disabledNames,
    mcpDisabledToolsByServer: mcp.disabledTools,
    mcpConnectedServerNames: mcp.connected,
    getMcpUnavailableServers: () => ctx.mcpStacks.unavailableServers(mcpRoot),
    getMcpServerFailures: () => ctx.mcpStacks.failedServers(mcpRoot),
    // Stop must tear down MCP stdio children, not only abort the agent loop —
    // otherwise orphaned MCP servers outlive the cancelled turn. Servers are
    // pooled across projects: leave them up while another chat is running.
    cancelSideEffects: () => {
      const othersRunning = ctx.sessionHost
        .liveScopes()
        .some((other) => other !== scope && other.store.getState().generating);
      if (!othersRunning) void ctx.mcpStacks.disconnectAll();
    },
    // Session composer MCP pins — not AppSettings.
    getChatMcpServers: () => (ctx.isChatMode ? scope.pins.chatMcpServers : []),
    // `call_mcp_tool` connector consent (approved in this chat): the catalog
    // tile's add path. Read through ctx — the MCP lifecycle is wired after this.
    connectMcpConnector: async (connector) => addGlobalMcpServer(ctx, connector.json, false)
  };
}

/** What this chat has open, runs and looks after, as its questions read it. */
const chatFactsOf = (ctx: GuiRuntimeContext, scope: SessionScope, root: string) => ({
  ...browserPagesOf(scope),
  ...pullRequestPushOf(ctx, scope.sessionId),
  devServerOrigins: devServerOriginsOfSession(root, scope.sessionId),
  ...sessionOwnedOf(scope.sessionId)
});

/** Grants, the permission policy and the ask context of this conversation. */
export function permissionDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mcpRoot: string
): Pick<
  AgentControllerDeps,
  | "getPathGrants"
  | "getReadRoots"
  | "getWriteRoots"
  | "sessionShellGrants"
  | "permissionPolicy"
  | "onRememberPermissionPath"
  | "onRememberPermissionRule"
  | "getWriteReviewMode"
  | "getModelReliabilityTierOverride"
  | "permissionController"
  | "getDryRun"
  | "getPermissionAskContext"
> {
  const { store } = scope;
  const permissionPolicy = ctx.permissionPolicy;
  return {
    getPathGrants: () => sessionWorkspaceGrants(ctx, scope),
    getReadRoots: () => sessionReadRoots(ctx, scope),
    getWriteRoots: () => resolveWriteSandboxRoots({ grants: sessionWorkspaceGrants(ctx, scope) }),
    sessionShellGrants: scope.shellGrants,
    // Seeded with the folders the user has already approved out of workspace.
    // Without these rules the path boundary re-asks every single call —
    // and before B4 there was no way to answer it even once.
    permissionPolicy: permissionPolicy.forProject(projectRootOf(ctx, scope), scope.sessionId),
    onRememberPermissionPath: (pathPrefix, access) =>
      rememberPermissionPath(ctx, scope, pathPrefix, access),
    onRememberPermissionRule: (rule: string) => rememberUserAllowRule(ctx, rule),
    getWriteReviewMode: () => ctx.settings.writeReviewMode ?? "off",
    getModelReliabilityTierOverride: () => ctx.settings.modelReliabilityTierOverride,
    permissionController: agentAwarePermissionController(ctx, scope),
    // The run chat of a dry run simulates its write- and delete-class tools.
    getDryRun: () => dryRunOf(ctx, scope.sessionId),
    getPermissionAskContext: () => {
      applyEffectiveShellSandbox(ctx);
      const root = getEffectiveWorkspaceRoot(ctx, scope);
      const loaded = ensurePermissionSettings(ctx, root);
      // A settings defaultMode seeds a chat that has not picked a mode yet.
      const seededMode = loaded?.defaultMode;
      if (store.getState().approvalMode === undefined && seededMode) {
        store.setState((prev) => ({ ...prev, approvalMode: seededMode }));
      }
      const approvalMode = store.getState().approvalMode;
      const osSandboxActive = isOsShellSandboxActive();
      return {
        osSandboxActive,
        shellAutoApprove: effectiveShellAutoApprove(
          {
            settings: projectSettingsFor(ctx, projectRootOf(ctx, scope)),
            headlessRun: ctx.headlessRun
          },
          osSandboxActive
        ),
        // Read from the file: a prefix removed in another window stops counting here.
        ...allowedCommandsFor(ctx.configDir, projectRootOf(ctx, scope)),
        generalChats:
          ctx.isChatMode &&
          managedChatProjectRoot(ctx.configDir, projectRootOf(ctx, scope)) === undefined,
        // Plan mode runs an MCP tool only when its server declared it read-only.
        isMcpToolReadOnly: (toolName: string) => ctx.mcpStacks.isReadOnly(mcpRoot, toolName),
        mcpToolFacts: (toolName: string) => ctx.mcpStacks.factsOf(mcpRoot, toolName),
        mcpToolSentences: (toolName: string) => {
          const facts = ctx.mcpStacks.factsOf(mcpRoot, toolName);
          return facts
            ? mcpToolSentenceStore(ctx.configDir).get(mcpToolSentenceKey(toolName, facts))
            : undefined;
        },
        ...(approvalMode ? { approvalMode } : {}),
        // A run with nobody there has no one to ask.
        ...(ctx.headlessRun ? { commitsAllowed: true } : {}),
        ...chatFactsOf(ctx, scope, root)
      };
    }
  };
}

/**
 * What every submit of this chat waits for after admission, bounded
 * (`submit-readiness.ts`); read through ctx at call time — the MCP lifecycle
 * is wired after the controller.
 */
function submitReadinessGates(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mcpRoot: string
): NonNullable<AgentControllerDeps["submitReadiness"]> {
  return [
    { name: "mcp", wait: async () => void (await ctx.mcpStacks.ensure(mcpRoot)) },
    {
      name: "stored-provider-key",
      wait: async () => ctx.ensureProviderKey?.(scope.store.getState().activeProvider ?? "")
    },
    {
      name: "workspace-boundary",
      // The boot boundary, then this chat's own project (built on first use).
      wait: async () => {
        await ctx.ensureWorkspaceBoundaryReady();
        if (ctx.isChatMode) await ctx.projects.ready(projectRootOf(ctx, scope));
      }
    },
    {
      // The OS sandbox this chat's commands run in: the permission check reads
      // "active" synchronously, and a Windows session that is still starting
      // would make the first command ask as if no sandbox were there.
      name: "shell-sandbox",
      wait: async () =>
        void (await prepareShellSandboxForWorkspace(getEffectiveWorkspaceRoot(ctx, scope)))
    }
  ];
}

/** What the model learns about the workspace and folder before it answers. */
export function workspaceDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mcpRoot: string
): Pick<
  AgentControllerDeps,
  | "searchProjectKnowledge"
  | "getWorkspaceSummary"
  | "submitReadiness"
  | "getChatFolder"
  | "getFolderFacts"
  | "getWorkingFolder"
> {
  return {
    // Pre-localization reads through a getter, not a captured reference: the
    // knowledge index is created and torn down by settings changes, so a
    // reference captured at wire time would go stale (or keep a closed DB alive).
    // Chat: narrowed to this chat's project and folder (the index is shared
    // by every project this runtime serves).
    searchProjectKnowledge: async (query, maxResults, options) => {
      const index = knowledgeIndexOf(ctx, scope);
      return index ? index.search(query, maxResults, options) : [];
    },
    // Neither the chat's own folder nor its working folder is part of the summary
    // (msg0 stays the same in every chat): both reach the model as chat notices.
    getWorkspaceSummary: () => ctx.getWorkspaceSummary(scope),
    submitReadiness: submitReadinessGates(ctx, scope, mcpRoot),
    getChatFolder: () =>
      ctx.isChatMode ? chatFolderFacts(projectRootOf(ctx, scope), scope.sessionId) : null,
    getFolderFacts: async () => {
      const folder = ctx.isChatMode ? (effectiveWorkingFolder(ctx, scope)?.path ?? null) : null;
      if (!folder) return null;
      const progress = ctx.projectKnowledgeFreshness?.progress() ?? null;
      return {
        root: folder,
        manifest: await ctx.folderManifestCache.get(folder),
        coverage:
          progress && progress.totalFiles > 0
            ? {
                searchable: progress.searchableFiles,
                total: progress.totalFiles,
                ready: progress.stage === "ready"
              }
            : null
      };
    },
    getWorkingFolder: () => effectiveWorkingFolder(ctx, scope)?.path ?? null
  };
}
