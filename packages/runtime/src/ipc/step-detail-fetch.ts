/**
 * The whole output and failure of a tool row, for `fetchMessageDetails`: the
 * row's `presentation.detail` carries only a preview, and the full text is
 * derived again from the stored result (`modelText ?? text`) with the same
 * function instead of being stored twice.
 */

import { isPreview } from "../agent/presentation/preview-step.js";
import { deriveStepDetail } from "../agent/presentation/display-detail.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { isRecord } from "../utils/unknown-record.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { HeavyMessageDetails } from "./turn-fidelity-details.js";

/** The fields of a stored message (live `StoreMessage` or persisted record) the derivation reads. */
function stringField(message: Record<string, unknown>, key: string): string | undefined {
  const value = message[key];
  return typeof value === "string" && value ? value : undefined;
}

/** The arguments of the assistant call a tool message answers. */
function callArguments(
  messages: readonly unknown[],
  before: number,
  toolCallId: string,
  toolName: string
): Record<string, unknown> | undefined {
  for (let index = before - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const calls = isRecord(message) && Array.isArray(message.toolCalls) ? message.toolCalls : [];
    for (const call of calls) {
      if (!isRecord(call) || call.id !== toolCallId || !isRecord(call.function)) continue;
      const json = stringField(call.function, "arguments");
      return json ? parseNormalizedToolArguments(json, { toolName }) : undefined;
    }
  }
  return undefined;
}

/** `details` plus the whole output / failure of the tool message `messageId`, when it has any. */
export function withFullStepDetail(
  details: HeavyMessageDetails,
  messages: readonly unknown[]
): HeavyMessageDetails {
  const index = messages.findIndex((row) => isRecord(row) && row.id === details.messageId);
  const message = messages[index];
  if (!isRecord(message)) return details;
  const toolName = stringField(message, "toolName");
  const output = stringField(message, "modelText") ?? stringField(message, "text");
  const presentation = isRecord(message.presentation) ? message.presentation : undefined;
  if (!toolName || !output || isPreview(presentation)) return details;
  const toolCallId = stringField(message, "toolCallId");
  const args = toolCallId ? callArguments(messages, index, toolCallId, toolName) : undefined;
  const phase = presentation?.phase;
  const detail = deriveStepDetail(
    { toolName, output, args, failed: message.isError === true || phase === "failed" },
    Number.POSITIVE_INFINITY
  );
  return {
    ...details,
    ...(detail?.output ? { output: detail.output.preview } : {}),
    ...(detail?.failure ? { failure: detail.failure } : {})
  };
}

/** The rows with every cut output preview replaced by the whole output, for an export. */
export function withWholeStepOutputs(messages: StoreMessage[]): StoreMessage[] {
  return messages.map((message) => {
    const { presentation } = message;
    const detail = presentation?.detail;
    if (!presentation || !detail?.output?.truncated) return message;
    const whole = withFullStepDetail({ messageId: message.id }, messages).output;
    if (whole === undefined) return message;
    const output = { ...detail.output, preview: whole, truncated: false };
    return { ...message, presentation: { ...presentation, detail: { ...detail, output } } };
  });
}
