import {
  IdlePromptForkGate,
  MemoryConsolidator,
  endpointBusyInOtherProcess,
  forwardingGateway,
  mcpToolSentenceStore,
  pendingRequestTitles,
  runMcpToolSentencePass,
  runRequestTitleFork,
  runSessionTitleFork,
  sessionTitlePending,
  timeSessionOpAsync,
  toolsWantingSentences
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { mcpProjectRoot } from "@mokun/runtime";
import { focusedProject, memoryEnabledFor } from "@mokun/runtime";
import { projectSettingsFor } from "@mokun/runtime";
import type { SessionScope } from "./session-scope.js";
import { mainGatewayOf, pinIdleForkServing } from "@mokun/runtime";

// One exclusive fork per idle window: the chat title, then its outline request
// titles, sharing ONE captured chat-stable prefix and ONE abort signal; last,
// the approval sentences of its MCP tools, sent without that prefix.
// The gate is sequential-with-abort, so the steps must live in the SAME
// runExclusive — two separate calls would abort each other. Any user submit
// aborts the whole pass (abortIdlePromptFork). Consolidation stays off this
// lane (alien full rewrite, session-switch only).
interface IdleForkJob {
  sessionId: string;
  prefixPromise: Promise<Awaited<ReturnType<SessionScope["controller"]["getForkPrefix"]>>>;
  serving: ReturnType<typeof pinIdleForkServing>;
  /** The chat still shows its derived title (`sessionTitlePending`). */
  title: boolean;
  /** Long requests the outline still shows as raw text (`pendingRequestTitles`). */
  requestTitles: ReturnType<typeof pendingRequestTitles>;
  /** The chat's store: the outline titles land on its messages. */
  store: SessionScope["store"];
  /** MCP tools the chat called that have no approval sentence yet (`toolsWantingSentences`). */
  sentenceTools: ReturnType<typeof toolsWantingSentences>;
}

/** The chat's MCP tools that still want an approval sentence, read from its transcript. */
function sentenceToolsOf(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): ReturnType<typeof toolsWantingSentences> {
  const called = scope.store
    .getState()
    .messages.flatMap((message) =>
      message.toolName?.startsWith("mcp_") ? [message.toolName] : []
    );
  if (called.length === 0) return [];
  const root = mcpProjectRoot(ctx, scope);
  return toolsWantingSentences(
    called,
    (toolName) => ctx.mcpStacks.factsOf(root, toolName),
    mcpToolSentenceStore(ctx.configDir)
  );
}

/** The pass `scope` is due, or null. */
function idleForkJobFor(ctx: GuiRuntimeContext, scope: SessionScope): IdleForkJob | null {
  // Nothing learned from an incognito chat outlives it.
  if (scope.incognito) return null;
  const transcript = scope.store.getState().messages;
  const title = sessionTitlePending(scope.sessionId, transcript);
  const requestTitles = pendingRequestTitles(scope.sessionId, transcript);
  const sentenceTools = sentenceToolsOf(ctx, scope);
  if (!title && requestTitles.length === 0 && sentenceTools.length === 0) return null;

  // Build the prefix NOW and pin where it is served — the scope may be
  // disposed right after (idle release) and the pass runs later.
  return {
    sessionId: scope.sessionId,
    prefixPromise: scope.controller.getForkPrefix(),
    serving: pinIdleForkServing(ctx, scope.store, scope.controller.getForkSurface()),
    title,
    requestTitles,
    store: scope.store,
    sentenceTools
  };
}

/**
 * @provenance cap — how often a fork held back by another runtime's submit on
 * the same self-hosted server looks again; that runtime sends no event here.
 */
const FOREIGN_SUBMIT_RECHECK_MS = 15_000;

/**
 * The fork lane's wait. A fork never runs while any chat of this runtime is
 * mid-run, nor while another Mokun runtime has a submit open on the job's
 * self-hosted server (one slot for all). A conversation that finished
 * meanwhile waits here — its prefix and serving were captured when it
 * finished, so it may already be disposed.
 */
function createForkJobScheduler(
  sessionHost: GuiRuntimeContext["sessionHost"],
  runForkJob: (job: IdleForkJob) => void
): (job: IdleForkJob | null) => void {
  const deferred = new Map<string, IdleForkJob>();
  let recheck: ReturnType<typeof setTimeout> | null = null;
  const busyElsewhere = (job: IdleForkJob): boolean => {
    const url = job.serving.gateway.getEndpointUrl?.();
    return url ? endpointBusyInOtherProcess(url) : false;
  };
  const runDeferred = (): void => {
    if (deferred.size === 0 || sessionHost.anyGenerating()) return;
    for (const [sessionId, job] of deferred) {
      if (busyElsewhere(job)) continue;
      deferred.delete(sessionId);
      runForkJob(job);
    }
    if (deferred.size > 0 && !recheck) {
      recheck = setTimeout(() => {
        recheck = null;
        runDeferred();
      }, FOREIGN_SUBMIT_RECHECK_MS);
      recheck.unref?.();
    }
  };
  sessionHost.onActivityChange(runDeferred);
  return (job) => {
    if (!job) return;
    deferred.set(job.sessionId, job);
    runDeferred();
  };
}

/** The title side calls of one fork pass, on the pass's shared prefix. */
async function runTitleSteps(
  job: IdleForkJob,
  prefix: Awaited<IdleForkJob["prefixPromise"]>,
  signal: AbortSignal,
  onSessionTitle: () => void
): Promise<void> {
  const { sessionId, serving } = job;
  if (job.title) {
    const title = await runSessionTitleFork({ sessionId, prefix, serving, signal });
    if (title) onSessionTitle();
    if (signal.aborted) return;
  }
  if (job.requestTitles.length === 0) return;
  await runRequestTitleFork({
    sessionId,
    store: job.store,
    pending: job.requestTitles,
    prefix,
    serving,
    signal
  });
}

/** One fork pass in the gate's exclusive lane: titles on the chat's prefix, then tool sentences. */
function createForkJobRunner(
  ctx: GuiRuntimeContext,
  idlePromptForkGate: IdlePromptForkGate
): (job: IdleForkJob) => void {
  return (job) => {
    void idlePromptForkGate
      .runExclusive(async (signal) => {
        const prefix = await job.prefixPromise;
        if (prefix.length === 0 || signal.aborted) return;

        // Model titles: the chat's, then its outline requests.
        await runTitleSteps(job, prefix, signal, () => ctx.ipcServer.broadcastSessionListUpdated());
        // Approval sentences of the chat's MCP tools: isolated, never on the chat's prefix.
        if (job.sentenceTools.length > 0 && !signal.aborted) {
          await runMcpToolSentencePass({
            tools: job.sentenceTools,
            serving: job.serving,
            store: mcpToolSentenceStore(ctx.configDir),
            signal
          });
        }
      })
      .catch((e) => console.error("[gui-server] idle fork pass failed:", e));
  };
}

/** Consolidates the focused project's memories; a session switch is its trigger. */
function createMemoryConsolidationTrigger(ctx: GuiRuntimeContext): () => void {
  let memoryConsolidator: MemoryConsolidator | null = null;
  let consolidatorBackingService: unknown = null;

  // Consolidation sends memories, not chat history: the focused pick serves it.
  const consolidationGateway = forwardingGateway(() => mainGatewayOf(ctx, ctx.store));
  const ensureMemoryConsolidator = (): void => {
    if (!ctx.memoryService) return;
    if (!memoryConsolidator || consolidatorBackingService !== ctx.memoryService) {
      consolidatorBackingService = ctx.memoryService;
      // Consolidation is a separate alien rewrite — only on session switch
      // (scheduleMemoryConsolidation), never chained after a fork pass.
      memoryConsolidator = new MemoryConsolidator({
        gateway: consolidationGateway,
        memoryService: ctx.memoryService,
        getModelId: () => ctx.store.getState().activeModel
      });
    }
  };

  return () => {
    // The project the user is in now (a session switch is its trigger).
    const project = focusedProject(ctx);
    if (
      !memoryEnabledFor(ctx, project) ||
      projectSettingsFor(ctx, project.root).autoMemoryEnabled === false ||
      !ctx.memoryService
    ) {
      return;
    }
    ensureMemoryConsolidator();
    if (!memoryConsolidator) return;
    // A session switch comes again; a rewrite now would queue behind another runtime's turn.
    const consolidationUrl = consolidationGateway.getEndpointUrl?.();
    if (consolidationUrl && endpointBusyInOtherProcess(consolidationUrl)) return;
    const consolidator = memoryConsolidator;
    void timeSessionOpAsync("memory.consolidate", () => consolidator.run(project.hash))
      .then((retired) => {
        if (retired && retired > 0) {
          console.log(
            `[gui-server] memory consolidation retired ${retired} memor${retired === 1 ? "y" : "ies"}`
          );
        }
      })
      .catch(() => {});
  };
}

/**
 * Quiet time after the model stops generating before the fork pass starts.
 * @provenance design
 */
const IDLE_FORK_DEBOUNCE_MS = 45_000;

/** A finished answer: its title pass now, and one more once the chat stays quiet. */
function createDebouncedForkPass(
  ctx: GuiRuntimeContext,
  scheduleForkJob: (job: IdleForkJob | null) => void
): (scope: SessionScope) => void {
  let idleForkTimer: ReturnType<typeof setTimeout> | null = null;
  return (scope) => {
    // The title shows right after the answer; a submit aborts it like any fork.
    scheduleForkJob(idleForkJobFor(ctx, scope));
    if (idleForkTimer) clearTimeout(idleForkTimer);
    idleForkTimer = setTimeout(() => {
      idleForkTimer = null;
      // Gone meanwhile: its disposal already ran the pass.
      if (ctx.sessionHost.get(scope.sessionId) !== scope) return;
      ctx.scheduleIdleForkPass(scope);
    }, IDLE_FORK_DEBOUNCE_MS);
    idleForkTimer.unref?.();
  };
}

/**
 * Wires the idle fork pass (titles after an answer or a session switch) and the
 * session-switch memory consolidation onto `ctx`.
 */
export function wireIdleForkAndConsolidation(ctx: GuiRuntimeContext): void {
  // ── Idle fork pass (idle-time only) ───────────────────────────────────
  // Idle background work (titles) calls the local model, so it
  // must NOT fire while the model is actively generating — that would stall
  // the conversation on a single-GPU setup. Two triggers: (1) session switch
  // (natural idle point), (2) a debounce after the model stops generating and
  // no new messages arrive. Both run in ONE exclusive lane sharing one
  // warm prefix — see scheduleIdleForkPass below.

  // ── Idle prompt-fork gate ─────────────────────────────────────────────
  // Continues the chat-stable KV prefix with one ephemeral brief — never an
  // alien short-prompt conversation that evicts the warm multi-GB cache.
  // Abort when the user submits again (see session-lifecycle generating↑).
  const idlePromptForkGate = new IdlePromptForkGate();
  ctx.abortIdlePromptFork = () => idlePromptForkGate.abortInFlight();

  const consolidateMemory = createMemoryConsolidationTrigger(ctx);
  const scheduleForkJob = createForkJobScheduler(
    ctx.sessionHost,
    createForkJobRunner(ctx, idlePromptForkGate)
  );

  ctx.scheduleIdleForkPass = (scope) => scheduleForkJob(idleForkJobFor(ctx, scope));

  ctx.scheduleMemoryConsolidation = consolidateMemory;

  ctx.debounceIdleForkPass = createDebouncedForkPass(ctx, scheduleForkJob);
}
