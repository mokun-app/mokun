/**
 * Which actions a transcript row offers. Every client paints exactly this
 * list (plus its own copy button, which needs no runtime fact) and none keeps
 * a rule copy; the one fact left to them is `generating`, because the runtime
 * refuses them all while a run is in flight (regenerate / edit / rewind in
 * `ipc/processors/generation-processor.ts`, fork in `doForkSession`) and a
 * flip of it must not rewrite every row of the transcript on the wire.
 */

import type { StoreMessage } from "../../contracts/store-message.js";
import type { MessageActionKind } from "../../contracts/store-message.js";

export interface MessageActionScope {
  /** Code chats rewind a message; chat chats regenerate the latest answer. */
  surface: "chat" | "code";
  /** A fork would keep what an incognito chat may not (`doForkSession`). */
  incognito: boolean;
  /** The rows are a page of a longer transcript: rows before / after it exist. */
  earlierRows?: boolean;
  laterRows?: boolean;
  /** The notice row of a restored checkpoint that can still be undone. */
  rewindUndoRow?: string | undefined;
}

/** A chat runtime is the one that serves chat files (`IpcServerDeps.resolveChatProjectRoots`). */
export function runtimeSurface(deps: { resolveChatProjectRoots?: unknown }): "chat" | "code" {
  return deps.resolveChatProjectRoots === undefined ? "code" : "chat";
}

function isConversationRow(message: StoreMessage): boolean {
  return (
    (message.role === "user" || message.role === "assistant") && message.audience !== "control"
  );
}

function hasMedia(message: StoreMessage): boolean {
  return (
    (message.attachmentPaths?.length ?? 0) > 0 || (message.documentAttachments?.length ?? 0) > 0
  );
}

/** Actions per row id; rows that offer none are absent. */
export function messageActionsById(
  messages: readonly StoreMessage[],
  scope: MessageActionScope
): Map<string, MessageActionKind[]> {
  const result = new Map<string, MessageActionKind[]>();
  let latestIndex = -1;
  if (scope.laterRows !== true) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (isConversationRow(messages[i]!)) {
        latestIndex = i;
        break;
      }
    }
  }
  let precedingUser: StoreMessage | null = null;
  messages.forEach((message, index) => {
    if (!isConversationRow(message)) return;
    const actions: MessageActionKind[] = [];
    if (message.role === "user") {
      if (message.text.trim().length > 0) {
        actions.push("edit");
        if (!scope.incognito) actions.push("fork");
      }
      if (scope.surface === "code" && message.checkpointRunId) actions.push("rewind");
      precedingUser = message;
    } else if (precedingUser !== null || scope.earlierRows === true) {
      // The latest answer is regenerated from its own user message, which
      // must still have something to send again (`regenerateResponse`).
      const regenerates =
        scope.surface === "chat" &&
        index === latestIndex &&
        (precedingUser === null || precedingUser.text.trim().length > 0 || hasMedia(precedingUser));
      if (regenerates) actions.push("regenerate");
      else if (!scope.incognito) actions.push("fork");
    }
    if (actions.length > 0) result.set(message.id, actions);
  });
  if (scope.rewindUndoRow) result.set(scope.rewindUndoRow, ["undoRewind"]);
  return result;
}

const decorated = new WeakMap<object, { key: string; row: StoreMessage }>();
const decoratedRows = new WeakMap<
  object,
  { actions: ReadonlyMap<string, MessageActionKind[]>; result: StoreMessage[] }
>();

/**
 * `rows` with their `actions` set. A row keeps its object identity while its
 * list is unchanged, and the array while neither input changed: the patch
 * differ compares both by reference.
 */
export function withMessageActions(
  rows: StoreMessage[],
  actions: ReadonlyMap<string, MessageActionKind[]>
): StoreMessage[] {
  const held = decoratedRows.get(rows);
  if (held && held.actions === actions) return held.result;
  const result = rows.map((row) => {
    const kinds = actions.get(row.id);
    if (!kinds) return row;
    const key = kinds.join(",");
    const before = decorated.get(row);
    if (before && before.key === key) return before.row;
    const next = { ...row, actions: kinds };
    decorated.set(row, { key, row: next });
    return next;
  });
  decoratedRows.set(rows, { actions, result });
  return result;
}

export type { MessageActionKind };
