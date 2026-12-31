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
import type { HostImageLimits } from "../../../provider/host-image-limits.js";
import type { ServedUserContentState } from "./history-served-user-content.js";

/**
 * Share of the host's limits kept after an emergency elision, so the next break
 * is many screenshots away rather than one.
 * @provenance design
 */
const KEEP_SHARE = 0.5;

const AGING_REASON = "dropped to keep the request within the provider body limit";

function imageLoad(messages: readonly ProviderMessage[]): { chars: number; images: number } {
  const urls = messages.flatMap(({ content }) =>
    Array.isArray(content)
      ? content.flatMap((part) => (part.type === "image_url" ? [part.image_url.url] : []))
      : []
  );
  return { chars: urls.reduce((sum, url) => sum + url.length, 0), images: urls.length };
}

/**
 * Elide the oldest frozen images in one batch when the history carries more
 * than the host's `limits`, keeping the newest `KEEP_SHARE` of them (images
 * with no path to look at again count against the allowance but are never
 * elided). `protectedIndices` (the latest user
 * message and the pending-attachment anchor) keep their images, since a
 * pending merge would put them back. Returns the number of images elided.
 */
export function ageServedImages(
  history: ProviderMessage[],
  state: ServedUserContentState,
  protectedIndices: readonly number[],
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void,
  limits: HostImageLimits
): number {
  const maxImages = limits.maxImages ?? Number.POSITIVE_INFINITY;
  const total = imageLoad(history);
  if (total.chars <= limits.wireChars && total.images <= maxImages) return 0;
  const agable = history.filter((message) => imagesAreRecoverable(message.content));
  const agableLoad = imageLoad(agable);
  const kept = (limit: number, fixed: number): number =>
    Math.max(0, Math.floor(limit * KEEP_SHARE) - fixed);
  const planned = planImageElision(
    agable,
    kept(limits.wireChars, total.chars - agableLoad.chars),
    kept(maxImages, total.images - agableLoad.images)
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
