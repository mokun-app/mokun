/**
 * Compaction checkpoints: the stored counterpart of a committed context
 * bridge. The bridge lives at the head of the orchestrator's history; this
 * module carries what a cold start needs to rebuild that head — the summary
 * and the stored message the bridge stops at — and the pure helpers that find
 * both.
 */
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import { messageContentText } from "../provider/openai-provider-types.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type {
  CompactionCheckpoint,
  RetainedAnchor
} from "../contracts/compaction-checkpoint-types.js";
import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { truncate } from "../utils/text-utils.js";

export type {
  CompactionBridgeSource,
  CompactionCheckpoint,
  CompactionDigestSection,
  CompactionStatus,
  CompactionTrigger,
  RetainedAnchor
} from "../contracts/compaction-checkpoint-types.js";

const ANCHOR_TEXT_CHARS = 400; // @provenance cap
const STORE_HEAD_CHARS = 80;
/** Stored messages that may sit between two aligned retained messages. */
const MAX_ALIGNMENT_GAP = 8;

function normalizeHead(text: string, limit: number): string {
  return truncate(text.replace(/\s+/g, " ").trim(), limit, "");
}

/** Anchors of the model-history messages that survive a bridge. */
export function retainedAnchorsOf(retained: readonly ProviderMessage[]): RetainedAnchor[] {
  const anchors: RetainedAnchor[] = [];
  for (const message of retained) {
    if (message.role !== "user" && message.role !== "assistant" && message.role !== "tool") {
      continue;
    }
    const toolCallIds =
      message.role === "tool"
        ? message.tool_call_id
          ? [message.tool_call_id]
          : []
        : (message.tool_calls ?? []).map((call) => call.id);
    anchors.push({
      role: message.role,
      ...(toolCallIds.length > 0 ? { toolCallIds } : {}),
      text: normalizeHead(messageContentText(message.content), ANCHOR_TEXT_CHARS)
    });
  }
  return anchors;
}

function anchorMatches(anchor: RetainedAnchor, stored: StoreMessage): boolean {
  if (anchor.role !== stored.role) return false;
  if (anchor.role === "tool") {
    return anchor.toolCallIds?.[0] !== undefined && anchor.toolCallIds[0] === stored.toolCallId;
  }
  if (anchor.toolCallIds?.length) {
    const ids = new Set(stored.toolCalls?.map((call) => call.id));
    return anchor.toolCallIds.some((id) => ids.has(id));
  }
  const head = normalizeHead(authoredAnswerText(stored), STORE_HEAD_CHARS);
  return head.length > 0 && anchor.text.includes(head);
}

/**
 * `order` of the first stored message that corresponds to the retained region,
 * or null when the two cannot be aligned. `visibleStore` is the stored
 * transcript as the model sees it (`isModelVisibleStoreMessage`).
 *
 * The alignment walks both lists from the end: a retained message with no
 * stored twin is a provider-only injection (attachment context, steering) and
 * is skipped; a twin further back than `MAX_ALIGNMENT_GAP` is a coincidence of
 * equal text, not the same message. The re-seated active brief therefore falls
 * out unless it sits right next to the window.
 */
export function locateCheckpointBoundary(
  anchors: readonly RetainedAnchor[],
  visibleStore: readonly StoreMessage[]
): number | null {
  let cursor = visibleStore.length - 1;
  let boundary: StoreMessage | undefined;
  let matched = 0;
  for (let i = anchors.length - 1; i >= 0; i -= 1) {
    const anchor = anchors[i]!;
    const floor = Math.max(0, cursor - MAX_ALIGNMENT_GAP);
    let found = -1;
    for (let k = cursor; k >= floor; k -= 1) {
      if (anchorMatches(anchor, visibleStore[k]!)) {
        found = k;
        break;
      }
    }
    if (found < 0) continue;
    matched += 1;
    boundary = visibleStore[found]!;
    cursor = found - 1;
  }
  if (!boundary || matched * 2 < anchors.length) return null;
  return boundary.order;
}

/** The newest checkpoint a cold start can seed from. */
export function latestCompletedCheckpoint(
  messages: readonly StoreMessage[]
): (CompactionCheckpoint & { summary: string }) | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const checkpoint = messages[i]!.compaction;
    if (checkpoint?.status === "completed" && checkpoint.summary) {
      return { ...checkpoint, summary: checkpoint.summary };
    }
  }
  return undefined;
}

/** A checkpoint still `running` on disk belongs to a process that no longer exists. */
export function settleRestoredCheckpoint(checkpoint: CompactionCheckpoint): CompactionCheckpoint {
  return checkpoint.status === "running" ? { ...checkpoint, status: "failed" } : checkpoint;
}
