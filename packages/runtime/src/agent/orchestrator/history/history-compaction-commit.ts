/**
 * The history rewrite of a compaction: the committed bridge splice, the
 * watermark bookkeeping and the drop-based recovery.
 */
import type {
  CompactionBridgeSource,
  CompactionTrigger
} from "../../../contracts/compaction-checkpoint-types.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { HistoryCompactionHost } from "./history-compaction-window.js";
import { estimateMessageTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import { CONTEXT_BRIDGE_HEADER } from "./history-payload-shrink.js";
import {
  findDroppedActiveBriefIndex,
  reseatDroppedSkillBodies,
  windowFrom
} from "../../turn/history/history-aging-policy.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/** Mark every not-yet-decided message of `[from, to)` as summarized by `summary`. */
export function recordSummarizedRegion(
  host: HistoryCompactionHost,
  summary: string,
  from: number,
  to: number
): void {
  for (let i = from; i < to; i++) {
    const prior = host.compactionWatermark.decisionAt(i);
    if (prior === "verbatim" || prior === "dropped" || (prior && typeof prior === "object")) {
      continue;
    }
    host.compactionWatermark.recordSummary(summary, i, host.messages[i]!);
  }
}

export function recordStructuralCompactionBaseline(host: HistoryCompactionHost): void {
  host.tokensAtLastStructuralCompaction = host.messages.reduce(
    (sum, message) => sum + estimateMessageTokens(message),
    0
  );
}

export function commitCompactedHistory(
  host: HistoryCompactionHost,
  input: {
    initial: ProviderMessage[];
    recent: ProviderMessage[];
    summary: string;
    bridgeSource: CompactionBridgeSource;
    trigger: CompactionTrigger;
    messagesAtCompactStart: Set<ProviderMessage>;
    compactedCount: number;
    regionFingerprint: string;
    recentStartIdx: number;
    reasonSuffix?: string;
  }
): void {
  const liveAppended = host.messages.filter(
    (message) => !input.messagesAtCompactStart.has(message)
  );
  const retained = host.messages.slice(input.recentStartIdx);
  host.messages = [
    ...input.initial,
    { role: "system", content: `${CONTEXT_BRIDGE_HEADER}${input.summary}` },
    ...input.recent,
    ...liveAppended
  ];
  host.payloadShrinkBackup = null;
  host.lastProviderPromptTokens = undefined;
  host.messageVersion++;
  host.historyStructureVersion++;
  host.cachedRequestMessages = undefined;
  host.lastCompactionProvenance = {
    bridgeFingerprint: input.regionFingerprint,
    replacedRange: [input.initial.length, input.recentStartIdx],
    decisions: host.compactionWatermark.decisionsForRange(
      input.initial.length,
      input.recentStartIdx
    )
  };
  recordStructuralCompactionBaseline(host);
  // The history is committed: an observer that throws must not reach the
  // caller's catch, which would commit a second bridge over stale inputs.
  try {
    host.notifyContextRemoved(
      "compaction",
      `${input.compactedCount} messages bridged${input.reasonSuffix ?? ""}`
    );
  } catch (error) {
    noteSuppressedError("history-compaction-commit.context-removed", error, "best-effort");
  }
  try {
    host.onBridgeCommitted?.({
      trigger: input.trigger,
      summary: input.summary,
      bridgeSource: input.bridgeSource,
      replacedMessages: input.compactedCount,
      retained
    });
  } catch (error) {
    noteSuppressedError("history-compaction-commit.bridge-committed", error, "best-effort");
  }
}

/** Last resort when no bridge could be built: keep the newest messages behind a loss notice. */
export function dropIntermediateMessages(
  host: HistoryCompactionHost,
  messagesAtCompactStart: ReadonlySet<ProviderMessage>,
  requestedFallbackRecentMessages: number | undefined
): void {
  const fallbackRecentMessages = Math.max(12, Math.floor(requestedFallbackRecentMessages ?? 20));
  const liveAppended = host.messages.filter((message) => !messagesAtCompactStart.has(message));
  const base = host.messages.filter((message) => messagesAtCompactStart.has(message));
  const keepStart = Math.max(0, base.length - fallbackRecentMessages);
  const droppedCount = keepStart;
  const activeBriefIdx = findDroppedActiveBriefIndex([...base, ...liveAppended], keepStart);
  host.messages = [
    {
      role: "system",
      content: `[Context compaction failed — ${droppedCount} intermediate messages were dropped. Key context may be missing; re-read files if needed.]`
    },
    ...(activeBriefIdx >= 0 ? [base[activeBriefIdx]!] : []),
    ...reseatDroppedSkillBodies(base, keepStart, host.activeSkillIds?.()),
    ...windowFrom(base, keepStart),
    ...liveAppended
  ];
  host.payloadShrinkBackup = null;
  host.lastProviderPromptTokens = undefined;
  host.messageVersion++;
  host.historyStructureVersion++;
  host.cachedRequestMessages = undefined;
  recordStructuralCompactionBaseline(host);
  host.notifyContextRemoved("compaction", `${droppedCount} messages dropped (recovery)`);
}
