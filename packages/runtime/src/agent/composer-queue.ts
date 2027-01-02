/**
 * Composer follow-up queue — Codex-style.
 *
 * While a turn is generating, every new submit is APPENDED (FIFO, never
 * replaced). Each queued item can be promoted to "steer": the running agent
 * reads it at its next turn boundary and continues its current flow with it.
 * Only plain text is steerable (`composerSteerBlocker`). Items that were not
 * steered are sent one at a time once a run settles normally; a run the user
 * stopped leaves the queue untouched until the user sends or steers again.
 *
 * The queue is also the inbox of another conversation's message
 * (`agent/session/session-messages.ts`): it arrives steered, like a user's steer.
 */

import type { ComposerCommandHint } from "./commands.js";
import type { SendComposerOptions } from "./send-composer-options.js";
import type { SessionMessageOrigin } from "../contracts/store-message.js";
import type { NoticeArgs, NoticeKind } from "../contracts/notice-types.js";
import type { SubmitUntrustedInput } from "./provenance/untrusted-content-ledger.js";

export interface ComposerQueueItem {
  /** Stable id — clients address one item for edit / remove / steer. */
  id: string;
  text: string;
  imageAttachmentIds?: string[];
  documentAttachmentIds?: string[];
  chatMcpServers?: string[];
  /** Opaque command hint payload from the GUI (same shape as sendMessage). */
  commandHint?: unknown;
  goal?: boolean;
  queuedAt: number;
  /** User pressed Steer: inject into the running agent at the next turn boundary. */
  steer?: boolean;
  /**
   * Runtime-owned: may this item be injected into a running agent? Only plain
   * text can — clients render the Steer button from this flag, never re-derive it.
   */
  steerable: boolean;
  /** The user is changing its text: the queue waits here instead of sending it. */
  editing?: true;
  /** The user's UserPromptSubmit hook refused the last steer of this item. */
  steerBlockedReason?: string;
  /** Sent by another conversation (`send_session_message`), not typed by the user. */
  fromSession?: SessionMessageOrigin;
  /** A harness note for the user (`text` is its model-facing sentence): never starts a run, shown by its kind in the user's language. */
  notice?: { kind: NoticeKind; args: NoticeArgs };
  /** Outside content the starter declared (an agent run); such an item is never steered into a running turn. */
  untrustedInput?: SubmitUntrustedInput;
}

/** Why an item cannot be steered into a running agent. */
export type ComposerSteerBlocker =
  | "attachments_after_run"
  | "command_after_run"
  | "goal_after_run"
  | "mcp_servers_after_run"
  | "untrusted_input_after_run";

export interface ComposerSteerContext {
  /**
   * MCP servers the running submit already offers. An item asking for another
   * server needs the submit's tool setup, so it runs after the run. Omitted →
   * MCP pins are not checked (no run context known).
   */
  activeMcpServers?: ReadonlySet<string>;
}

/** A typed `/name …` (skill, builtin, command file, MCP prompt, `/goal`). */
const SLASH_COMMAND_RE = /^\/[^\s/]+(?:\s|$)/;

/**
 * Steering is plain text only. Everything a submit admits or resolves —
 * attachments, slash commands and command hints (skills, MCP prompts, command
 * files, `/compact`), `/goal`, new MCP servers — goes through
 * `send-composer` after the run, never as literal text into the live history.
 */
export function composerSteerBlocker(
  item: Pick<
    ComposerQueueItem,
    | "text"
    | "imageAttachmentIds"
    | "documentAttachmentIds"
    | "commandHint"
    | "goal"
    | "chatMcpServers"
    | "untrustedInput"
  >,
  context: ComposerSteerContext = {}
): ComposerSteerBlocker | undefined {
  // A steered text reaches the running turn without the run's declared outside
  // content, so such an item starts its own submit.
  if (item.untrustedInput) return "untrusted_input_after_run";
  if (item.imageAttachmentIds?.length || item.documentAttachmentIds?.length) {
    return "attachments_after_run";
  }
  if (item.commandHint !== undefined && item.commandHint !== null) return "command_after_run";
  if (SLASH_COMMAND_RE.test(item.text.trim())) return "command_after_run";
  if (item.goal) return "goal_after_run";
  const active = context.activeMcpServers;
  if (active && item.chatMcpServers?.some((server) => !active.has(server))) {
    return "mcp_servers_after_run";
  }
  return undefined;
}

/**
 * Re-stamp `steerable` against the live run context (enqueue / edit time). An
 * edit that turns a steered item into a command also drops its steer.
 */
export function withComposerSteerability(
  item: ComposerQueueItem,
  context: ComposerSteerContext = {}
): ComposerQueueItem {
  const steerable = composerSteerBlocker(item, context) === undefined;
  if (item.steerable === steerable && (steerable || !item.steer)) return item;
  const { steer, ...rest } = item;
  return { ...rest, steerable, ...(steerable && steer ? { steer } : {}) };
}

export type ComposerSendDisposition = "send" | "enqueue";

export function resolveComposerSendDisposition(generating: boolean): ComposerSendDisposition {
  return generating ? "enqueue" : "send";
}

let queueIdCounter = 0;

function nextQueueItemId(now: number): string {
  queueIdCounter = (queueIdCounter + 1) % 1_000_000;
  return `q_${now.toString(36)}_${queueIdCounter.toString(36)}`;
}

export function normalizeComposerQueueItem(raw: {
  text: string;
  imageAttachmentIds?: string[];
  documentAttachmentIds?: string[];
  chatMcpServers?: string[];
  commandHint?: unknown;
  goal?: boolean;
  now?: number;
  /** Keep an existing item's id (edit in place). */
  id?: string;
  steer?: boolean;
  fromSession?: SessionMessageOrigin;
  notice?: ComposerQueueItem["notice"];
  untrustedInput?: SubmitUntrustedInput;
}): ComposerQueueItem | null {
  // Another conversation's message is plain text: it pins no goal, invokes no
  // command, enables no MCP server and carries no attachment.
  const {
    imageAttachmentIds: _images,
    documentAttachmentIds: _documents,
    chatMcpServers: _servers,
    commandHint: _command,
    goal: _goal,
    ...plain
  } = raw;
  const input: typeof raw = raw.fromSession || raw.notice ? plain : raw;
  const text = input.text.trim();
  const imageAttachmentIds = compactIds(input.imageAttachmentIds);
  const documentAttachmentIds = compactIds(input.documentAttachmentIds);
  if (!text && imageAttachmentIds.length === 0 && documentAttachmentIds.length === 0) {
    if (!input.goal) return null;
  }
  const now = input.now ?? Date.now();
  return {
    id: input.id ?? nextQueueItemId(now),
    text: text || (input.goal ? "/goal" : ""),
    ...(imageAttachmentIds.length > 0 ? { imageAttachmentIds } : {}),
    ...(documentAttachmentIds.length > 0 ? { documentAttachmentIds } : {}),
    ...(Array.isArray(input.chatMcpServers) ? { chatMcpServers: input.chatMcpServers } : {}),
    ...(input.commandHint !== undefined ? { commandHint: input.commandHint } : {}),
    ...(input.goal ? { goal: true } : {}),
    ...(input.steer ? { steer: true } : {}),
    ...(input.fromSession ? { fromSession: input.fromSession } : {}),
    ...(input.notice ? { notice: input.notice } : {}),
    ...(input.untrustedInput ? { untrustedInput: input.untrustedInput } : {}),
    queuedAt: now,
    steerable:
      composerSteerBlocker({
        text,
        imageAttachmentIds,
        documentAttachmentIds,
        commandHint: input.commandHint,
        goal: input.goal === true,
        ...(input.untrustedInput ? { untrustedInput: input.untrustedInput } : {})
      }) === undefined
  };
}

/** The send options a queued item carries beyond its text and attachments. */
export function queuedItemSendOptions(
  item: Pick<
    ComposerQueueItem,
    "commandHint" | "chatMcpServers" | "goal" | "fromSession" | "untrustedInput"
  >
): Pick<
  SendComposerOptions,
  "commandHint" | "chatMcpServers" | "goal" | "fromSession" | "untrustedInput"
> {
  return {
    ...(item.commandHint ? { commandHint: item.commandHint as ComposerCommandHint } : {}),
    ...(item.chatMcpServers ? { chatMcpServers: item.chatMcpServers } : {}),
    ...(item.goal ? { goal: true } : {}),
    ...(item.fromSession ? { fromSession: item.fromSession } : {}),
    ...(item.untrustedInput ? { untrustedInput: item.untrustedInput } : {})
  };
}

/** FIFO append — a newer message never replaces an older one. */
export function appendComposerQueue(
  queue: readonly ComposerQueueItem[] | null | undefined,
  next: ComposerQueueItem
): ComposerQueueItem[] {
  return [...(queue ?? []), next];
}

/** Remove one item by id, or every item when `id` is omitted. */
export function removeComposerQueueItem(
  queue: readonly ComposerQueueItem[] | null | undefined,
  id?: string
): ComposerQueueItem[] {
  if (id === undefined) return [];
  return (queue ?? []).filter((item) => item.id !== id);
}

/** Replace one item in place (edit), keeping its position and id. */
export function replaceComposerQueueItem(
  queue: readonly ComposerQueueItem[] | null | undefined,
  item: ComposerQueueItem
): ComposerQueueItem[] {
  return (queue ?? []).map((existing) => (existing.id === item.id ? item : existing));
}

/** The item with the mark of an open editor set or lifted; its text stays. */
export function withComposerQueueEditing(
  item: ComposerQueueItem,
  editing: boolean
): ComposerQueueItem {
  const { editing: _editing, ...rest } = item;
  return editing ? { ...rest, editing: true } : rest;
}

export type SteerComposerQueueResult =
  | { ok: true; queue: ComposerQueueItem[] }
  | { ok: false; reason: "not_found" | ComposerSteerBlocker };

/**
 * Promote one item to steer. Plain text only (see {@link composerSteerBlocker});
 * everything else is sent after the run through the full submit pipeline.
 */
export function steerComposerQueueItem(
  queue: readonly ComposerQueueItem[] | null | undefined,
  id: string,
  context: ComposerSteerContext = {}
): SteerComposerQueueResult {
  const items = queue ?? [];
  const target = items.find((item) => item.id === id);
  if (!target) return { ok: false, reason: "not_found" };
  const blocker = composerSteerBlocker(target, context);
  if (blocker) return { ok: false, reason: blocker };
  return {
    ok: true,
    queue: items.map((item) => {
      if (item.id !== id) return item;
      const { steerBlockedReason: _reason, editing: _editing, ...rest } = item;
      return { ...rest, steer: true };
    })
  };
}

/**
 * A steered item the run could not take (hook block, run cancelled meanwhile)
 * goes back un-steered, at its original FIFO position (by `queuedAt`).
 */
export function requeueComposerQueueItem(
  queue: readonly ComposerQueueItem[] | null | undefined,
  item: ComposerQueueItem,
  steerBlockedReason?: string
): ComposerQueueItem[] {
  const { steer: _steer, steerBlockedReason: _previous, ...rest } = item;
  const restored: ComposerQueueItem = {
    ...rest,
    ...(steerBlockedReason ? { steerBlockedReason } : {})
  };
  const items = (queue ?? []).filter((existing) => existing.id !== item.id);
  const index = items.findIndex((existing) => existing.queuedAt > item.queuedAt);
  if (index < 0) return [...items, restored];
  return [...items.slice(0, index), restored, ...items.slice(index)];
}

/**
 * The item a flush sends next: the one the user steered while idle (send it
 * now), else a steered item the run finished before injecting, else FIFO head.
 */
export function nextComposerQueueFlushItem(
  queue: readonly ComposerQueueItem[] | null | undefined,
  preferredId?: string
): ComposerQueueItem | undefined {
  const items = queue ?? [];
  if (preferredId !== undefined) {
    const preferred = items.find((item) => item.id === preferredId);
    if (preferred) return preferred;
  }
  const runnable = items.filter((item) => !isPassiveQueueItem(item));
  return runnable.find((item) => item.steer) ?? runnable[0];
}

/**
 * An FYI from another session (`intent: "inform"`) never starts a run: it
 * waits steered for the next boundary of a run that is going on, and a run that
 * ends first settles it into the transcript (`flushComposerQueue`).
 */
export function isPassiveQueueItem(
  item: Pick<ComposerQueueItem, "fromSession" | "notice">
): boolean {
  return item.notice !== undefined || item.fromSession?.intent === "inform";
}

/** Whether a message waits that is still to be sent; it lives in the chat's memory only. */
export function hasUnsentComposerItems(
  queue: readonly ComposerQueueItem[] | null | undefined
): boolean {
  return queue?.some((item) => !isPassiveQueueItem(item)) ?? false;
}

/** Whether the running agent has a steered item waiting at its next boundary. */
export function hasSteeredComposerItems(
  queue: readonly ComposerQueueItem[] | null | undefined
): boolean {
  return (queue ?? []).some((item) => item.steer === true);
}

/** Split steered items (in queue order) from the rest. */
export function takeSteeredComposerItems(queue: readonly ComposerQueueItem[] | null | undefined): {
  steered: ComposerQueueItem[];
  rest: ComposerQueueItem[];
} {
  const steered: ComposerQueueItem[] = [];
  const rest: ComposerQueueItem[] = [];
  for (const item of queue ?? []) (item.steer ? steered : rest).push(item);
  return { steered, rest };
}

/**
 * Cancel: steered-but-not-injected items fall back to "send after the run".
 * Returns the same array when nothing was steered, so a Stop does not force a
 * queue patch (or a full state frame) for an unchanged queue.
 */
export function unsteerComposerQueue<Q extends readonly ComposerQueueItem[] | null | undefined>(
  queue: Q
): Q | ComposerQueueItem[] {
  if (!queue?.some((item) => item.steer && !isPassiveQueueItem(item))) return queue;
  return queue.map((item) => {
    if (!item.steer || isPassiveQueueItem(item)) return item;
    const { steer: _steer, ...rest } = item;
    return rest;
  });
}

export function shouldFlushComposerQueue(args: {
  generating: boolean;
  queue: readonly ComposerQueueItem[] | null | undefined;
  flushInFlight: boolean;
}): boolean {
  if (args.flushInFlight) return false;
  if (args.generating) return false;
  return (args.queue ?? []).some((item) => !isPassiveQueueItem(item));
}

function compactIds(ids: string[] | undefined): string[] {
  if (!Array.isArray(ids)) return [];
  return ids.filter((id) => typeof id === "string" && id.trim().length > 0);
}
