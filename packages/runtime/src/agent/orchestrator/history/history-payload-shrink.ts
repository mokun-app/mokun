/**
 * Payload-shrink / retention ladder for HistoryManager.
 * Split out of `history-manager.ts` — temporary in-place trims to fit one
 * oversize provider request without permanently destroying session history.
 */
import {
  imageOmittedNotice,
  isImageOmittedNotice
} from "../../../models/vision-serving-capability.js";
import type {
  MessageContent,
  MessageContentImageUrl,
  MessageContentText,
  ProviderMessage
} from "../../../provider/openai-provider-types.js";
import { isWorkspaceVisionImagePath } from "../../../tools/tool-result-vision.js";
import { graphemeCutIndex } from "../../../utils/text-segmentation.js";
import type { StickyCompactionSummary } from "../../compaction-watermark.js";
import {
  findDroppedActiveBriefIndex,
  reseatDroppedSkillBodies,
  windowFrom,
  type HistoryOptimizationCheckpoint
} from "../../turn/history/history-aging-policy.js";
import {
  CONTEXT_BRIDGE_HEADER,
  isContextBridgeMessage,
  RETAINED_HISTORY_MARKER,
  type ContextRemovalKind
} from "../../turn/history/history-manager-types.js";

export interface PayloadShrinkBackup {
  original: ProviderMessage[];
  postShrink: Set<ProviderMessage>;
  /** Set after the shrunk view was served to the provider — restore must commit instead. */
  servedToProvider?: boolean;
}

export interface PayloadShrinkMutableState {
  messages: ProviderMessage[];
  payloadShrinkBackup: PayloadShrinkBackup | null;
  stickyCompactionSummary: StickyCompactionSummary | null;
  messageVersion: number;
  historyStructureVersion: number;
  cachedRequestMessages: ProviderMessage[] | undefined;
  optimizationCheckpoint: HistoryOptimizationCheckpoint | null;
  lastProviderPromptTokens: number | undefined;
  /** The conversation's active skills; a reducer re-seats only their bodies. */
  activeSkillIds?: (() => ReadonlySet<string> | undefined) | undefined;
}

export function beginPayloadShrinkBackup(state: PayloadShrinkMutableState): void {
  const backup = state.payloadShrinkBackup;
  if (!backup) {
    state.payloadShrinkBackup = { original: [...state.messages], postShrink: new Set() };
    return;
  }
  // The next shrink replaces `postShrink`: what was appended since the last one
  // joins the originals first, or a restore would not know it was new.
  backup.original.push(...state.messages.filter((message) => !backup.postShrink.has(message)));
}

export function replaceMessagesPreservingCalibration(
  state: PayloadShrinkMutableState,
  messages: ProviderMessage[]
): void {
  state.messages = messages;
  state.messageVersion++;
  state.historyStructureVersion++;
  state.cachedRequestMessages = undefined;
}

export function markPayloadShrinkServed(state: PayloadShrinkMutableState): void {
  if (!state.payloadShrinkBackup) return;
  state.payloadShrinkBackup.servedToProvider = true;
}

export function restoreShrunkPayloadHistory(state: PayloadShrinkMutableState): boolean {
  const backup = state.payloadShrinkBackup;
  if (!backup) return false;
  if (backup.servedToProvider) {
    return commitPayloadShrinkAsDurable(state);
  }
  state.payloadShrinkBackup = null;
  const appended = state.messages.filter((message) => !backup.postShrink.has(message));
  // Do not route through setHistory — that clears the provider token floor
  // and model-bridge epoch the session just paid to learn.
  replaceMessagesPreservingCalibration(state, [...backup.original, ...appended]);
  return true;
}

export function commitPayloadShrinkAsDurable(state: PayloadShrinkMutableState): boolean {
  if (!state.payloadShrinkBackup) return false;
  state.payloadShrinkBackup = null;
  return true;
}

export function retainRecentMessagesForPayload(
  state: PayloadShrinkMutableState,
  reason: string,
  recentMessages: number,
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void,
  options?: { minMessages?: number }
): void {
  const minMessages = options?.minMessages ?? 8;
  const keep = Math.max(minMessages, Math.floor(recentMessages));
  if (state.messages.length <= keep) return;
  beginPayloadShrinkBackup(state);
  const droppedCount = state.messages.length - keep;
  state.lastProviderPromptTokens = undefined;
  /**
   * The active task must survive every rung of the ladder.
   *
   * Retention cuts purely positionally, and in a code-mode tool loop 50+ raw
   * messages easily sit between the user's request and the current end, so
   * `keep` of 18 → 10 → 6 → nuclear would drop it (as
   * `shrinkMessagesForProviderPayload` protects `lastUserIdx`). Without it the
   * model works on tool results with no brief,
   * while the done gates still measure against `loopCtx.userMessage`: the
   * thing being measured and the thing the model can see diverge.
   */
  // Drop a marker that survived inside the kept window — two identical markers
  // in a row say nothing extra and shift every index behind them.
  const headBridge = isContextBridgeMessage(state.messages[0]) ? state.messages[0]! : null;
  // Keep the head bridge at index 0 so system+tools+bridge stay a warm
  // prefix; only the post-bridge tail is trimmed.
  const keepStart = headBridge
    ? Math.max(1, state.messages.length - Math.max(0, keep - 1))
    : state.messages.length - keep;
  const activeBriefIdx = findDroppedActiveBriefIndex(state.messages, keepStart);
  const activeBrief = activeBriefIdx >= 0 ? state.messages[activeBriefIdx]! : null;
  const retained = windowFrom(state.messages, keepStart).filter(
    (message) => message !== headBridge && message.content !== RETAINED_HISTORY_MARKER
  );
  // Re-seat the active task right behind the head marker/bridge if the cut
  // dropped it. Costs one message on the rung where the model would otherwise
  // have lost its brief entirely.
  state.messages = [
    headBridge ?? { role: "system", content: RETAINED_HISTORY_MARKER },
    ...(activeBrief ? [activeBrief] : []),
    ...reseatDroppedSkillBodies(state.messages, keepStart, state.activeSkillIds?.()),
    ...retained
  ];
  state.payloadShrinkBackup!.postShrink = new Set(state.messages);
  // Retention rewrites the compacted region — sticky summary is stale.
  state.stickyCompactionSummary = null;
  state.messageVersion++;
  state.historyStructureVersion++;
  state.cachedRequestMessages = undefined;
  notifyContextRemoved("retention", `${droppedCount} raw messages: ${reason}`);
}

/**
 * Fit the history under one oversize provider request. `limit` is the wire
 * budget in chars: one message's text (grapheme-safe cut, the longest text
 * parts first) and, across the whole history, the image data URLs.
 *
 * Images go before text, oldest first: they are kept newest-first until
 * `limit` chars of data URL are spent, and every older one becomes an
 * `imageOmittedNotice` text part naming the paths its message lists. The
 * latest user message's text is never cut; its images compete in the same
 * newest-first order. A message whose text and surviving images still exceed
 * `limit` loses its own oldest images before any of its text is cut. The ladder
 * retries with a smaller `limit`, so each rung keeps fewer and smaller images.
 */
export function shrinkMessagesForProviderPayload(
  state: PayloadShrinkMutableState,
  maxCharsPerMessage: number,
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void
): void {
  const limit = Math.max(512, Math.floor(maxCharsPerMessage));
  const lastUserIdx = state.messages.reduce(
    (acc, message, index) => (message.role === "user" ? index : acc),
    -1
  );
  const planned = planImageElision(state.messages, limit);
  const tally = { imagesElided: 0, textShrunk: false };
  const next = state.messages.map((message, index) =>
    shrinkMessage(message, limit, planned, index === lastUserIdx, tally)
  );

  if (!tally.imagesElided && !tally.textShrunk) return;
  beginPayloadShrinkBackup(state);
  state.messages = next;
  state.payloadShrinkBackup!.postShrink = new Set(state.messages);
  // Body shrink invalidates the region the sticky summary described.
  state.stickyCompactionSummary = null;
  state.messageVersion++;
  state.historyStructureVersion++;
  state.cachedRequestMessages = undefined;
  state.optimizationCheckpoint = null;
  // Body shrink is the same ladder rung as retention: file contents the model
  // could quote a turn ago are now `[… truncated …]`, so re-reading them is
  // recovery, not browsing.
  const reasons = [
    ...(tally.textShrunk ? [`message bodies truncated to ${limit} chars`] : []),
    ...(tally.imagesElided ? [`${tally.imagesElided} image(s) elided`] : [])
  ];
  notifyContextRemoved("retention", reasons.join("; "));
}

const OMITTED_REASON = "dropped to fit the provider payload budget";
const RECOVERY_WITH_PATH = "Look at it again from there if it is still needed.";
const RECOVERY_WITHOUT_PATH = "Attach it again if it is still needed.";

interface ShrinkTally {
  imagesElided: number;
  textShrunk: boolean;
}

/** Image parts the shared newest-first allowance of `limit` data-URL chars and `maxImages` cannot carry. */
export function planImageElision(
  messages: readonly ProviderMessage[],
  limit: number,
  maxImages = Number.POSITIVE_INFINITY
): Set<MessageContentImageUrl> {
  const elided = new Set<MessageContentImageUrl>();
  let remaining = limit;
  let slots = maxImages;
  let exhausted = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const content = messages[i]!.content;
    if (!Array.isArray(content)) continue;
    for (let j = content.length - 1; j >= 0; j--) {
      const part = content[j]!;
      if (part.type !== "image_url") continue;
      const chars = part.image_url.url.length;
      if (!exhausted && chars <= remaining && slots > 0) {
        remaining -= chars;
        slots -= 1;
        continue;
      }
      exhausted = true;
      elided.add(part);
    }
  }
  return elided;
}

function shrinkMessage(
  message: ProviderMessage,
  limit: number,
  planned: ReadonlySet<MessageContentImageUrl>,
  isLatestUser: boolean,
  tally: ShrinkTally
): ProviderMessage {
  const { content } = message;
  if (typeof content === "string") {
    if (isLatestUser || content.length <= limit) return message;
    tally.textShrunk = true;
    return { ...message, content: truncateForPayload(content, limit) };
  }
  if (!Array.isArray(content)) return message;

  const images = content.filter(
    (part): part is MessageContentImageUrl => part.type === "image_url"
  );
  const elided = new Set(images.filter((image) => planned.has(image)));
  if (!isLatestUser) {
    let wire = wireChars(content, elided);
    for (const image of images) {
      if (wire <= limit) break;
      if (elided.has(image)) continue;
      elided.add(image);
      wire -= image.image_url.url.length;
    }
  }
  const dropped = images.filter((image) => elided.has(image));
  const texts = content.filter(
    (part): part is MessageContentText => part.type === "text" && !isImageOmittedNotice(part.text)
  );
  const fitted = isLatestUser ? texts.map((part) => part.text) : fitTexts(texts, limit);
  const textChanged = texts.some((part, index) => part.text !== fitted[index]);
  if (dropped.length === 0 && !textChanged) return message;

  const refs = mentionedImagePaths(texts);
  let textIndex = 0;
  tally.imagesElided += dropped.length;
  tally.textShrunk ||= textChanged;
  return {
    ...message,
    content: content.map((part): MessageContent => {
      if (part.type === "image_url") {
        return elided.has(part)
          ? { type: "text", text: elisionNotice(part, images, refs, OMITTED_REASON) }
          : part;
      }
      return isImageOmittedNotice(part.text) ? part : { type: "text", text: fitted[textIndex++]! };
    })
  };
}

function elisionNotice(
  image: MessageContentImageUrl,
  images: readonly MessageContentImageUrl[],
  refs: readonly string[],
  reason: string
): string {
  return imageOmittedNotice(reason, {
    refs: refs.length === images.length ? [refs[images.indexOf(image)]!] : refs,
    recovery: refs.length ? RECOVERY_WITH_PATH : RECOVERY_WITHOUT_PATH
  });
}

/** True when the message's own text names a path for every image part, so each can be looked at again. */
export function imagesAreRecoverable(content: ProviderMessage["content"]): boolean {
  if (!Array.isArray(content)) return false;
  const images = content.filter((part) => part.type === "image_url").length;
  const texts = content.filter(
    (part): part is MessageContentText => part.type === "text" && !isImageOmittedNotice(part.text)
  );
  return images > 0 && mentionedImagePaths(texts).length === images;
}

/** `content` with each planned image part replaced by its notice; other parts untouched. */
export function elideImageParts(
  content: readonly MessageContent[],
  planned: ReadonlySet<MessageContentImageUrl>,
  reason: string
): MessageContent[] {
  const images = content.filter(
    (part): part is MessageContentImageUrl => part.type === "image_url"
  );
  const refs = mentionedImagePaths(
    content.filter(
      (part): part is MessageContentText => part.type === "text" && !isImageOmittedNotice(part.text)
    )
  );
  return content.map((part): MessageContent =>
    part.type === "image_url" && planned.has(part)
      ? { type: "text", text: elisionNotice(part, images, refs, reason) }
      : part
  );
}

/** Wire chars of a content array: text plus the data URLs of images not yet elided. */
function wireChars(
  content: readonly MessageContent[],
  elided: ReadonlySet<MessageContentImageUrl>
): number {
  return content.reduce((sum, part) => {
    if (part.type === "text") return sum + part.text.length;
    return elided.has(part) ? sum : sum + part.image_url.url.length;
  }, 0);
}

/** Image paths a message's own text lists, in order — the only trace of where its images came from. */
function mentionedImagePaths(texts: readonly MessageContentText[]): string[] {
  const paths = new Set<string>();
  for (const { text } of texts) {
    for (const token of text.split(/[\s"'`<>()[\],;]+/)) {
      if (isWorkspaceVisionImagePath(token)) paths.add(token);
    }
  }
  return [...paths];
}

/**
 * Text parts fitted to one shared budget: the largest cap every part is held
 * to such that the parts together fit, so short parts (headings, path lists,
 * notices) stay whole and the longest are cut first.
 */
function fitTexts(parts: readonly MessageContentText[], budget: number): string[] {
  const order = parts
    .map((_, index) => index)
    .sort((a, b) => parts[a]!.text.length - parts[b]!.text.length);
  let left = budget;
  let cap = Infinity;
  for (const [rank, index] of order.entries()) {
    const share = Math.floor(left / (order.length - rank));
    const length = parts[index]!.text.length;
    if (length > share) {
      cap = share;
      break;
    }
    left -= length;
  }
  return parts.map((part) =>
    part.text.length > cap ? truncateForPayload(part.text, cap) : part.text
  );
}

function truncateForPayload(text: string, limit: number): string {
  const suffix = `\n\n[… truncated ${(text.length - limit).toLocaleString()} chars for provider payload budget]`;
  const trimmed = text
    .slice(0, graphemeCutIndex(text, Math.max(0, limit - suffix.length)))
    .trimEnd();
  return `${trimmed}${suffix}`;
}

/** Re-export for compaction module that splices bridge headers. */
export { CONTEXT_BRIDGE_HEADER };
