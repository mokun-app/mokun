/**
 * Composer follow-up queue — read side of the runtime `AgentState.composerQueue`
 * (FIFO array; `packages/runtime/src/agent/composer-queue.ts`). While a run
 * generates, every send is appended; each item can be removed, edited in place,
 * or promoted to steer (the running agent reads it at its next turn boundary).
 *
 * Arrives in full snapshots and as a patchable `statePatch` key (both decode
 * through `readComposerQueue`). Older runtimes sent one optional item (object)
 * or plain text; both decode to a one-item list whose `id` is null, so actions
 * address it without an id (the legacy runtime's single slot) and steering
 * stays unavailable.
 *
 * Whether an item may be steered is runtime-owned (`steerable`); the client
 * renders it and never re-derives the rule from attachments or text.
 */
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface ComposerQueueItemView {
  /** Runtime item id; null for a legacy single-slot payload. */
  id: string | null;
  text: string;
  /** Images + documents riding with the item (display only). */
  attachmentCount: number;
  /**
   * Runtime verdict: false when the item must run through the full submit
   * pipeline after the run. Absent on the wire (older runtime) → true.
   */
  steerable: boolean;
  /** The user's submit hook blocked a steer; the item went back un-steered. */
  steerBlockedReason: string | null;
  /** User pressed Steer; the agent picks it up at its next turn boundary. */
  steer: boolean;
  goal: boolean;
  queuedAt: number;
}

/** Queue commands; `id` null addresses a legacy runtime's single slot. */
export interface ComposerQueueActions {
  remove: (id: string | null) => Promise<void>;
  edit: (id: string | null, text: string) => Promise<boolean>;
  /** Keeps a message from being sent while it is edited; the returned call lets it go again. */
  hold: (id: string) => () => void;
  steer: (id: string) => Promise<{ success: boolean; reason?: string }>;
}

export const EMPTY_COMPOSER_QUEUE: ReadonlyArray<ComposerQueueItemView> = Object.freeze([]);

export type ComposerQueueSteerBlock = "after_run" | "steering" | "unsupported";

/** Why Steer is unavailable for `item`, or null when it can be steered. */
export function composerQueueSteerBlock(
  item: ComposerQueueItemView
): ComposerQueueSteerBlock | null {
  if (item.id === null) return "unsupported";
  if (item.steer) return "steering";
  if (!item.steerable) return "after_run";
  return null;
}

/** Tooltip copy for a disabled Steer button. */
export function composerQueueSteerHint(block: ComposerQueueSteerBlock | null): string {
  switch (block) {
    case "after_run":
      return uiText("app.domain.queue.afterRun");
    case "steering":
      return uiText("app.domain.queue.steering");
    case "unsupported":
      return uiText("app.domain.queue.unsupported");
    case null:
      return uiText("app.domain.queue.steerNow");
  }
}

/** Runtime `steerComposerQueue` refusal reason → user-facing copy. */
export function composerQueueSteerFailure(reason: string | undefined): string {
  switch (reason) {
    case "attachments_after_run":
      return uiText("app.domain.queue.attachmentsAfterRun");
    case "command_after_run":
      return uiText("app.domain.queue.commandAfterRun");
    case "goal_after_run":
      return uiText("app.domain.queue.goalAfterRun");
    case "mcp_servers_after_run":
      return uiText("app.domain.queue.mcpAfterRun");
    case "not_found":
      return uiText("app.domain.queue.notFound");
    default:
      return reason
        ? uiText("app.domain.queue.failedReason", { reason })
        : uiText("app.domain.queue.failed");
  }
}

function idCount(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.filter((id) => typeof id === "string" && id.length > 0).length;
}

function readItem(raw: unknown, legacy: boolean): ComposerQueueItemView | null {
  if (typeof raw === "string") {
    return {
      id: null,
      text: raw,
      attachmentCount: 0,
      steerable: true,
      steerBlockedReason: null,
      steer: false,
      goal: false,
      queuedAt: 0
    };
  }
  if (!isRecord(raw)) return null;
  const id = !legacy && typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  if (!legacy && id === null) return null;
  return {
    id,
    text: typeof raw.text === "string" ? raw.text : "",
    attachmentCount: idCount(raw.imageAttachmentIds) + idCount(raw.documentAttachmentIds),
    steerable: raw.steerable !== false,
    steerBlockedReason:
      typeof raw.steerBlockedReason === "string" && raw.steerBlockedReason.trim().length > 0
        ? raw.steerBlockedReason
        : null,
    steer: raw.steer === true,
    goal: raw.goal === true,
    queuedAt: typeof raw.queuedAt === "number" ? raw.queuedAt : 0
  };
}

function sameItem(a: ComposerQueueItemView, b: ComposerQueueItemView): boolean {
  return (
    a.id === b.id &&
    a.text === b.text &&
    a.attachmentCount === b.attachmentCount &&
    a.steerable === b.steerable &&
    a.steerBlockedReason === b.steerBlockedReason &&
    a.steer === b.steer &&
    a.goal === b.goal &&
    a.queuedAt === b.queuedAt
  );
}

/**
 * Decode `composerQueue` from a snapshot or patch. Returns `previous` when nothing
 * changed so the view keeps its reference (no re-render).
 */
export function readComposerQueue(
  raw: unknown,
  previous: ReadonlyArray<ComposerQueueItemView> = EMPTY_COMPOSER_QUEUE
): ReadonlyArray<ComposerQueueItemView> {
  let next: ComposerQueueItemView[];
  if (Array.isArray(raw)) {
    next = raw
      .map((item) => readItem(item, false))
      .filter((item): item is ComposerQueueItemView => item !== null);
  } else {
    // Legacy single slot: object or plain text; null/absent = empty.
    const item = raw === null || raw === undefined ? null : readItem(raw, true);
    next = item ? [item] : [];
  }
  if (next.length === 0) return previous.length === 0 ? previous : EMPTY_COMPOSER_QUEUE;
  if (next.length === previous.length && next.every((item, i) => sameItem(item, previous[i]!))) {
    return previous;
  }
  return next;
}
