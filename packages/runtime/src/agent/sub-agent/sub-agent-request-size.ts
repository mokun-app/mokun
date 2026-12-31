/** How large a sub-agent's next request may be: its history under the prompt budget, its reply cap. */

import { countTokens } from "../../utils/tokenizer.js";
import { getTokenEstimateCalibration } from "../../models/token-calibration.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { resolveCompletionBudget } from "../turn/provider-limits/provider-payload-policy.js";
import { pruneSubAgentMessages } from "./sub-agent-executor-helpers.js";
import type { SubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentRunSetup } from "./sub-agent-executor-turns.js";

/** Estimated prompt tokens of the next request, tool schemas included. */
function estimatePromptTokens(session: SubAgentSession, setup: SubAgentRunSetup): number {
  return Math.round(
    session.messages.reduce(
      (sum, m) => sum + countTokens(`${m.role}\n${messageContentText(m.content)}`),
      setup.toolSpecTokens
    ) * getTokenEstimateCalibration(setup.selectedModel)
  );
}

/**
 * The completion cap of the next request. Sent always: a provider's own default
 * can be too small for one turn that thinks and then writes a file.
 */
export function completionCap(session: SubAgentSession, setup: SubAgentRunSetup): number {
  return resolveCompletionBudget({
    desiredMaxTokens: setup.desiredMaxTokens,
    modelProfile: setup.modelProfile,
    promptTokens: estimatePromptTokens(session, setup),
    servedContextTokens: session.config.getServedContextTokens?.("subagent", setup.selectedModel),
    modelId: setup.selectedModel
  });
}

/** Keeps sub-agent requests under the parent/user budget; tool schemas count because local providers reject the whole request. */
export function compactHistory(session: SubAgentSession, setup: SubAgentRunSetup): void {
  const KEEP_INITIAL_SUB = 4;
  // Keep more recent turns so compaction doesn't destroy read results
  // that the model still needs as reference while writing.
  const KEEP_RECENT_SUB_TURNS = 8;
  if (
    estimatePromptTokens(session, setup) > setup.compactTokens &&
    session.messages.filter((m) => m.role === "user" || m.role === "assistant").length >
      KEEP_INITIAL_SUB + KEEP_RECENT_SUB_TURNS + 2
  ) {
    session.messages = pruneSubAgentMessages(
      session.messages,
      KEEP_INITIAL_SUB,
      KEEP_RECENT_SUB_TURNS
    );
  }
}
