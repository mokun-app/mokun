/** What a sub-agent's tool call shows a person, for the agent's own chat. */
import type { SubAgentToolResult } from "../../contracts/sub-agent-progress.js";
import { messageContentText, type ProviderMessage } from "../../provider/openai-provider-types.js";
import type { AirlockExecutionResult } from "../airlock/types.js";

/** What a call shows a person; a fact beside its message, never on the provider wire. */
const shownResults = new WeakMap<ProviderMessage, SubAgentToolResult>();

export function keepShownResult(message: ProviderMessage, result: SubAgentToolResult): void {
  shownResults.set(message, result);
}

/** The call's result for the agent's own chat: what its tool declared, else what the model read. */
export function shownResult(message: ProviderMessage): SubAgentToolResult {
  return shownResults.get(message) ?? { output: messageContentText(message.content) };
}

/** The display channels the airlock split off a result. */
export function displayOf(
  airlocked: AirlockExecutionResult | undefined
): Omit<SubAgentToolResult, "output" | "uiDiff"> {
  if (!airlocked) return {};
  const { displaySummary, displayPhrase, displayActions, sources, detail } = airlocked;
  return {
    ...(displaySummary ? { displaySummary } : {}),
    ...(displaySummary && displayPhrase ? { displayPhrase } : {}),
    ...(displayActions ? { displayActions } : {}),
    ...(sources?.length ? { sources } : {}),
    ...(detail ? { detail } : {})
  };
}
