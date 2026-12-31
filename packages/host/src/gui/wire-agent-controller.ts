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
  createRecentCommandsStore,
  loadCommandFiles,
  resolveSessionEventsPath,
  buildPathAllowRules,
  prepareShellSandboxForWorkspace,
  loadAllowedPathEntries,
  DEFAULT_IMAGE_BUDGET_POLICY
} from "@mokun/runtime";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { getBuildHash } from "./build-info.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { FolderManifestCache } from "@mokun/runtime";
import { foregroundEmbedOf } from "./foreground-embed.js";
import type { SessionScope } from "./session-scope.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { thinkingSurfaceOf } from "./thinking-surface.js";
import { applyEffectiveShellSandbox } from "./shell-sandbox-wiring.js";
import { seedCodegraphAutoAttach } from "@mokun/runtime";
import { attachToolImage } from "./attachment-wiring.js";
import { resolveGuiServingClass } from "@mokun/runtime";
import { type PendingUserInput } from "./wire-builtin-tool-executor.js";
import {
  mcpDeps,
  permissionDeps,
  subAgentModelServing,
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
   * Permission rules of every conversation. The folders the user approved are
   * read from their file, so an answer given or taken back anywhere counts on
   * the next call.
   */
  ctx.permissionPolicy = new PermissionPolicyEngine(() =>
    buildPathAllowRules(loadAllowedPathEntries(ctx.configDir))
  );
}

/** A chat's replay trace beside its session, mirrored under the config dir and into OTLP. */
function sessionTraceRecorder(ctx: GuiRuntimeContext, sessionId: string): ReplayTraceRecorder {
  const harnessBuild = process.env.MOKUN_BUILD_HASH ?? "development";
  const safeId = sessionId.replace(/[^A-Za-z0-9._-]/g, "_");
  const primary = new ReplayTraceRecorder(resolveSessionEventsPath(ctx.sessionsDir, sessionId), {
    sessionId,
    harnessBuild
  });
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
}

/** The user's own command files (code only), and which commands they used; an incognito chat leaves no trace. */
function composerCommandDeps(ctx: GuiRuntimeContext, scope: SessionScope) {
  return {
    loadCommandFiles: () =>
      ctx.isChatMode
        ? []
        : loadCommandFiles({
            workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
            configDir: ctx.configDir
          }),
    ...(scope.incognito
      ? {}
      : { noteCommandUsed: (id: string) => createRecentCommandsStore(ctx.configDir).note(id) })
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
  // tool's schema lists them and must stay byte-stable for the session (KV);
  // the model catalog below is latched for the same reason.
  const subAgentDefinitions = ctx.isChatMode
    ? []
    : loadSubAgentDefinitions({
        workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
        configDir: ctx.configDir
      });
  const subAgentModels = subAgentModelServing(ctx, store);
  const controller = new AgentController(store, {
    ...servingDeps(ctx, store),
    ...mcpDeps(ctx, scope, mcpRoot, mcp),
    ...permissionDeps(ctx, scope, mcpRoot),
    ...workspaceDeps(ctx, scope, mcpRoot),
    selectionStore: ctx.selectionStore,
    workspaceRoot: getEffectiveWorkspaceRoot(ctx, scope),
    sessionsDir: ctx.sessionsDir,
    traceRecorderFactory: (sessionId) => sessionTraceRecorder(ctx, sessionId),
    docsyncManager: ctx.docsyncController,
    memoryInjector: scope.memoryInjector ?? null,
    checkpointManager: scope.checkpointManager,
    codeRepairSession: scope.codeRepairSession,
    subAgentTools: createSubAgentToolDescriptors(subAgentDefinitions, subAgentModels.catalog),
    subAgentDefinitions,
    subAgentModels,
    getServingClass: () => resolveGuiServingClass(ctx, scope.store),
    ...browserToolSurfaceDeps(ctx, scope),
    ...composerCommandDeps(ctx, scope),
    embedTextsForToolRerank: foregroundEmbedOf(ctx),
    getMaxTurns: () => DEFAULT_AGENT_MAX_TURNS,
    // Chat runtimes only: the code surface keeps its whole pool.
    getChatToolOverrides: () =>
      ctx.isChatMode
        ? {
            switchedOff: ctx.settings.chatDisabledTools ?? [],
            pinnedOn: ctx.settings.chatEnabledTools ?? []
          }
        : undefined,
    getCavemanLevel: () => ctx.settings.cavemanLevel ?? "off",
    getPersonalization: () => personalizationOf(ctx.settings),
    getChatThinkingMode: (model) =>
      appThinkingModeForModel(ctx.settings, model, thinkingSurfaceOf(ctx, scope)),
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
