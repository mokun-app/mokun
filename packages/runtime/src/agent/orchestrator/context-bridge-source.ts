/**
 * Message text and trust classification for the context bridge: which region
 * messages may feed a system-priority bridge, and the plain text they carry.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { isDocumentContextPayload } from "../document-attachment-context.js";
import { classifyToolResultProvenanceClass } from "../provenance/tool-result-provenance.js";
import { isSessionSourced } from "../session-messages.js";
import { hasOutsideContent, userAuthoredText } from "../user-authored-text.js";

const SYNTHETIC_VISION_TURN_RE = /^\[(?:Workspace vision|Browser verify vision)\]/;

/** Arguments of the call a tool result answers: its origin depends on what it was asked. */
function callArgumentsFor(
  messages: readonly ProviderMessage[],
  toolCallId: string | undefined
): string | undefined {
  if (!toolCallId) return undefined;
  for (const message of messages) {
    const call = message.tool_calls?.find((candidate) => candidate.id === toolCallId);
    if (call) return call.function?.arguments || "{}";
  }
  return undefined;
}

/**
 * Text a bridge may state as the user's: a user row's own words with declared
 * and tagged outside parts (command expansions, agent-run input) cut out;
 * every other role keeps its plain text.
 */
export function bridgeMessageText(message: ProviderMessage): string {
  const text = messageContentText(message.content);
  if (message.role !== "user") return text;
  return userAuthoredText({ role: "user", text }) ?? "";
}

/** A user row that started a task from a command expansion or a side task: its goal is the stub, not the outside text. */
export function isOutsideTaskStart(message: ProviderMessage, text: string): boolean {
  return (
    message.role === "user" &&
    hasOutsideContent(text) &&
    !isDocumentContextPayload(text) &&
    !SYNTHETIC_VISION_TURN_RE.test(text.trimStart()) &&
    !isSessionSourced(message)
  );
}

export function isUntrustedBridgeSource(
  message: ProviderMessage,
  text: string,
  region: readonly ProviderMessage[]
): boolean {
  if (message.role === "user") {
    return (
      isDocumentContextPayload(text) ||
      SYNTHETIC_VISION_TURN_RE.test(text.trimStart()) ||
      isSessionSourced(message) ||
      (text.trim() !== "" && bridgeMessageText(message).trim() === "")
    );
  }
  if (message.role === "tool") {
    const name = typeof message.name === "string" ? message.name : "";
    const argumentsJson = callArgumentsFor(region, message.tool_call_id);
    return (
      classifyToolResultProvenanceClass(name, {
        ...(argumentsJson !== undefined ? { argumentsJson } : {}),
        content: text
      }) === "untrusted_origin"
    );
  }
  return false;
}

/** Attribute values are file names from untrusted sources: one line, no markup. */
export function sanitizeBridgeFact(value: string): string {
  return value
    .replace(/[\r\n`<>]+/g, " ")
    .trim()
    .slice(0, 120);
}
