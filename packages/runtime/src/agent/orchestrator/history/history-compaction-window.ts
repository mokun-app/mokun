import type { CompactionFacts } from "../compaction-facts.js";
import type { CompactionTrigger } from "../../../contracts/compaction-checkpoint-types.js";
import type {
  ProviderMessage,
  OpenAICompatibleGateway
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ModelRole } from "../../../models/types.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import { CompactionWatermark, type StickyCompactionSummary } from "../../compaction-watermark.js";
import { recordStructuralCompactionBaseline } from "./history-compaction-commit.js";
import {
  resolveCompactionKeepRecentTurns,
  resolvePressureBridgeKeep,
  resolvePostCompactionKeepTokenBudget,
  shrinkKeepRecentTurnsForTokenBudget,
  COMPACTION_KEEP_TOOL_SLIM
} from "../../turn/history/prompt-compaction-policy.js";
import {
  findDroppedActiveBriefIndex,
  reseatDroppedSkillBodies,
  findRecentSemanticStart,
  windowFrom
} from "../../turn/history/history-aging-policy.js";
import { estimateMessageTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import { slimTailToolResults } from "../../turn/tool-call/tool-result-slim.js";
import {
  retainRecentMessagesForPayload,
  type PayloadShrinkMutableState
} from "./history-payload-shrink.js";
import {
  type BridgeCommit,
  type CompactionProvenance,
  type ContextRemovalKind,
  type HistoryCompactionOptions,
  type HistoryCompactionResult
} from "../../turn/history/history-manager-types.js";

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
export type CompactionWindow = {
  initial: ProviderMessage[];
  toCompact: ProviderMessage[];
  recent: ProviderMessage[];
  activeBrief: ProviderMessage | undefined;
  recentStartIdx: number;
  tokenPressure: boolean;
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
export function planCompactionWindow(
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
