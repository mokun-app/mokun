/** The transcript actions the runtime offers on a row (`agent/presentation/message-actions.ts`). */

const MESSAGE_RUNTIME_ACTIONS = ["regenerate", "edit", "fork", "rewind", "undoRewind"] as const;

export type MessageRuntimeAction = (typeof MESSAGE_RUNTIME_ACTIONS)[number];

/** The actions this build knows; a newer runtime may offer more. */
export function readRuntimeActions(value: unknown): MessageRuntimeAction[] {
  if (!Array.isArray(value)) return [];
  return value.filter((action): action is MessageRuntimeAction =>
    MESSAGE_RUNTIME_ACTIONS.includes(action)
  );
}
