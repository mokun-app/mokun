/** The composer queue methods: clearing, rewording and steering a queued message. */

import {
  normalizeComposerQueueItem,
  withComposerQueueEditing
} from "../../agent/composer-queue.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

/** No id means "clear all"; an id that is present but unusable is a client bug, never "clear all". */
export function clearComposerQueue(
  deps: Pick<IpcServerDeps, "agentController">,
  params: unknown
): { success: boolean; reason?: string } {
  const rawId = (params as { id?: unknown } | undefined)?.id;
  const named = rawId !== undefined && rawId !== null;
  const id = named ? queueItemIdParam(params) : undefined;
  if (named && id === undefined) return { success: false, reason: "id must be a non-empty string" };
  deps.agentController.clearComposerQueue(id);
  return { success: true };
}

export function updateComposerQueue(
  deps: Pick<IpcServerDeps, "agentController" | "store">,
  params: unknown
): unknown {
  const text =
    typeof (params as { text?: unknown })?.text === "string"
      ? (params as { text: string }).text
      : "";
  const queue = deps.store.getState().composerQueue ?? [];
  const id = queueItemIdParam(params);
  const current = id === undefined ? queue[0] : queue.find((item) => item.id === id);
  if (!current) return { success: false, reason: "no queued message" };
  const { editing } = params as { editing?: unknown };
  if (typeof editing === "boolean") {
    deps.agentController.replaceComposerQueueItem(withComposerQueueEditing(current, editing));
    return { success: true };
  }
  const next = normalizeComposerQueueItem({
    text,
    id: current.id,
    now: current.queuedAt,
    ...(current.imageAttachmentIds ? { imageAttachmentIds: current.imageAttachmentIds } : {}),
    ...(current.documentAttachmentIds
      ? { documentAttachmentIds: current.documentAttachmentIds }
      : {}),
    ...(current.chatMcpServers ? { chatMcpServers: current.chatMcpServers } : {}),
    ...(current.commandHint !== undefined ? { commandHint: current.commandHint } : {}),
    ...(current.goal ? { goal: true } : {}),
    ...(current.steer ? { steer: true } : {}),
    ...(current.fromSession ? { fromSession: current.fromSession } : {}),
    ...(current.untrustedInput ? { untrustedInput: current.untrustedInput } : {})
  });
  if (!next) {
    deps.agentController.clearComposerQueue(current.id);
    return { success: true, cleared: true };
  }
  deps.agentController.replaceComposerQueueItem(next);
  return { success: true };
}

export function steerComposerQueue(
  deps: Pick<IpcServerDeps, "agentController">,
  params: unknown
): unknown {
  const id = queueItemIdParam(params);
  if (id === undefined) return { success: false, reason: "id is required" };
  const steered = deps.agentController.steerComposerQueue(id);
  return steered.ok ? { success: true } : { success: false, reason: steered.reason };
}

function queueItemIdParam(params: unknown): string | undefined {
  const id = (params as { id?: unknown } | undefined)?.id;
  return typeof id === "string" && id.trim() ? id : undefined;
}
