/** The changes of the newest answer that made any, as its files-changed card would review them. */

import { readCachedChatMessage, type ChatMessage } from "../domain/presentation.js";
import type { ChangesReview } from "./changes-review.js";
import { collectDiffHydrationSources } from "./diff-apply-plane.js";

export type LatestChanges = Omit<ChangesReview, "id"> & { answerId: string };

/** Read from the transcript itself: a row off screen need not have drawn its card. */
export function latestChanges(wire: readonly unknown[]): LatestChanges | null {
  const messages = wire.flatMap((value) => readCachedChatMessage(value) ?? []);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const answer = messages[index] as ChatMessage;
    const files = answer.turnPresentation?.filesChanged?.files;
    if (answer.role !== "assistant" || !files || files.length === 0) continue;
    const asked = messages.slice(0, index).findLast((message) => message.role === "user");
    return {
      answerId: answer.id,
      files,
      checkpointRunId: asked?.checkpointRunId || null,
      hydrationSources: collectDiffHydrationSources(
        messages,
        asked?.order ?? Number.NEGATIVE_INFINITY,
        answer.order
      ),
      focus: null
    };
  }
  return null;
}
