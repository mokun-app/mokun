/**
 * Comments a chat wrote on the pull request itself. They come back under the user's account like
 * any other, and would be handed to the chat as news. What tells them apart is the text: the chat
 * passed it to one of its own calls, in whatever quoting the command needed.
 */

import { loadSession } from "../../sessions/session-store.js";
import { asRecord, asScalarString } from "../../utils/unknown-record.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";

/** Letters and digits only, so quoting, escapes and line breaks make no difference. */
function bare(text: string): string {
  return text.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(stringsIn);
}

function argumentsOf(message: Record<string, unknown>): string[] {
  const calls = Array.isArray(message.toolCalls) ? message.toolCalls : [];
  return calls.map((call) => asScalarString(asRecord(asRecord(call)?.function)?.arguments));
}

/** Whether a tool call of these stored messages carried `body`. */
export function callsCarry(
  messages: ReadonlyArray<Record<string, unknown>>,
  body: string
): boolean {
  const wanted = bare(body);
  if (!wanted) return false;
  return messages
    .flatMap(argumentsOf)
    .some((args) =>
      stringsIn(parseNormalizedToolArguments(args)).some((text) => bare(text).includes(wanted))
    );
}

export function chatWrote(sessionId: string, body: string): boolean {
  return callsCarry(loadSession(sessionId)?.messages ?? [], body);
}
