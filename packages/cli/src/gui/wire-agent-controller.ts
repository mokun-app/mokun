// ── Agent controller wiring ──────────────────────────────────────────────
// Process-wide controller services (`wireSharedAgentServices`) and one
// conversation's `AgentController` (`buildSessionController`). This is the
// biggest single dependency graph in `runGuiServer` — nearly every other
// subsystem (memory, skills, checkpoints, documents, web search) is
// threaded through here, so it must run after `memory-bootstrap.ts` has
// populated its `GuiRuntimeContext` fields. Domain halves: MCP
// (`wire-agent-controller-mcp.ts`), serving stack
// (`wire-agent-controller-serving.ts`), builtin executor
// (`wire-builtin-tool-executor.ts`).
import { browserToolSurfaceDeps } from "./chrome-browser-pane.js";
import {
  AgentController,
  parkUserInputAsk,
  DEFAULT_AGENT_MAX_TURNS,
  PermissionPolicyEngine,
  ReplayTraceRecorder,
  appThinkingModeForModel,
  attachOtelTraceSink,
  createSubAgentToolDescriptors,
  loadSubAgentDefinitions,
  personalizationOf,
  loadCommandFiles,
  resolveSessionEventsPath,
  resolveSubAgentConcurrency,
  buildPathAllowRules,
  prepareShellSandboxForWorkspace,
  loadAllowedPathEntries,
  DEFAULT_IMAGE_BUDGET_POLICY,
  type AgentControllerDeps
} from "@mokun/runtime";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { getBuildHash } from "./build-info.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { FolderManifestCache } from "./folder-manifest-cache.js";
import { foregroundEmbedOf } from "./foreground-embed.js";
import type { SessionScope } from "./session-scope.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { applyEffectiveShellSandbox } from "./shell-sandbox-wiring.js";
import { seedCodegraphAutoAttach } from "./wire-agent-controller-mcp.js";
import { attachToolImage } from "./attachment-wiring.js";
import { resolveGuiServingClass } from "./wire-agent-controller-serving.js";
import { type PendingUserInput } from "./wire-builtin-tool-executor.js";
import {
  mcpDeps,
  permissionDeps,
  servingDeps,
  workspaceDeps
} from "./wire-agent-controller-deps.js";

/**
 * Process-wide services every conversation's controller shares: the folder
 * manifest cache, the permission rules (an "always allow this folder" answered
 * in one chat applies to all), the startup MCP attach and the circuit handler.
 * Runs once, before any `SessionScope` exists.
 */
export function wireSharedAgentServices(ctx: GuiRuntimeContext): void {
  ctx.folderManifestCache = new FolderManifestCache();
  applyEffectiveShellSandbox(ctx);
  // Measure OS-sandbox readiness (and start the Windows session) at boot so
  // terminal / verifier spawns before the first tool call are not refused.
  void prepareShellSandboxForWorkspace(ctx.workspaceRoot);
  /**
   * Permission rules, seeded from the folders the user already approved for
   * out-of-workspace writes. Shared, not rebuilt per orchestrator, so a
   * "always allow this folder" answered mid-run applies immediately.
   */
  ctx.permissionPolicy = new PermissionPolicyEngine(
    buildPathAllowRules(loadAllowedPathEntries(ctx.configDir))
  );
}

/** The sub-agent opt-in and the live serving class a design request's directions gate reads. */
function subAgentServing(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): Pick<AgentControllerDeps, "getSubAgentsEnabled" | "getServingClass"> {
  return {
    getSubAgentsEnabled: () => ctx.settings.subAgentsEnabled === true,
    getServingClass: () => resolveGuiServingClass(ctx, scope.store)
  };
}

/**
 * Construct one conversation's `AgentController`. Every dep reads THIS scope
 * (store, pick, folder, pins, checkpoints, executor) — never the focused-
 * session view on `ctx` — so concurrent chats cannot cross.
 */
export function buildSessionController(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): AgentController {
  const { store } = scope;
  // The project's stack, read at build; its first load pushes the surface to this chat.
  const mcpRoot = ctx.mcpStacks.rootFor(scope);
  const mcp = ctx.mcpStacks.stackFor(mcpRoot).surface();
  // Named sub-agents of this workspace, read once per conversation: the spawn
  // tool's schema lists them and must stay byte-stable for the session (KV).
  const subAgentDefinitions = ctx.isChatMode
    ? []
    : loadSubAgentDefinitions({
        workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
        configDir: ctx.configDir
      });
  const controller = new AgentController(store, {
    ...servingDeps(ctx, store),
    ...mcpDeps(ctx, scope, mcpRoot, mcp),
    ...permissionDeps(ctx, scope, mcpRoot),
    ...workspaceDeps(ctx, scope, mcpRoot),
    selectionStore: ctx.selectionStore,
    workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
    sessionsDir: ctx.sessionsDir,
    traceRecorderFactory: (sessionId) => {
      const harnessBuild = process.env.MOKUN_BUILD_HASH ?? "development";
      const safeId = sessionId.replace(/[^A-Za-z0-9._-]/g, "_");
      const primary = new ReplayTraceRecorder(
        resolveSessionEventsPath(ctx.sessionsDir, sessionId),
        {
          sessionId,
          harnessBuild
        }
      );
      // Keep soak/debug traces under configDir as a mirror of the session-sidecar log.
      primary.mirrorTo(
        new ReplayTraceRecorder(
          path.join(ctx.configDir, "traces", safeId, `${Date.now()}-${randomUUID()}.jsonl`),
          { sessionId, harnessBuild, traceId: primary.traceId }
        )
      );
      // OTLP export is a sink of this trace stream; inert unless OTEL_EXPORTER_OTLP_* is set.
      attachOtelTraceSink(primary, { sessionId, serviceVersion: getBuildHash() });
      return primary;
    },
    docsyncManager: ctx.docsyncController,
    memoryInjector: scope.memoryInjector ?? null,
    checkpointManager: scope.checkpointManager,
    codeRepairSession: scope.codeRepairSession,
    subAgentTools: createSubAgentToolDescriptors(subAgentDefinitions),
    subAgentDefinitions,
    ...subAgentServing(ctx, scope),
    ...browserToolSurfaceDeps(ctx, scope),
    loadCommandFiles: () =>
      ctx.isChatMode
        ? []
        : loadCommandFiles({
            workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
            configDir: ctx.configDir
          }),
    embedTextsForToolRerank: foregroundEmbedOf(ctx),
    getMaxTurns: () => DEFAULT_AGENT_MAX_TURNS,
    getMaxConcurrentSubAgents: () =>
      resolveSubAgentConcurrency(ctx.settings.maxConcurrentSubAgents),
    // Chat runtimes only: the code surface keeps its whole pool.
    getChatDisabledTools: () => (ctx.isChatMode ? (ctx.settings.chatDisabledTools ?? []) : []),
    getCavemanLevel: () => ctx.settings.cavemanLevel ?? "off",
    getPersonalization: () => personalizationOf(ctx.settings),
    getChatThinkingMode: (model) => appThinkingModeForModel(ctx.settings, model),
    getImagePolicy: () => ({
      ...DEFAULT_IMAGE_BUDGET_POLICY,
      maxImageSizeBytes: (ctx.settings.maxImageSizeMb ?? 20) * 1024 * 1024
    }),
    // Tool lane: page previews + workspace_read / browser-verify vision markers.
    attachImageFromPath: (sessionId, sourcePath) => attachToolImage(ctx, sessionId, sourcePath),
    resolveAttachments: (ids: string[]) =>
      Promise.resolve(ctx.mediaService.resolveAttachments(ids)),
    attachments: ctx.attachments,
    executeBuiltinTool: scope.executeBuiltinTool,
    skillService: scope.skillService,
    maxContextMessages: ctx.settings.maxContextMessages,
    hookRunner: scope.hookRunner,
    // Skill-hook consent is asked in this chat, like request_user_input.
    parkUserInput: (request) =>
      parkUserInputAsk(scope.store, {
        id: request.id,
        steps: request.steps as PendingUserInput["steps"]
      })
  });
  seedCodegraphAutoAttach(ctx, mcp.connected, controller);
  return controller;
}
