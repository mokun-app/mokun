/**
 * Semantic history compaction and context-bridge splicing for HistoryManager.
 * Split out of `history-manager.ts`.
 *
 * Naming: compaction "model-bridge epochs" (`MODEL_BRIDGE_EPOCH_TURNS`,
 * mid-epoch structural gates) are **not** Context Epochs. Context Epoch
 * (ambient baseline identity) opens a new epoch via `onHistoryCompacted` →
 * `ContextEpochController.requestEpochReplace()` when this module commits a
 * bridge.
 */
import type { CompactionTrigger } from "../../../contracts/compaction-checkpoint-types.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../../../models/types.js";
import { CompactionWatermark } from "../../compaction-watermark.js";
import { extractStructuredBridgeSeed, type StructuredBridgeSeed } from "../context-bridge.js";
import { formatStructuredContextBridge } from "../context-bridge-render.js";
import {
  requestBridgeSummary,
  resolveCompactionFacts,
  type BridgeSummary
} from "./history-compaction-bridge.js";
import {
  commitCompactedHistory,
  dropIntermediateMessages,
  recordSummarizedRegion
} from "./history-compaction-commit.js";
import {
  resolveContextBridgePolishMode,
  shouldAllowMidEpochStructuralCompaction
} from "../../turn/history/prompt-compaction-policy.js";
import { estimateMessageTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import {
  isContextBridgeMessage,
  MODEL_BRIDGE_EPOCH_TURNS,
  type HistoryCompactionOptions,
  type HistoryCompactionResult
} from "../../turn/history/history-manager-types.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import {
  type CompactionWindow,
  type HistoryCompactionHost,
  planCompactionWindow
} from "./history-compaction-window.js";

/** A window plus what is fixed once the PreCompact hook has run. */
type CompactionRun = CompactionWindow & {
  messagesAtCompactStart: Set<ProviderMessage>;
  trigger: CompactionTrigger;
  regionFingerprint: string;
  activityRaised: boolean;
};

async function runPreCompactHook(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions
): Promise<void> {
  if (!host.preCompactHook) return;
  try {
    await host.preCompactHook(options.force ? "manual" : "auto");
  } catch (error) {
    console.warn(`[hooks] PreCompact hook failed: ${unknownErrorMessage(error)}`);
  }
}

function setCompactionActivity(
  host: HistoryCompactionHost,
  run: CompactionRun,
  active: boolean
): void {
  if (active === run.activityRaised) return;
  run.activityRaised = active;
  host.onCompactionActivity?.(active, run.trigger);
}

/**
 * Anchors: everything the request still carries that can name the goal — the
 * retained head (first user turn, an earlier bridge) and the run-control tail
 * (workplan block). Without them, the second and every later bridge says
 * `Goal: (unknown)`, because each region is newer than the request that
 * started the task.
 */
function collectGoalAnchors(
  run: CompactionRun,
  options: HistoryCompactionOptions
): ProviderMessage[] {
  return [
    ...run.initial,
    ...(run.activeBrief ? [run.activeBrief] : []),
    ...(options.bridgeTurn?.readRunControlTail() ?? [])
  ];
}

/**
 * Between model epochs the head bridge stays byte-stable, and re-slicing
 * `recent` every turn would still drop cache_n to ~system+tools whenever
 * the post-bridge window slides. So between epochs, skip structural
 * splicing when a head bridge already exists AND history has not grown
 * enough since the last bridge. Under sustained long-run pressure, growth
 * past the post-compaction threshold re-opens splicing so the loop does
 * not stall with a full window for a full model-bridge epoch (mid-task
 * re-compact). User `/compact` still bypasses via bypassEpochGate.
 */
function midEpochSplicingBlocked(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions,
  run: CompactionRun,
  thresholdTokens: number,
  hasStickySummary: boolean
): boolean {
  // Epoch gate on the MODEL pass only — compaction itself still runs, it
  // just uses the deterministic bridge between epochs instead of paying for
  // another ~38 s generation.
  const modelBridgeAllowed =
    host.lastModelBridgeTurnClock === null ||
    host.semanticTurnClock - host.lastModelBridgeTurnClock >= MODEL_BRIDGE_EPOCH_TURNS;
  const existingHeadBridge =
    run.initial.length === 0 && isContextBridgeMessage(host.messages[0]) ? host.messages[0]! : null;
  const historyTokens = host.messages.reduce(
    (sum, message) => sum + estimateMessageTokens(message),
    0
  );
  const allowStructural = shouldAllowMidEpochStructuralCompaction({
    ...(options.bypassEpochGate ? { bypassEpochGate: true } : {}),
    modelBridgeAllowed,
    tokenPressure: run.tokenPressure,
    historyTokens,
    tokensAtLastStructuralCompaction: host.tokensAtLastStructuralCompaction,
    budgetTokens: thresholdTokens
  });
  return !hasStickySummary && existingHeadBridge !== null && !allowStructural;
}

/**
 * The bridge for a region without a sticky summary: the model-written
 * append-turn when a live surface fits, else the deterministic seed. Null when
 * the run was cancelled meanwhile.
 */
async function produceBridgeSummary(
  host: HistoryCompactionHost,
  role: ModelRole,
  options: HistoryCompactionOptions,
  seed: StructuredBridgeSeed,
  structuredBridge: string,
  polishMode: ReturnType<typeof resolveContextBridgePolishMode>
): Promise<BridgeSummary | null> {
  const live = polishMode === "append-turn" ? options.bridgeTurn : undefined;
  if (live) return requestBridgeSummary(host, role, live, seed, structuredBridge);
  // Structural compact without a model attempt. Start the epoch so the
  // next pressure turn is growth-gated instead of looking like a first
  // compact (clock still null → modelBridgeAllowed forever).
  if (host.lastModelBridgeTurnClock === null) {
    host.lastModelBridgeTurnClock = host.semanticTurnClock;
  }
  return {
    summary: structuredBridge,
    bridgeSource: "deterministic",
    kvFallbackReason: options.bridgeTurn
      ? " (deterministic; append-turn over ceiling)"
      : " (deterministic; no live surface)"
  };
}

/** The normal path: seed, bridge text, history splice. */
async function compactWithBridge(
  host: HistoryCompactionHost,
  role: ModelRole,
  thresholdTokens: number,
  options: HistoryCompactionOptions,
  run: CompactionRun,
  estimatedTokens: number
): Promise<HistoryCompactionResult> {
  const stickySummary =
    host.stickyCompactionSummary?.regionFingerprint === run.regionFingerprint
      ? host.stickyCompactionSummary.summary
      : undefined;

  const goalAnchors = collectGoalAnchors(run, options);
  const seed = extractStructuredBridgeSeed(run.toCompact, {
    ...(await resolveCompactionFacts(host, options, goalAnchors)),
    goalAnchors
  });
  const structuredBridge = formatStructuredContextBridge(seed);
  const polishMode = resolveContextBridgePolishMode({
    hasLiveSurface: Boolean(options.bridgeTurn),
    estimatedTokens,
    ...(options.bridgeTurn?.contextCeilingTokens !== undefined
      ? { contextCeilingTokens: options.bridgeTurn.contextCeilingTokens }
      : {})
  });
  if (midEpochSplicingBlocked(host, options, run, thresholdTokens, Boolean(stickySummary))) {
    return { compacted: false };
  }

  // Every compaction that rewrites history gets a model-written bridge:
  // the deterministic seed is the brief and the
  // fallback, never the default. The model-bridge epoch still gates HOW
  // OFTEN a structural rewrite happens (`midEpochSplicingBlocked`), not
  // whether the rewrite is summarized by the model.
  // Real work from here (LLM polish and/or structural splice) — surface in GUI.
  setCompactionActivity(host, run, true);

  let bridge: BridgeSummary;
  if (stickySummary) {
    bridge = { summary: stickySummary, bridgeSource: "deterministic" };
  } else {
    const produced = await produceBridgeSummary(
      host,
      role,
      options,
      seed,
      structuredBridge,
      polishMode
    );
    if (!produced) return { compacted: false };
    bridge = produced;
    host.stickyCompactionSummary = {
      regionFingerprint: run.regionFingerprint,
      summary: bridge.summary
    };
  }

  recordSummarizedRegion(host, bridge.summary, run.initial.length, run.recentStartIdx);
  commitCompactedHistory(host, {
    initial: run.initial,
    recent: run.recent,
    summary: bridge.summary,
    bridgeSource: bridge.bridgeSource,
    trigger: run.trigger,
    messagesAtCompactStart: run.messagesAtCompactStart,
    compactedCount: run.toCompact.length,
    regionFingerprint: run.regionFingerprint,
    recentStartIdx: run.recentStartIdx,
    ...(bridge.kvFallbackReason ? { reasonSuffix: bridge.kvFallbackReason } : {})
  });
  return { compacted: true, summary: bridge.summary, bridgeSource: bridge.bridgeSource };
}

/** The deterministic bridge after an unexpected failure; null when that fails too. */
async function commitDeterministicFallback(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions,
  run: CompactionRun
): Promise<HistoryCompactionResult | null> {
  try {
    setCompactionActivity(host, run, true);
    const goalAnchors = collectGoalAnchors(run, options);
    const seed = extractStructuredBridgeSeed(run.toCompact, {
      ...(await resolveCompactionFacts(host, options, goalAnchors)),
      goalAnchors
    });
    const summary = formatStructuredContextBridge(seed);
    commitCompactedHistory(host, {
      initial: run.initial,
      recent: run.recent,
      summary,
      bridgeSource: "deterministic",
      trigger: run.trigger,
      messagesAtCompactStart: run.messagesAtCompactStart,
      compactedCount: run.toCompact.length,
      regionFingerprint: run.regionFingerprint,
      recentStartIdx: run.recentStartIdx,
      reasonSuffix: " (fallback)"
    });
    return { compacted: true, summary, bridgeSource: "deterministic" };
  } catch (fallbackError) {
    // Fall through to drop-based recovery.
    console.warn("[compaction] deterministic fallback bridge failed:", fallbackError);
    return null;
  }
}

/** Unexpected failure after the seed — still prefer a deterministic bridge over silently dropping the region. */
async function recoverFromCompactionFailure(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions,
  run: CompactionRun
): Promise<HistoryCompactionResult> {
  const bridged = await commitDeterministicFallback(host, options, run);
  if (bridged) return bridged;
  if (host.messages.length > 25) {
    setCompactionActivity(host, run, true);
    dropIntermediateMessages(host, run.messagesAtCompactStart, options.fallbackRecentMessages);
  }
  return { compacted: true };
}

export async function maybeCompactHistory(
  host: HistoryCompactionHost,
  role: ModelRole,
  thresholdTokens: number,
  options: HistoryCompactionOptions = {}
): Promise<HistoryCompactionResult> {
  const estimatedTokens =
    typeof options.estimatedTokens === "number" && Number.isFinite(options.estimatedTokens)
      ? Math.floor(options.estimatedTokens)
      : host.messages.reduce((sum, msg) => sum + estimateMessageTokens(msg), 0);

  if (!options.force && estimatedTokens < thresholdTokens) {
    return { compacted: false };
  }

  const planned = planCompactionWindow(host, thresholdTokens, options, estimatedTokens);
  if ("done" in planned) return planned.done;

  // Identity snapshot so post-await appends are merged, not dropped. Taken
  // BEFORE the PreCompact hook: `toCompact`/`recent` are already sliced, so a
  // message appended while the hook runs is live, not part of the region.
  const messagesAtCompactStart = new Set(host.messages);
  await runPreCompactHook(host, options);
  const trigger = options.trigger ?? "auto";

  host.compactionWatermark.validate(host.messages);
  const regionFingerprint = CompactionWatermark.regionFingerprint(
    host.messages,
    planned.window.initial.length,
    planned.window.recentStartIdx
  );
  const run: CompactionRun = {
    ...planned.window,
    messagesAtCompactStart,
    trigger,
    regionFingerprint,
    activityRaised: false
  };

  try {
    try {
      return await compactWithBridge(host, role, thresholdTokens, options, run, estimatedTokens);
    } catch {
      return await recoverFromCompactionFailure(host, options, run);
    }
  } finally {
    setCompactionActivity(host, run, false);
  }
}
