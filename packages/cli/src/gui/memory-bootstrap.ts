// ── Memory / skills bootstrap + idle fork pass ─────────────────────────────
// Initializes the persistent memory store (+ semantic embeddings + idle
// vector backfill + knowledge freshness sync), the per-project hook runner, and the skill service (+ opt-in migration + live
// file watchers). Also owns the idle-time-only title scheduling and the
// session-switch memory consolidation — both call the local model, so they must
// never fire while the model is actively generating on a single-GPU setup.
import path from "node:path";
import {
  DocSyncController,
  EMBEDDING_POST_USE_BACKFILL_DELAY_MS,
  MemoryContextInjector,
  MemoryService,
  ProjectHookRunner,
  getLocalEmbeddingProvider,
  isSemanticMemoryEnabled,
  registerProvenanceEmbeddingProvider,
  scheduleMemoryMaintenance,
  unknownErrorMessage
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { startProjectKnowledgeFreshness } from "./project-knowledge-wiring.js";
import { memoryEnabledFor, projectMemoryHashes } from "./project-context.js";
import { startSkills } from "./skill-projects.js";
import { wireIdleForkAndConsolidation } from "./idle-fork-pass.js";
import { liveModelServerUrls } from "./wire-agent-controller-serving.js";

export interface MemoryBootstrapResult {
  /** Stop the periodic project-knowledge re-sync (chat mode only). Call from cleanup(). */
  stopKnowledgeFreshnessSync: () => void;
}

/** The persistent memory store, its injector and the background maintenance pass. */
function initPersistentMemory(ctx: GuiRuntimeContext): void {
  // ── Persistent memory ─────────────────────────────────────────────────
  try {
    const configPath = path.join(ctx.configDir, "memories.db");
    const processProject = ctx.projects.get(ctx.workspaceRoot);
    const processMemoryEnabled = memoryEnabledFor(ctx, processProject);
    console.error(
      `[gui-server] Memory init: dbPath=${configPath}, workspaceHash=${ctx.workspaceHash}`
    );
    ctx.memoryService = new MemoryService({ dbPath: configPath });
    const allMemories = ctx.memoryService.list({
      workspaceHash: ctx.workspaceHash,
      minConfidence: 0
    });
    console.error(
      `[gui-server] Memory check: ${allMemories.totalCount} memories found for hash ${ctx.workspaceHash}`
    );
    // Built even while memory is off (the Mokun Chat space before its opt-in):
    // every conversation keeps a view of this injector. The shared scope is the
    // process project's (code mode); a chat's view is scoped to its own
    // project (`applyProjectToScope`), so the switch reaches it live.
    ctx.memoryInjector = new MemoryContextInjector({
      memoryService: ctx.memoryService,
      workspaceHash: ctx.workspaceHash,
      workspaceHashes: projectMemoryHashes(processProject),
      workspaceLabels: {},
      maxTokens: 2000,
      minConfidence: 0.4,
      maxMemories: 10
    });
    ctx.memoryInjector.setEnabled(processMemoryEnabled);
    if (!processMemoryEnabled) {
      console.error("[gui-server] Memory off in the Mokun Chat space until the user opts in");
    }
    const activeMemoryService = ctx.memoryService;
    // Background "manage" pass: consolidate, demote stale, purge old tombstones.
    // Scoped to this project's workspace hash (chat memory stays per-project).
    // Runs shortly after startup and then on a long interval so a long-lived
    // store can't rot or grow unbounded.
    scheduleMemoryMaintenance(
      () => activeMemoryService.runMaintenance(ctx.workspaceHash),
      (maintErr) => console.error("[gui-server] Memory maintenance failed (non-fatal):", maintErr)
    );
  } catch (memErr) {
    console.error(
      "[gui-server] Memory service failed to initialize — running without memory:",
      memErr
    );
    ctx.memoryService = undefined;
    ctx.memoryInjector = undefined;
  }
}

function wireChatSpaceMemorySwitch(ctx: GuiRuntimeContext): void {
  // The Mokun Chat space's opt-in, applied live: injection, extraction,
  // consolidation, the memory tools and the GUI endpoints read it per project
  // (`memoryEnabledFor`). Only the Mokun Chat space's switch moves; its chats
  // are re-scoped by the rebuild of its summary (which tells the model once).
  let chatSpaceMemoryEnabled = ctx.settings.chatSpaceMemoryEnabled === true;
  ctx.applyMemoryFeatureSetting = (): void => {
    const next = ctx.settings.chatSpaceMemoryEnabled === true;
    if (next === chatSpaceMemoryEnabled) return;
    chatSpaceMemoryEnabled = next;
    ctx.memoryInjector?.setEnabled(memoryEnabledFor(ctx, ctx.projects.get(ctx.workspaceRoot)));
    for (const project of ctx.projects.known()) {
      if (!project.genericChatSpace) continue;
      void ctx.refreshWorkspaceSummary(project.root).catch((err: unknown) => {
        console.error(
          "[gui-server] Workspace summary rebuild after the memory switch failed:",
          err
        );
      });
    }
  };
}

/** Semantic memory: the embedding provider's switch and the post-first-use vector backfill. */
function wireSemanticMemory(ctx: GuiRuntimeContext): void {
  // ── Semantic memory (embedding-based hybrid retrieval) ─────────────────
  // Bundled EmbeddingGemma runs in a worker thread — no endpoint/API key.
  // Keep the model COLD until first real semantic use (chat inject / search /
  // knowledge embed). Missing-vector backfill arms only after that first use.
  let idleBackfillTimer: ReturnType<typeof setTimeout> | null = null;
  let idleBackfillGeneration = 0;

  ctx.applySemanticMemorySetting = (): void => {
    const enabled = isSemanticMemoryEnabled(ctx.settings.semanticMemoryEnabled);
    ctx.memoryService?.embeddings.setEnabled(enabled);
    if (!enabled) {
      if (idleBackfillTimer) {
        clearTimeout(idleBackfillTimer);
        idleBackfillTimer = null;
      }
      void getLocalEmbeddingProvider()
        .dispose()
        .catch(() => {});
    }
  };
  ctx.applySemanticMemorySetting();
  getLocalEmbeddingProvider().setModelServerEndpoints(() => liveModelServerUrls(ctx));
  registerProvenanceEmbeddingProvider(getLocalEmbeddingProvider);

  const runIdleEmbeddingBackfill = async (): Promise<void> => {
    const svc = ctx.memoryService;
    if (!svc || !svc.embeddings.isEnabled()) return;
    try {
      const count = await svc.embeddings.backfillMissing([
        ...new Set(ctx.projects.known().flatMap(projectMemoryHashes))
      ]);
      if (count > 0) {
        console.error(
          `[gui-server] Semantic memory: backfilled ${count} vector(s) after first use (model="${svc.embeddings.model}")`
        );
      }
    } catch (err) {
      console.error(
        "[gui-server] Semantic memory backfill failed — lexical recall still works:",
        unknownErrorMessage(err)
      );
    }
  };

  /** Schedule missing-vector backfill only after the model has already been used. */
  const scheduleIdleEmbeddingBackfill = (): void => {
    if (!ctx.memoryService?.embeddings.isEnabled()) return;
    const gen = ++idleBackfillGeneration;
    if (idleBackfillTimer) clearTimeout(idleBackfillTimer);
    idleBackfillTimer = setTimeout(() => {
      idleBackfillTimer = null;
      if (gen !== idleBackfillGeneration) return;
      void runIdleEmbeddingBackfill();
    }, EMBEDDING_POST_USE_BACKFILL_DELAY_MS);
    idleBackfillTimer.unref?.();
  };

  ctx.memoryService?.embeddings.setOnFirstModelUse(() => {
    scheduleIdleEmbeddingBackfill();
  });
}

/**
 * Populates `ctx.memoryService`, `ctx.memoryInjector`,
 * `ctx.docsyncController`, `ctx.hookRunner`, `ctx.skillService`,
 * and the idle-reflection scheduler fields. Must run
 * before `buildSessionController` (its `AgentController` construction reads all
 * of these directly).
 */
export function bootstrapMemory(ctx: GuiRuntimeContext): MemoryBootstrapResult {
  initPersistentMemory(ctx);
  wireChatSpaceMemorySwitch(ctx);
  wireSemanticMemory(ctx);

  const stopKnowledgeFreshness = startProjectKnowledgeFreshness(ctx);

  ctx.docsyncController = new DocSyncController({
    workspaceRoot: ctx.workspaceRoot,
    enabled: ctx.settings.docSyncEnabled,
    ...(ctx.settings.docSyncTech ? { preferredTech: ctx.settings.docSyncTech } : {})
  });

  // Fails closed: a repo-shipped or model-written `.mokun/hooks.json` stays off
  // (SessionStart included) until the user approves it in Project Hooks settings.
  ctx.hookRunner = ctx.isChatMode
    ? null
    : new ProjectHookRunner(ctx.workspaceRoot, { configDir: ctx.configDir });
  if (ctx.hookRunner) {
    void ctx.hookRunner
      .run("SessionStart", {
        cwd: ctx.workspaceRoot,
        matcher: "startup",
        source: "startup"
      })
      .catch((err) => console.error("[gui-server] SessionStart hook failed:", err));
  }

  startSkills(ctx);

  wireIdleForkAndConsolidation(ctx);

  return {
    stopKnowledgeFreshnessSync: stopKnowledgeFreshness
  };
}
