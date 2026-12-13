/**
 * Freeze provider-view multimodal user bodies once served.
 *
 * Image attachments merge into the last user message at request-build time.
 * When the next submit clears `pendingAttachments`, the stored text-only user
 * row must not revert — re-apply the served multimodal body until structure
 * changes.
 */
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

export interface ServedUserContentState {
  /** User message index in raw history → provider content last served. */
  servedUserContentByIndex: Map<number, NonNullable<ProviderMessage["content"]>>;
  servedUserContentStructureVersion: number;
  /** Bumped when the image ceiling elides served images — a sanctioned prefix rewrite for the guard. */
  imageAgingEpoch: number;
}

export function createServedUserContentState(): ServedUserContentState {
  return {
    servedUserContentByIndex: new Map(),
    servedUserContentStructureVersion: -1,
    imageAgingEpoch: 0
  };
}

export function resetServedUserContentForStructure(
  state: ServedUserContentState,
  structureVersion: number
): void {
  if (state.servedUserContentStructureVersion === structureVersion) return;
  state.servedUserContentByIndex.clear();
  state.servedUserContentStructureVersion = structureVersion;
}

export function noteServedUserContent(
  state: ServedUserContentState,
  userIndex: number,
  content: ProviderMessage["content"]
): void {
  if (userIndex < 0 || content === undefined) return;
  state.servedUserContentByIndex.set(userIndex, content);
}

export function restoreServedUserContentInHistory(
  history: ProviderMessage[],
  state: ServedUserContentState
): void {
  for (const [index, content] of state.servedUserContentByIndex) {
    const message = history[index];
    if (!message || message.role !== "user") continue;
    if (message.content === content) continue;
    history[index] = { ...message, content };
  }
}

export function findLastUserIndex(history: readonly ProviderMessage[]): number {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]?.role === "user") return i;
  }
  return -1;
}

export function userMessageHasImageContent(content: ProviderMessage["content"]): boolean {
  if (!Array.isArray(content)) return false;
  return content.some(
    (block) =>
      typeof block === "object" &&
      block !== null &&
      "type" in block &&
      (block as { type?: string }).type === "image_url"
  );
}
