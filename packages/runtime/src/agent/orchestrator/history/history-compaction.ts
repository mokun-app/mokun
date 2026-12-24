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
import type { CompactionFacts } from "../compaction-facts.js";
import type { CompactionTrigger } from "../../compaction-checkpoint-types.js";
import type {
  ProviderMessage,
  OpenAICompatibleGateway
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import type { ModelRole } from "../../../models/types.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import { CompactionWatermark, type StickyCompactionSummary } from "../../compaction-watermark.js";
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
  recordStructuralCompactionBaseline,
  recordSummarizedRegion
} from "./history-compaction-commit.js";
import {
  resolveCompactionKeepRecentTurns,
  resolveContextBridgePolishMode,
  resolvePressureBridgeKeep,
  resolvePostCompactionKeepTokenBudget,
  shrinkKeepRecentTurnsForTokenBudget,
  shouldAllowMidEpochStructuralCompaction,
  COMPACTION_KEEP_TOOL_SLIM
} from "../prompt-compaction-policy.js";
import {
  findDroppedActiveBriefIndex,
  reseatDroppedSkillBodies,
  findRecentSemanticStart,
  windowFrom
} from "./history-aging-policy.js";
import { estimateMessageTokens } from "../provider-payload-policy.js";
import { slimTailToolResults } from "../tool-result-slim.js";
import {
  retainRecentMessagesForPayload,
  type PayloadShrinkMutableState
} from "./history-payload-shrink.js";
import {
  isContextBridgeMessage,
  MODEL_BRIDGE_EPOCH_TURNS,
  type BridgeCommit,
  type CompactionProvenance,
  type ContextRemovalKind,
  type HistoryCompactionOptions,
  type HistoryCompactionResult
} from "./history-manager-types.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

export interface HistoryCompactionHost extends PayloadShrinkMutableState {
  semanticTurnClock: number;
  lastModelBridgeTurnClock: number | null;
  stickyCompactionSummary: StickyCompactionSummary | null;
  lastCompactionProvenance: CompactionProvenance | null;
  /**
   * Raw history token sum right after the last structural bridge/retain.
   * Mid-epoch re-bridge is growth-gated against this (prompt-compaction-policy).
   */
  tokensAtLastStructuralCompaction: number | undefined;
  compactionWatermark: CompactionWatermark;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  gatewayForRole?: (role: ModelRole) => ProviderGateway | OpenAICompatibleGateway;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  buildRequestMessages: (systemPrompt: string) => Promise<ProviderMessage[]>;
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void;
  /** Harness facts (write ledger, verification outcomes, live workplan) for every bridge seed. */
  compactionFacts?: () => CompactionFacts | Promise<CompactionFacts>;
  /**
   * GUI activity pulse while a real compaction/bridge is in flight.
   * Not fired for early no-op exits (below threshold / epoch skip).
   */
  onCompactionActivity?: (active: boolean, trigger: CompactionTrigger) => void;
  /** A bridge was committed to history (the transcript row becomes a checkpoint). */
  onBridgeCommitted?: (commit: BridgeCommit) => void;
  /** User `PreCompact` hooks (observational: they cannot stop a compaction). */
  preCompactHook?: (trigger: "manual" | "auto") => Promise<void>;
}

/** The slice of history one compaction replaces (`toCompact`) and keeps (`recent`). */
type CompactionWindow = {
  initial: ProviderMessage[];
  toCompact: ProviderMessage[];
  recent: ProviderMessage[];
  activeBrief: ProviderMessage | undefined;
  recentStartIdx: number;
  tokenPressure: boolean;
};

/** A window plus what is fixed once the PreCompact hook has run. */
type CompactionRun = CompactionWindow & {
  messagesAtCompactStart: Set<ProviderMessage>;
  trigger: CompactionTrigger;
  regionFingerprint: string;
  activityRaised: boolean;
};

type KeepResolution =
  | { done: HistoryCompactionResult }
  | { keepRecentTurns: number; rescueRecentFloorIdx: number | null };

/**
 * How many recent semantic turns survive, or the early result when no bridge is
 * possible. `rescueRecentFloorIdx` is the lower bound on the recent region when
 * a bridge runs in place of raw retention: the bridge must never keep LESS than
 * retention would have. In a tool-heavy history the freshest content is tool
 * messages, and `findRecentSemanticStart` walks past all of them to the last
 * user turn — so without this floor the "better" path would summarize away the
 * reads the model just made.
 */
function resolveKeepWindow(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions,
  tokenPressure: boolean
): KeepResolution {
  const semanticTurnCount = host.messages.filter(
    (message) => message.role === "user" || message.role === "assistant"
  ).length;
  const resolved = resolveCompactionKeepRecentTurns({
    semanticTurnCount,
    tokenPressure,
    ...(typeof options.keepRecentTurns === "number"
      ? { requestedKeepRecentTurns: options.keepRecentTurns }
      : {})
  });
  if (resolved.canBridge) {
    return { keepRecentTurns: resolved.keepRecentTurns, rescueRecentFloorIdx: null };
  }
  if (!tokenPressure) return { done: { compacted: false } };
  const fallbackRecentMessages = Math.max(6, Math.floor(options.fallbackRecentMessages ?? 12));
  if (host.messages.length <= fallbackRecentMessages) return { done: { compacted: false } };
  // Before dropping raw messages, try to bridge over the SAME window.
  // Retention is strictly the worse of the two — it leaves a marker where
  // the bridge would leave a summary — and it starves its own successor:
  // it keeps raw messages while `canBridge` counts semantic turns, so once
  // it has run the turn count never climbs back over the gate. See
  // `resolvePressureBridgeKeep` for the numbers.
  const rescuedKeep = resolvePressureBridgeKeep({
    roles: host.messages.map((message) => message.role),
    retentionWindowMessages: fallbackRecentMessages
  });
  if (rescuedKeep === null) {
    retainRecentMessagesForPayload(
      host,
      `prompt budget pressure with only ${semanticTurnCount} semantic turns (too few even for a narrowed context bridge)`,
      fallbackRecentMessages,
      host.notifyContextRemoved,
      { minMessages: Math.min(4, fallbackRecentMessages) }
    );
    recordStructuralCompactionBaseline(host);
    return { done: { compacted: true } };
  }
  return {
    keepRecentTurns: rescuedKeep,
    rescueRecentFloorIdx: Math.max(0, host.messages.length - fallbackRecentMessages)
  };
}

/** Split history into the replaced region and the kept window, or the early result. */
function planCompactionWindow(
  host: HistoryCompactionHost,
  thresholdTokens: number,
  options: HistoryCompactionOptions,
  estimatedTokens: number
): { done: HistoryCompactionResult } | { window: CompactionWindow } {
  const KEEP_INITIAL = 0;
  const tokenPressure =
    Boolean(options.tokenPressure) || Boolean(options.force) || estimatedTokens >= thresholdTokens;
  const keep = resolveKeepWindow(host, options, tokenPressure);
  if ("done" in keep) return keep;
  const { rescueRecentFloorIdx } = keep;

  // Token-budget the keep window before splicing: turn count alone leaves
  // ~78k after a bridge (fat tool reads in "recent"). Shrinking
  // moves excess turns into toCompact (richer bridge seed, smaller keep).
  const keepTokenBudget = resolvePostCompactionKeepTokenBudget(thresholdTokens);
  const shrunkKeep = shrinkKeepRecentTurnsForTokenBudget({
    messages: host.messages,
    keepRecentTurns: keep.keepRecentTurns,
    maxRecentTokens: keepTokenBudget,
    estimateTokens: estimateMessageTokens,
    // Pressure-bridge rescue already chose a narrowed semantic keep; do not
    // bump it back up to MIN_COMPACTION_KEEP or findRecentSemanticStart falls
    // back to 0 and the bridge never splices (tool-heavy / few-turn runs).
    ...(rescueRecentFloorIdx !== null ? { minKeepRecentTurns: 1 } : {})
  });
  const keepRecentTurns = shrunkKeep.keepRecentTurns;

  // Keep the last semantic turns, not the last raw messages. A single model
  // turn can generate many tool result messages; counting each of those as a
  // turn makes code mode forget fresh reads during larger builds.
  const recentStartIdx =
    rescueRecentFloorIdx === null
      ? findRecentSemanticStart(host.messages, keepRecentTurns)
      : Math.min(findRecentSemanticStart(host.messages, keepRecentTurns), rescueRecentFloorIdx);

  const initial = host.messages.slice(0, KEEP_INITIAL);
  const toCompact = host.messages.slice(KEEP_INITIAL, recentStartIdx);
  // Slim oversized tool bodies in keep (newest N stay full). Structure rewrite
  // is already paid; do not leave 7×30kB fixtures in the post-bridge prefix.
  // The active brief survives the bridge verbatim (it is also summarized, so
  // the seed can name the goal): a tool-loop keep window is all assistant turns.
  const activeBriefIdx = findDroppedActiveBriefIndex(host.messages, recentStartIdx);
  const activeBrief = activeBriefIdx >= 0 ? host.messages[activeBriefIdx]! : undefined;
  const recent = [
    ...(activeBrief ? [activeBrief] : []),
    ...reseatDroppedSkillBodies(host.messages, recentStartIdx, host.activeSkillIds?.()),
    ...slimTailToolResults(windowFrom(host.messages, recentStartIdx), COMPACTION_KEEP_TOOL_SLIM)
  ];
  if (toCompact.length === 0) return { done: { compacted: false } };
  return { window: { initial, toCompact, recent, activeBrief, recentStartIdx, tokenPressure } };
}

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
