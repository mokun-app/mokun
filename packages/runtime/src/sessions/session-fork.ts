/**
 * Fork a session prefix through a user message.
 *
 * Copies messages through that user bubble (inclusive) into a new session id.
 * Does not mutate the source. Do not mint a third transcript identity plane.
 */

export function sliceMessagesThroughUserMessage<T extends { id?: unknown; role?: unknown }>(
  messages: readonly T[],
  userMessageId: string
): T[] {
  const index = messages.findIndex(
    (message) => message.id === userMessageId && message.role === "user"
  );
  if (index < 0) {
    throw new Error("Unable to find the user message to fork from");
  }
  return messages.slice(0, index + 1);
}
