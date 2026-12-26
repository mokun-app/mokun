/**
 * State transitions of the compaction checkpoint row (`context_compacted`):
 * one transcript row per compaction, opened when the work starts and updated
 * in place when the bridge commits or the work ends without one.
 */
import type { AgentState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  locateCheckpointBoundary,
  type CompactionBridgeSource,
  type CompactionCheckpoint,
  type CompactionTrigger,
  type RetainedAnchor
} from "../../sessions/compaction-checkpoint.js";
import { buildCompactionDigest } from "../../sessions/compaction-digest.js";
import { capMessages } from "./agent-store-reducers.js";
import { isModelVisibleStoreMessage } from "../history-utils.js";
import { compactionRowFields } from "../../sessions/compaction-row.js";

type MessageMeta = { id: string; order: number; createdAt: number };

export type CompactionChange =
  | { kind: "begin"; trigger: CompactionTrigger }
  | {
      kind: "commit";
      trigger: CompactionTrigger;
      summary: string;
      bridgeSource: CompactionBridgeSource;
      replacedMessages: number;
      retained: readonly RetainedAnchor[];
    }
  | { kind: "settle" };

function rowFor(
  base: Pick<StoreMessage, "id" | "order" | "createdAt"> & Partial<StoreMessage>,
  checkpoint: CompactionCheckpoint
): StoreMessage {
  return {
    ...base,
    id: base.id,
    order: base.order,
    createdAt: base.createdAt,
    role: "system",
    noticeKind: "context_compacted",
    ...compactionRowFields(checkpoint)
  };
}

function newestRunningIndex(messages: readonly StoreMessage[]): number {
  return messages.findLastIndex((message) => message.compaction?.status === "running");
}

function replaceAt(prev: AgentState, index: number, row: StoreMessage): AgentState {
  const messages = prev.messages.slice();
  messages[index] = row;
  return { ...prev, messages };
}

export function applyCompactionChange(
  prev: AgentState,
  meta: MessageMeta,
  change: CompactionChange
): AgentState {
  const running = newestRunningIndex(prev.messages);
  switch (change.kind) {
    case "begin": {
      if (running >= 0) return prev;
      const row = rowFor(meta, { status: "running", trigger: change.trigger });
      return { ...prev, messages: capMessages([...prev.messages, row]) };
    }
    case "settle": {
      if (running < 0) return prev;
      const row = prev.messages[running]!;
      return replaceAt(prev, running, rowFor(row, { ...row.compaction!, status: "failed" }));
    }
    case "commit": {
      const boundaryOrder = locateCheckpointBoundary(
        change.retained,
        prev.messages.filter(isModelVisibleStoreMessage)
      );
      const digest = buildCompactionDigest(change.summary);
      const checkpoint: CompactionCheckpoint = {
        status: "completed",
        trigger: change.trigger,
        summary: change.summary,
        ...(digest.length > 0 ? { digest } : {}),
        bridgeSource: change.bridgeSource,
        replacedMessages: change.replacedMessages,
        ...(boundaryOrder === null ? {} : { boundaryOrder })
      };
      if (running < 0) {
        return { ...prev, messages: capMessages([...prev.messages, rowFor(meta, checkpoint)]) };
      }
      return replaceAt(prev, running, rowFor(prev.messages[running]!, checkpoint));
    }
  }
}
