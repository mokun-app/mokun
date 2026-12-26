/**
 * The model-facing contract after the provider refused the model's own output
 * (`isModelOutputRejection`). It is shared by the main loop
 * (`phases/stream-turn-rejected-output.ts`) and sub-agents. It is a
 * `stream_retry` (a transient, malformed-output contract) that names only the
 * tools the model actually called.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  buildStreamRetryRecoveryMode,
  type RecoveryModeState
} from "../../policy/recovery/recovery-mode.js";

/** Tools the model actually called in the refused output (the streamed call headers). */
export function calledToolNames(toolCalls: readonly ProviderToolCall[]): string[] {
  return [...new Set(toolCalls.map((call) => call.function.name.trim()).filter(Boolean))];
}

export function buildRejectedModelOutputRecoveryMode(
  calledTools: readonly string[],
  options?: { answerAllowed?: boolean }
): RecoveryModeState {
  const named = calledTools.join(", ");
  if (!named) {
    return buildStreamRetryRecoveryMode(
      "The provider rejected your last response as invalid output before it was used. Nothing was executed.",
      { answerAllowed: options?.answerAllowed === true }
    );
  }
  return buildStreamRetryRecoveryMode(
    `The provider rejected your last tool call (${named}) as invalid output before it ran. Nothing was executed and no file changed.`,
    {
      forbiddenPatterns: [
        "writing the same parameter twice in one call — give a list parameter all of its items in one value",
        "retrying the same malformed output shape"
      ]
    }
  );
}
