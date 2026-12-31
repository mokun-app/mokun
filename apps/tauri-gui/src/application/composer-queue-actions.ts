import type { ChatStore } from "./chat-store.js";
import type { ComposerQueueActions } from "./composer-queue.js";

/**
 * Keeps a queued message from being sent until the returned call. Bound to the chat on screen now:
 * an edit can end because the user opens another one.
 */
export function holdQueuedMessage(
  store: Pick<ChatStore, "executeRaw" | "getSnapshot">,
  id: string
): () => void {
  const { focusedSessionId } = store.getSnapshot();
  const options = focusedSessionId ? { sessionId: focusedSessionId } : {};
  const mark = (editing: boolean) =>
    store.executeRaw("updateComposerQueue", { id, editing }, options);
  const held = mark(true);
  return () => void held.then(() => mark(false));
}

/** Composer queue commands bound to `store` (Steer / edit / remove). */
export function composerQueueActionsFor(store: ChatStore): ComposerQueueActions {
  return {
    remove: (id) => store.clearQueue(id).then(() => {}),
    edit: (id, text) => store.updateQueuedMessage(id, text),
    hold: (id) => holdQueuedMessage(store, id),
    steer: (id) => store.steerQueuedMessage(id)
  };
}
