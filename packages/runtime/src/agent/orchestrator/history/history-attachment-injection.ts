/**
 * Merges pending image attachments into a HistoryManager request-view render.
 * Split out of `history-manager.ts` (`buildRequestMessages`).
 */
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  DEFAULT_IMAGE_BUDGET_POLICY,
  type ImageAttachment,
  type ImageBudgetPolicy
} from "../../../image/types.js";
import { buildMultimodalPayload } from "../../../image/image-payload-builder.js";

/**
 * Index of the user message the pending attachments were SENT WITH. Bound by
 * identity when `addAttachments` ran; after a structural rewrite replaced that
 * object, the last user message with the same text. Never "the newest user
 * message" while the anchor is known: a steered message appended mid-run must
 * not receive the run's images a second time.
 */
export function resolveAttachmentTargetIndex(
  messages: readonly ProviderMessage[],
  anchor: ProviderMessage | undefined
): number {
  if (anchor) {
    const byIdentity = messages.indexOf(anchor);
    if (byIdentity >= 0) return byIdentity;
    const anchorText = userMessageText(anchor.content);
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message?.role === "user" && userMessageText(message.content) === anchorText) return i;
    }
  }
  return lastUserIndex(messages);
}

function lastUserIndex(messages: readonly ProviderMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return i;
  }
  return -1;
}

function userMessageText(content: ProviderMessage["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const textBlock = (content as Array<{ type: string; text?: string }>).find(
      (block) => block.type === "text"
    );
    return textBlock?.text ?? "";
  }
  return "";
}

/**
 * Merge pending image attachments into the user message they were sent with
 * (`targetIndex`, default: the last user message), mutating it in place. Attachments are intentionally NOT cleared by the
 * caller after one build — the orchestrator rebuilds request messages several
 * times per turn (post-compaction, payload-too-large recompute) and every
 * build must carry the image, or the model claims it cannot see attachments
 * on long sessions. This must therefore stay deterministic/byte-stable per
 * run (same payload/issues each rebuild) so the KV prefix cache is unaffected.
 */
export async function injectPendingAttachments(
  historyCopy: ProviderMessage[],
  pendingAttachments: ImageAttachment[],
  imagePolicy?: ImageBudgetPolicy,
  targetIndex?: number
): Promise<number> {
  if (pendingAttachments.length === 0 || historyCopy.length === 0) return -1;

  // Search backwards when no anchor is known: on tool-loop turns the final
  // message is a tool result / system nudge, and requiring the user message
  // to be last made the image vanish from every request after the first turn.
  const lastIndex = targetIndex ?? lastUserIndex(historyCopy);
  const lastMessage = lastIndex >= 0 ? historyCopy[lastIndex] : undefined;
  if (!lastMessage || lastMessage.role !== "user") return -1;

  // Plain string (first image in a session) or already an array (back-to-back
  // image sends): merge onto its text.
  const textContent = userMessageText(lastMessage.content);

  const { payload, issues } = await buildMultimodalPayload({
    text: textContent,
    attachments: pendingAttachments,
    policy: imagePolicy ?? DEFAULT_IMAGE_BUDGET_POLICY
  });
  if (payload) {
    historyCopy[lastIndex] = { ...lastMessage, content: payload.content };
  }
  if (issues.length === 0) return lastIndex;

  // Never drop images silently — the model would answer "I can't see
  // any image" with no diagnosable trace anywhere.
  const issueSummary = issues.map((issue) => issue.message).join("; ");
  console.error(`[history-manager] image attachments dropped: ${issueSummary}`);
  // The system prompt tells the model attached images are embedded as
  // vision blocks. When the budget check drops them instead, the model
  // MUST be told in-context — otherwise it either hunts the workspace
  // for the "attached" file or hallucinates a description. Deterministic
  // per run (same issues each rebuild), so the KV prefix stays stable.
  historyCopy.splice(lastIndex + 1, 0, {
    role: "system",
    content:
      `[ATTACHMENT ERROR] One or more user image attachments could NOT be included in this request: ${issueSummary} ` +
      "Tell the user plainly that the image could not be loaded and why (e.g. it exceeds the configured size limit — " +
      "they can compress/resize it or raise the image size limit in Settings). " +
      "Do not search the workspace for the image and do not describe an image you cannot see."
  });
  return lastIndex;
}
