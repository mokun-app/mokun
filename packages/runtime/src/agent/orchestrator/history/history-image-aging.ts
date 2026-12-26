/**
 * Emergency ceiling on the data URLs of served images. Images enter history
 * only as frozen multimodal user bodies (`history-served-user-content.ts`) and
 * stay byte-identical in every later request: eliding one rewrites everything
 * after it, and a hybrid-recurrent server then re-prefills from an early
 * checkpoint (minutes), while carrying the bytes costs seconds of time to first
 * token. So old images leave only with compaction, which breaks the prefix
 * anyway (`resetServedUserContentForStructure`). This pass is the one other
 * exit: a request about to outgrow what a serving side accepts.
 */
import type {
  MessageContentImageUrl,
  ProviderMessage
} from "../../../provider/openai-provider-types.js";
import {
  elideImageParts,
  imagesAreRecoverable,
  planImageElision
} from "./history-payload-shrink.js";
import type { ContextRemovalKind } from "../../turn/history/history-manager-types.js";
import type { ServedUserContentState } from "./history-served-user-content.js";

/**
 * Data-URL chars of served images above which the oldest are elided in one
 * batch. Bodies of 19-21 MB were served without error and the tightest hosted
 * request limit (Anthropic Messages, 32 MB) leaves ~8 MB for text and tools.
 * @provenance external — 32 MB request-size limit of the Anthropic Messages API
 * (OpenAI-compatible hosts allow 50 MB or more), minus ~8 MB for text and tools.
 */
export const IMAGE_WIRE_CEILING_CHARS = 24_000_000;

/**
 * Data-URL chars kept after an emergency elision: half the ceiling, so the next
 * break is ~17 screenshots away rather than one.
 * @provenance derived
 */
export const IMAGE_WIRE_KEEP_CHARS = IMAGE_WIRE_CEILING_CHARS / 2;

const AGING_REASON = "dropped to keep the request within the provider body limit";

function imageChars(content: ProviderMessage["content"]): number {
  if (!Array.isArray(content)) return 0;
  return content.reduce(
    (sum, part) => sum + (part.type === "image_url" ? part.image_url.url.length : 0),
    0
  );
}

/**
 * Elide the oldest frozen images when the history carries more than
 * `IMAGE_WIRE_CEILING_CHARS` of data URL, keeping the newest
 * `IMAGE_WIRE_KEEP_CHARS` (images with no path to look at again count against
 * the allowance but are never elided). `protectedIndices` (the latest user
 * message and the pending-attachment anchor) keep their images, since a
 * pending merge would put them back. Returns the number of images elided.
 */
export function ageServedImages(
  history: ProviderMessage[],
  state: ServedUserContentState,
  protectedIndices: readonly number[],
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void
): number {
  const total = history.reduce((sum, message) => sum + imageChars(message.content), 0);
  if (total <= IMAGE_WIRE_CEILING_CHARS) return 0;
  const agable = history.filter((message) => imagesAreRecoverable(message.content));
  const agableChars = agable.reduce((sum, message) => sum + imageChars(message.content), 0);
  const planned = planImageElision(
    agable,
    Math.max(0, IMAGE_WIRE_KEEP_CHARS - (total - agableChars))
  );
  let elided = 0;
  for (const [index, content] of state.servedUserContentByIndex) {
    const message = history[index];
    if (!message || !Array.isArray(content) || protectedIndices.includes(index)) continue;
    const parts = content.filter(
      (part): part is MessageContentImageUrl => part.type === "image_url" && planned.has(part)
    );
    if (parts.length === 0) continue;
    const next = elideImageParts(content, new Set(parts), AGING_REASON);
    state.servedUserContentByIndex.set(index, next);
    history[index] = { ...message, content: next };
    elided += parts.length;
  }
  if (elided > 0) {
    state.imageAgingEpoch++;
    notifyContextRemoved("retention", `${elided} older image(s) elided to bound the request body`);
  }
  return elided;
}
