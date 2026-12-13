/**
 * Wire/storage shape of a compaction checkpoint. Types only: the store message
 * type imports this, so the logic in `compaction-checkpoint.ts` stays out of
 * the type graph of `agent-store-types.ts`.
 */

export type CompactionTrigger = "auto" | "manual" | "overflow";

export type CompactionStatus = "running" | "completed" | "failed";

/** How the committed bridge text was produced. */
export type CompactionBridgeSource = "append-turn" | "deterministic";

/** One headed block of the display digest of a bridge (clients draw it, never parse the markdown). */
export interface CompactionDigestSection {
  /** The section heading verbatim from the bridge ("Goal", "Done", …). */
  heading: string;
  /** Its bullets verbatim, without the bridge's empty markers or repeats of an earlier item. */
  items: string[];
  /** Items are identifiers (file paths, tool receipts, fidelity anchors): clients set them as code. Omitted when false. */
  code?: true;
}

/**
 * The record a `context_compacted` transcript row carries (`StoreMessage.compaction`).
 * The row is the checkpoint: it is saved with the transcript, so a rewind that
 * removes the row removes the checkpoint with it.
 */
export interface CompactionCheckpoint {
  status: CompactionStatus;
  trigger: CompactionTrigger;
  /** The bridge text exactly as committed to model history (without the bridge header). */
  summary?: string;
  /** Display-only digest of `summary` (never model history); present only on a completed checkpoint with at least one section. */
  digest?: CompactionDigestSection[];
  bridgeSource?: CompactionBridgeSource;
  /**
   * `StoreMessage.order` of the first stored message the bridge did not
   * replace. `order`, not `id`: ids are re-minted on every restore.
   */
  boundaryOrder?: number;
  /** Model-history messages the bridge replaced. */
  replacedMessages?: number;
}

/**
 * What the orchestrator knows about one retained model-history message, enough
 * to find its stored counterpart (provider messages carry no store link).
 */
export interface RetainedAnchor {
  role: "user" | "assistant" | "tool";
  /** Tool call ids: the calls of an assistant message, or the call a tool result answers. */
  toolCallIds?: string[];
  /** Normalized head of the text, empty when the message has none. */
  text: string;
}
