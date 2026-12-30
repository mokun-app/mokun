import type { ProviderGateway } from "../models/provider-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { StreamAccumulator } from "./dialect/stream-accumulator.js";
import type { WarmTurnSurface } from "../provider/warm-turn-surface.js";
import { buildWarmSideCall, looksLikeInBandToolCall } from "./side-call/warm-side-call.js";
import { readSideCallReply } from "./side-call/side-call-reply.js";

/** Why a warm-only side call produced no answer. */
export type WarmSideCallFailure = "cold" | "error" | "empty" | "truncated" | "tool_call";

export type WarmSideCallOutcome =
  { ok: true; text: string } | { ok: false; reason: WarmSideCallFailure; detail?: string };

/**
 * Run one side call as an append-turn on the live prefix. Without a live surface
 * nothing is sent, unless the brief stands on its own (`coldModelId`: the model
 * that then gets it alone). The reply is plain text — an in-band tool call, a reply cut by the token
 * limit and an empty reply are failures, never answers (the tool call's text is
 * the failure's `detail`). Never throws.
 */
export async function runWarmSideCall(
  gateway: Pick<ProviderGateway, "streamChatCompletion">,
  input: {
    brief: string;
    replyTokens: number;
    surface: WarmTurnSurface | undefined;
    coldModelId?: string;
  },
  signal?: AbortSignal
): Promise<WarmSideCallOutcome> {
  const { surface } = input;
  const modelId = surface?.modelId ?? input.coldModelId;
  if (!modelId) return { ok: false, reason: "cold" };
  const { request } = buildWarmSideCall({
    brief: input.brief,
    replyTokens: input.replyTokens,
    surface,
    isolated: {
      modelId,
      messages: [{ role: "user", content: input.brief }],
      enableThinking: surface?.enableThinking ?? false
    }
  });
  const acc = new StreamAccumulator();
  let whole: boolean;
  try {
    const chunks = gateway.streamChatCompletion(request, undefined, signal);
    whole = await readSideCallReply(chunks, acc, input.replyTokens);
  } catch (error) {
    return { ok: false, reason: "error", detail: unknownErrorMessage(error) };
  }
  const text = acc.content.trim();
  if (!text) return { ok: false, reason: "empty" };
  // The reply rides along: a caller whose answer has a tool-call form can still read it.
  if (looksLikeInBandToolCall(text)) return { ok: false, reason: "tool_call", detail: text };
  return whole && !acc.isTruncated ? { ok: true, text } : { ok: false, reason: "truncated" };
}

/**
 * The provider, model and live surface of the conversation an idle fork
 * continues. Pinned when the pass is scheduled: reading them when it runs
 * (after a session switch) would send chat A's history to chat B's provider.
 */
export interface ForkServing {
  gateway: ProviderGateway;
  modelId: string;
  /** Live surface for the warm side-call path. Absent → isolated form. */
  surface?: WarmTurnSurface | undefined;
}
