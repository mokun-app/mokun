import type {
  ProviderMessage,
  OpenAICompatibleGateway
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ModelRole } from "../../../models/types.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import { StreamAccumulator } from "../../dialect/stream-accumulator.js";
import {
  buildWarmSideCall,
  looksLikeInBandToolCall,
  type WarmTurnSurface
} from "../../side-call/warm-side-call.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/** A 2-3 sentence recap of the last 20 messages; a fixed notice when the call fails. */
export async function summarizeRecentHistory(args: {
  messages: readonly ProviderMessage[];
  role: ModelRole;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  surface: WarmTurnSurface | undefined;
}): Promise<string> {
  const recentHistory = args.messages.slice(-20);
  const summaryPrompt = `Summarize the conversation above in 2-3 sentences. Focus on: what was done, what was created/changed, and what remains to be done. Be concise.`;

  try {
    const modelResult = await args.modelForRole(args.role);
    const acc = new StreamAccumulator();
    const sideCall = buildWarmSideCall({
      brief: summaryPrompt,
      surface: args.surface,
      isolated: {
        modelId: modelResult.modelId,
        messages: [...recentHistory, { role: "user", content: summaryPrompt }],
        enableThinking: false
      }
    });
    const stream = args.gateway.streamChatCompletion(sideCall.request);

    for await (const chunk of stream) {
      acc.append(chunk);
    }

    const summary = acc.content.trim();
    return summary && !looksLikeInBandToolCall(summary) ? summary : "No summary available.";
  } catch (error) {
    noteSuppressedError("history-summary.summarizeRecentHistory", error, "probe");
    return "Summary generation failed.";
  }
}
