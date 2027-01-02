/**
 * The user's "Undo" of a restored checkpoint: the files and the conversation as
 * they were before it. The notice the restore wrote offers it until the next
 * message; the conversation is held in memory, so it ends when the runtime quits.
 */

import type { StoreMessage } from "../../contracts/store-message.js";
import type { TodoItem } from "../../contracts/todo-types.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcGenerationMethods } from "../protocol/generation.js";
import { changedRefusal } from "./checkpoint-changed-refusal.js";

type Store = IpcServerDeps["store"];
export type UndoRewindParams = IpcGenerationMethods["undoRewind"]["params"];

/** The conversation a restore cut. */
interface CutConversation {
  messages: StoreMessage[];
  todos: TodoItem[];
  /** Puts the model-facing history back. */
  restoreHistory: () => void;
  /** False when the cut turns changed no file: then only the conversation comes back. */
  filesRestored: boolean;
  /** The message the restore put back into the composer. */
  draft?: string;
}

interface PendingUndo extends CutConversation {
  /** The restore's notice row, which offers the undo. */
  noticeId: string;
}

const pendingByStore = new WeakMap<Store, PendingUndo>();

/** Remembers the conversation a restore cut; called once its notice is written. */
export function offerRewindUndo(store: Store, cut: CutConversation): void {
  const notice = store
    .getState()
    .messages.findLast((message) => message.noticeKind === "checkpoint_restored");
  if (notice) pendingByStore.set(store, { ...cut, noticeId: notice.id });
}

/** The row that offers the undo, or undefined once a later message went out. */
export function rewindUndoRow(store: Store): string | undefined {
  const pending = pendingByStore.get(store);
  if (!pending) return undefined;
  const { messages } = store.getState();
  const at = messages.findIndex((message) => message.id === pending.noticeId);
  const stands = at >= 0 && !messages.slice(at).some((message) => message.role === "user");
  if (!stands) pendingByStore.delete(store);
  return stands ? pending.noticeId : undefined;
}

export function undoRewind(
  deps: Pick<IpcServerDeps, "checkpointManager" | "persistSession" | "store">,
  params: UndoRewindParams
): IpcGenerationMethods["undoRewind"]["result"] {
  const { checkpointManager: manager, store } = deps;
  if (store.getState().generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }
  const gone = { success: false, reason: "This restore can no longer be undone." };
  const pending = rewindUndoRow(store) ? pendingByStore.get(store) : undefined;
  if (!pending || !manager) return gone;
  const changed = params?.onChanged === "overwrite" ? [] : manager.changedSinceRewind();
  if (changed.length > 0) return changedRefusal(changed);

  const undone = manager.undoRewind();
  if (!undone && pending.filesRestored) return gone;
  pendingByStore.delete(store);
  store.setState((prev) => ({
    ...prev,
    messages: pending.messages,
    todos: pending.todos
  }));
  pending.restoreHistory();
  deps.persistSession?.();
  return {
    success: true,
    filesRestored: undone?.restored.length ?? 0,
    ...(pending.draft ? { draft: pending.draft } : {}),
    ...(undone?.errors.length ? { errors: undone.errors } : {})
  };
}
