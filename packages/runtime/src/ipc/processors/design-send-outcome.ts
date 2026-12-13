import { designFailure } from "../../design/design-error.js";
import type { admitSendOnce } from "./generation-send.js";

export type RequestOutcome = { success: boolean; [field: string]: unknown };

/** A send's result as a design request's outcome; `success` is what the caller adds on a send. */
export function sendOutcome(
  sent: Awaited<ReturnType<typeof admitSendOnce>>,
  success: Record<string, unknown>
): RequestOutcome {
  if (sent.success) return { success: true, ...success };
  const failure = designFailure("send_failed");
  // The send's own reason is already phrased for the caller's language when it carries a phrase.
  if (!sent.reason) return { ...failure };
  return {
    ...failure,
    error: sent.reason,
    ...(sent.displayPhrases ? { displayPhrases: { error: sent.displayPhrases.reason } } : {})
  };
}
