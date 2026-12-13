import { isRecord } from "../../domain/is-record.js";

/**
 * The save-dialog / grant commands that forward to a runtime action return the
 * action's RESULT (`response.result` unwrapped in Rust), not the IPC envelope.
 * Accept both so a command that later switches to the envelope keeps working.
 */
export function actionResultOf(response: unknown): Record<string, unknown> {
  if (!isRecord(response)) return {};
  if (!("success" in response) && isRecord(response.result)) return response.result;
  return response;
}
