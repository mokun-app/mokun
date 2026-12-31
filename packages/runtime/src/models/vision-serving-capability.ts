/**
 * Learn-once vision *serving* capability.
 *
 * Catalog profiles describe the model family (Qwen3.6-35B-A3B supports vision
 * when loaded with mmproj). A temporary text-only load still advertises the
 * family name — llama.cpp then rejects with "image input is not supported".
 * After that evidence we stick "vision unavailable for this serving load" for the
 * process, skip tool-vision inject / pending image blocks, and retry once
 * without images (KV: pay at most one re-prefill after learning).
 *
 * Mirrors `system-placement-capability.ts`: catalog stays optimistic; serving
 * evidence only escalates toward stricter (no-vision) behavior.
 */

import type { MessageContent, ProviderMessage } from "../provider/openai-provider-types.js";
import {
  resolveEndpointDialect,
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "./request-context-identity.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Serving stack rejected image input for this endpoint/model pair, until served evidence says otherwise. */
const visionUnavailableByServing = new Map<string, { endpoint: string; modelId: string }>();

/**
 * llama.cpp / LM Studio when the GGUF is loaded without mmproj, or a text-only
 * OpenAI-compatible server receives `image_url` content blocks.
 */
const IMAGE_INPUT_UNSUPPORTED_RE =
  /image input is not supported|provide the mmproj|mmproj|multimodal.*(not supported|unavailable)|vision.*(not supported|unavailable)|does not support (?:image|vision|multimodal)/i;

/** Anthropic's code and wording for a picture beyond the pixel limit of a request with many images. */
const IMAGE_TOO_LARGE_RE = /image_dimensions_too_large|image dimensions exceed/i;

const UNKNOWN_MODEL_KEY = "";

function providerDiagnostics(error: unknown): {
  status?: number;
  responseBodyPreview?: string;
} {
  if (!(error instanceof Error)) return {};
  const providerError = error as Error & {
    status?: number;
    providerDiagnostics?: { status?: number; responseBodyPreview?: string };
  };
  return {
    ...(providerError.providerDiagnostics ?? {}),
    ...(providerError.status ? { status: providerError.status } : {})
  };
}

function providerErrorHaystack(error: unknown): string {
  const diagnostics = providerDiagnostics(error);
  const message = unknownErrorMessage(error, "");
  const body = diagnostics.responseBodyPreview ?? "";
  return `${message}\n${body}`;
}

/** Test hook — clears every learned vision-serving denial. */
export function resetLearnedVisionServingUnavailable(): void {
  visionUnavailableByServing.clear();
}

export function isVisionServingUnavailable(
  modelId = UNKNOWN_MODEL_KEY,
  identity?: ServingCapabilityIdentity
): boolean {
  return visionUnavailableByServing.has(
    servingCapabilityIdentityKey(modelId || UNKNOWN_MODEL_KEY, identity)
  );
}

/**
 * Record that this endpoint/model serving load cannot accept images.
 * Only served evidence of vision for the model (`clearLearnedVisionServingUnavailable`)
 * or a changed load fingerprint lifts it; successful text turns must not flip it back.
 */
export function recordLearnedVisionServingUnavailable(
  modelId: string,
  identity?: ServingCapabilityIdentity
): void {
  visionUnavailableByServing.set(
    servingCapabilityIdentityKey(modelId || UNKNOWN_MODEL_KEY, identity),
    { endpoint: resolveEndpointDialect(identity?.endpointUrl), modelId }
  );
}

/** The endpoint now reports vision for this model: drop every learned denial for the pair. */
export function clearLearnedVisionServingUnavailable(endpointUrl: string, modelId: string): void {
  const endpoint = resolveEndpointDialect(endpointUrl);
  for (const [key, entry] of visionUnavailableByServing) {
    if (entry.endpoint === endpoint && entry.modelId === modelId) {
      visionUnavailableByServing.delete(key);
    }
  }
}

/**
 * Effective vision for wire decisions: catalog/family may be true, but a
 * learned serving denial wins for this process.
 */
export function resolveEffectiveVisionSupport(
  modelId: string,
  catalogSupportsVision: boolean,
  identity?: ServingCapabilityIdentity
): boolean {
  if (!catalogSupportsVision) return false;
  return !isVisionServingUnavailable(modelId, identity);
}

/**
 * True when the provider rejected because image / multimodal content is not
 * accepted on this load. Accepts 400/500 (llama-server uses 500 for mmproj).
 */
export function isImageInputUnsupportedRejection(error: unknown): boolean {
  const diagnostics = providerDiagnostics(error);
  const status = diagnostics.status;
  if (status !== undefined && status !== 400 && status !== 422 && status !== 500) {
    return false;
  }
  return IMAGE_INPUT_UNSUPPORTED_RE.test(providerErrorHaystack(error));
}

/** The provider takes images, but one in this request has too many pixels. */
export function isImageTooLargeRejection(error: unknown): boolean {
  return (
    providerDiagnostics(error).status === 400 &&
    IMAGE_TOO_LARGE_RE.test(providerErrorHaystack(error))
  );
}

/**
 * One-shot remediation still helps: image rejection and we have not yet
 * recorded a serving denial for this model.
 */
export function canRemediateImageInputUnsupported(
  error: unknown,
  modelId: string,
  identity?: ServingCapabilityIdentity
): boolean {
  if (!isImageInputUnsupportedRejection(error)) return false;
  return !isVisionServingUnavailable(modelId, identity);
}

const IMAGE_OMITTED_HEAD = "[Image omitted:";

export function isImageOmittedNotice(text: string): boolean {
  return text.startsWith(IMAGE_OMITTED_HEAD);
}

/**
 * The one text standing in for an image the history does not carry. `refs` are
 * the paths the image can be looked at again from; `recovery` is the
 * sentence that says what to do without them.
 */
export function imageOmittedNotice(
  reason: string,
  options: { refs?: readonly string[]; recovery?: string } = {}
): string {
  const refs = options.refs?.length ? ` (${options.refs.join(", ")})` : "";
  const recovery = options.recovery ? ` ${options.recovery}` : "";
  return `${IMAGE_OMITTED_HEAD} ${reason}${refs}.${recovery}]`;
}

function contentWithoutImages(content: MessageContent[] | string | undefined): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

/**
 * Drop `image_url` blocks from durable history so a retry cannot re-send them.
 * Returns whether any message changed.
 */
export function stripImageUrlContentBlocks(
  messages: ProviderMessage[],
  reason = "serving stack rejected image input (no mmproj / vision projector)"
): boolean {
  let changed = false;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (!Array.isArray(message.content)) continue;
    if (!message.content.some((block) => block.type === "image_url")) continue;
    const text =
      contentWithoutImages(message.content) ||
      imageOmittedNotice(reason, {
        recovery: "Screenshot paths in tool JSON remain usable as text."
      });
    messages[i] = { ...message, content: text };
    changed = true;
  }
  return changed;
}
