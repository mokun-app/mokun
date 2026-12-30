/**
 * Arrow keys in the composer bring back sent messages: up goes further back,
 * down forward again and past the newest one to the empty field. It only steps
 * while the field holds exactly what was recalled, so an edited text keeps the
 * arrows for its caret.
 */

export interface SentMessage {
  id: string;
  /** The wire text; a preview when `textDeferred`. */
  text: string;
  textDeferred?: boolean;
}

/** Where the field stands in the history, and the text that was put there. */
export interface Recall {
  index: number;
  text: string;
}

/** Oldest first; empty messages and direct repeats left out. */
export function recallHistory<T extends SentMessage>(sent: readonly T[]): T[] {
  const history: T[] = [];
  for (const message of sent) {
    if (message.text.trim() === "") continue;
    const before = history[history.length - 1];
    // Two cut previews may read alike while their bodies differ.
    if (before && !message.textDeferred && !before.textDeferred && before.text === message.text) {
      continue;
    }
    history.push(message);
  }
  return history;
}

/** The entry the arrow leads to, "empty" past the newest, null when the arrow is the caret's. */
export function recallStep(
  count: number,
  recall: Recall | null,
  draft: string,
  direction: "older" | "newer"
): number | "empty" | null {
  if (draft === "") return direction === "older" && count > 0 ? count - 1 : null;
  if (!recall || recall.text !== draft) return null;
  if (direction === "older") return Math.max(0, Math.min(recall.index, count) - 1);
  return recall.index + 1 < count ? recall.index + 1 : "empty";
}
