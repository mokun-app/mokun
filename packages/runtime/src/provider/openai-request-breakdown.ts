import type { ProviderMessage } from "./openai-provider-types.js";
import type { ProviderPayload } from "./openai-request-build.js";

export interface ProviderRequestComponentBreakdown {
  serializedBytes: number;
  transportBodyBytes: number;
  messageCount: number;
  toolCount: number;
  roleSummary: Record<string, number>;
  systemBytes: number;
  historyTextBytes: number;
  toolSchemaBytes: number;
  toolCallArgumentBytes: number;
  toolResultBytes: number;
  reasoningContentBytes: number;
  imageBytes: number;
  imageEncodedBytes: number;
  providerExtensionBytes: number;
  largestRemovableComponent:
    | "system"
    | "history"
    | "tool_schema"
    | "tool_calls"
    | "tool_results"
    | "reasoning"
    | "provider_extensions"
    | "none";
}

function utf8Bytes(value: unknown): number {
  return new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value))
    .byteLength;
}

function messageContentBytes(message: ProviderMessage): number {
  if (!Array.isArray(message.content)) return utf8Bytes(message.content ?? "");
  return message.content.reduce(
    (sum, block) => sum + (block.type === "text" ? utf8Bytes(block.text) : 0),
    0
  );
}

/** What each part of the conversation weighs. */
function accountMessages(messages: readonly ProviderMessage[]) {
  const roleSummary: Record<string, number> = {};
  let systemBytes = 0;
  let historyTextBytes = 0;
  let toolCallArgumentBytes = 0;
  let toolResultBytes = 0;
  let reasoningContentBytes = 0;
  let imageBytes = 0;
  let imageEncodedBytes = 0;

  for (const message of messages) {
    roleSummary[message.role] = (roleSummary[message.role] ?? 0) + 1;
    const contentBytes = messageContentBytes(message);
    if (message.role === "system") systemBytes += contentBytes;
    else if (message.role === "tool") toolResultBytes += contentBytes;
    else historyTextBytes += contentBytes;
    reasoningContentBytes += utf8Bytes(message.reasoning_content ?? "");
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === "image_url") {
          const bytes = utf8Bytes(block.image_url.url);
          imageBytes += bytes;
          if (block.image_url.url.startsWith("data:")) imageEncodedBytes += bytes;
        }
      }
    }
    for (const call of message.tool_calls ?? []) {
      toolCallArgumentBytes += utf8Bytes(call.function.arguments);
    }
  }
  return {
    roleSummary,
    systemBytes,
    historyTextBytes,
    toolCallArgumentBytes,
    toolResultBytes,
    reasoningContentBytes,
    imageBytes,
    imageEncodedBytes
  };
}

/** What the fields beyond the standard request weigh together. */
function extensionBytes(body: ProviderPayload): number {
  const extensionKeys = [
    "stream_options",
    "cache_prompt",
    "return_progress",
    "chat_template_kwargs",
    "thinking_budget",
    "enable_thinking",
    "reasoning_effort"
  ];
  return utf8Bytes(
    Object.fromEntries(
      extensionKeys
        .filter((key) => Object.prototype.hasOwnProperty.call(body, key))
        .map((key) => [key, body[key as keyof ProviderPayload]])
    )
  );
}

export function buildComponentBreakdown(
  body: ProviderPayload,
  serialized: string
): ProviderRequestComponentBreakdown {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const {
    roleSummary,
    systemBytes,
    historyTextBytes,
    toolCallArgumentBytes,
    toolResultBytes,
    reasoningContentBytes,
    imageBytes,
    imageEncodedBytes
  } = accountMessages(messages);

  const toolSchemaBytes = Array.isArray(body.tools) ? utf8Bytes(body.tools) : 0;
  const providerExtensionBytes = extensionBytes(body);
  const removableComponents = [
    ["system", systemBytes],
    ["history", historyTextBytes],
    ["tool_schema", toolSchemaBytes],
    ["tool_calls", toolCallArgumentBytes],
    ["tool_results", toolResultBytes],
    ["reasoning", reasoningContentBytes],
    ["provider_extensions", providerExtensionBytes]
  ] as const;
  const largest = removableComponents.reduce(
    (winner, candidate) => (candidate[1] > winner[1] ? candidate : winner),
    ["none", 0] as readonly [string, number]
  );

  return {
    serializedBytes: utf8Bytes(serialized),
    transportBodyBytes: utf8Bytes(serialized),
    messageCount: messages.length,
    toolCount: Array.isArray(body.tools) ? body.tools.length : 0,
    roleSummary,
    systemBytes,
    historyTextBytes,
    toolSchemaBytes,
    toolCallArgumentBytes,
    toolResultBytes,
    reasoningContentBytes,
    imageBytes,
    imageEncodedBytes,
    providerExtensionBytes,
    largestRemovableComponent:
      largest[1] > 0
        ? (largest[0] as ProviderRequestComponentBreakdown["largestRemovableComponent"])
        : "none"
  };
}
