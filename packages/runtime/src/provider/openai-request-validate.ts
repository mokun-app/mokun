import type {
  ProviderMessage,
  ProviderRequestLayoutDiagnostic,
  ProviderSystemPlacement
} from "./openai-provider-types.js";

export type ProviderRequestWire = "openai_chat" | "anthropic_messages";

export interface ProviderRequestValidationOptions {
  wire?: ProviderRequestWire;
  provider?: string;
  model?: string;
  systemPlacement?: ProviderSystemPlacement;
  allowedFields?: readonly string[];
  reasoningEffortWithTools?: "allowed" | "none_only" | "forbidden";
}

const OPENAI_CHAT_FIELDS = [
  "model",
  "messages",
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "presence_penalty",
  "frequency_penalty",
  "seed",
  "tools",
  "tool_choice",
  "max_tokens",
  "max_completion_tokens",
  "stream",
  "stream_options",
  "cache_prompt",
  "return_progress",
  "chat_template_kwargs",
  "thinking_budget",
  "enable_thinking",
  "thinking",
  "reasoning",
  "reasoning_split",
  "reasoning_effort",
  "response_format",
  "parallel_tool_calls",
  "prompt_cache_key",
  "stop",
  "n",
  "logit_bias",
  "logprobs",
  "top_logprobs"
] as const;

const ANTHROPIC_FIELDS = [
  "model",
  "max_tokens",
  "system",
  "messages",
  "tools",
  "tool_choice",
  "stream",
  "temperature",
  "thinking",
  "output_config"
] as const;

function issue(
  code: ProviderRequestLayoutDiagnostic["code"],
  options: ProviderRequestValidationOptions,
  details: Omit<ProviderRequestLayoutDiagnostic, "kind" | "code" | "provider" | "model"> = {}
): ProviderRequestLayoutDiagnostic {
  return {
    kind: code === "unsupported_field" ? "unsupported_provider_field" : "invalid_message_layout",
    code,
    ...(options.provider ? { provider: options.provider } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...details
  };
}

export interface ToolPairingIssue {
  code: "orphan_tool_result" | "missing_tool_result" | "invalid_tool_call";
  index: number;
  detail?: string;
  remedy?: string;
}

/**
 * Fail-closed owner for assistant `tool_calls` ↔ `tool` result pairing.
 * Shared by the provider layout validator and HistoryPrefixGuard: a pin that
 * would raise one of these must stand down rather than kill the run.
 */
export function collectToolPairingIssues(messages: readonly unknown[]): ToolPairingIssue[] {
  const issues: ToolPairingIssue[] = [];
  let pendingCalls = new Map<string, number>();

  messages.forEach((rawMessage, index) => {
    if (!rawMessage || typeof rawMessage !== "object") return;
    const message = rawMessage as ProviderMessage;
    if (!["system", "user", "assistant", "tool"].includes(message.role)) return;

    if (message.role === "assistant") {
      if (pendingCalls.size > 0) {
        for (const callIndex of pendingCalls.values()) {
          issues.push({
            code: "missing_tool_result",
            index: callIndex,
            remedy: "append a tool result for every assistant tool call before the next message"
          });
        }
        pendingCalls = new Map();
      }
      for (const call of message.tool_calls ?? []) {
        if (!call?.id || !call.function?.name || typeof call.function.arguments !== "string") {
          issues.push({
            code: "invalid_tool_call",
            index,
            detail: "tool calls need id, name, and JSON arguments"
          });
          continue;
        }
        if (pendingCalls.has(call.id)) {
          issues.push({
            code: "invalid_tool_call",
            index,
            detail: `duplicate tool call id: ${call.id}`
          });
          continue;
        }
        pendingCalls.set(call.id, index);
      }
      return;
    }

    if (message.role === "tool") {
      const callId = message.tool_call_id;
      if (!callId || !pendingCalls.has(callId)) {
        issues.push({
          code: "orphan_tool_result",
          index,
          detail: "tool result has no matching assistant tool call"
        });
      } else {
        pendingCalls.delete(callId);
      }
      return;
    }

    if (pendingCalls.size > 0) {
      for (const callIndex of pendingCalls.values()) {
        issues.push({
          code: "missing_tool_result",
          index: callIndex,
          remedy: "append a tool result for every assistant tool call before the next message"
        });
      }
      pendingCalls = new Map();
    }
  });

  for (const callIndex of pendingCalls.values()) {
    issues.push({
      code: "missing_tool_result",
      index: callIndex,
      remedy: "append a tool result for every assistant tool call before submission"
    });
  }
  return issues;
}

/** True when the sequence would fail the provider layout closed. */
export function hasToolPairingViolation(messages: readonly ProviderMessage[]): boolean {
  return collectToolPairingIssues(messages).length > 0;
}

/** A strict-local template takes exactly one system message, and takes it first. */
function leadingSystemIssues(
  systemIndexes: readonly number[],
  options: ProviderRequestValidationOptions
): ProviderRequestLayoutDiagnostic[] {
  const issues: ProviderRequestLayoutDiagnostic[] = [];
  if (systemIndexes[0] !== 0) {
    issues.push(
      issue("missing_leading_system", options, {
        index: 0,
        remedy: "render exactly one leading system message"
      })
    );
  }
  if (systemIndexes.length > 1) {
    issues.push(
      issue("multiple_system_messages", options, {
        detail: "strict-local templates accept only one system message"
      })
    );
  }
  for (const systemIndex of systemIndexes) {
    if (systemIndex > 0) {
      issues.push(
        issue("late_system_message", options, {
          index: systemIndex,
          remedy: "render the control through the provider's legal control channel"
        })
      );
    }
  }
  return issues;
}

function validateOpenAiMessages(
  body: Record<string, unknown>,
  options: ProviderRequestValidationOptions
): ProviderRequestLayoutDiagnostic[] {
  const messages = body.messages;
  if (!Array.isArray(messages)) {
    return [
      issue("invalid_body", options, { field: "messages", detail: "messages must be an array" })
    ];
  }

  const issues: ProviderRequestLayoutDiagnostic[] = [];
  const systemIndexes: number[] = [];

  messages.forEach((rawMessage, index) => {
    if (!rawMessage || typeof rawMessage !== "object") {
      issues.push(
        issue("invalid_message", options, { index, detail: "message must be an object" })
      );
      return;
    }
    const message = rawMessage as ProviderMessage;
    if (!["system", "user", "assistant", "tool"].includes(message.role)) {
      issues.push(
        issue("invalid_message", options, {
          index,
          detail: `unknown role: ${String(message.role)}`
        })
      );
      return;
    }
    if (
      message.content !== undefined &&
      typeof message.content !== "string" &&
      !Array.isArray(message.content)
    ) {
      issues.push(
        issue("invalid_content", options, {
          index,
          detail: "content must be text or content blocks"
        })
      );
    }

    if (message.role === "system") systemIndexes.push(index);
  });

  for (const pairing of collectToolPairingIssues(messages)) {
    issues.push(
      issue(pairing.code, options, {
        index: pairing.index,
        ...(pairing.detail ? { detail: pairing.detail } : {}),
        ...(pairing.remedy ? { remedy: pairing.remedy } : {})
      })
    );
  }

  if (options.systemPlacement === "leading_only") {
    issues.push(...leadingSystemIssues(systemIndexes, options));
  }

  return issues;
}

function validateAnthropicBody(
  body: Record<string, unknown>,
  options: ProviderRequestValidationOptions
): ProviderRequestLayoutDiagnostic[] {
  const messages = body.messages;
  if (!Array.isArray(messages)) {
    return [
      issue("invalid_body", options, { field: "messages", detail: "messages must be an array" })
    ];
  }
  const issues: ProviderRequestLayoutDiagnostic[] = [];
  messages.forEach((rawMessage, index) => {
    if (!rawMessage || typeof rawMessage !== "object") {
      issues.push(
        issue("invalid_message", options, { index, detail: "message must be an object" })
      );
      return;
    }
    const role = (rawMessage as { role?: unknown }).role;
    const systemAllowed = options.systemPlacement === "leading_or_interleaved";
    if (role !== "user" && role !== "assistant" && !(role === "system" && systemAllowed)) {
      issues.push(
        issue("invalid_message", options, {
          index,
          detail: systemAllowed
            ? "Anthropic messages may only contain user, assistant and system roles"
            : "Anthropic messages may only contain user and assistant roles",
          remedy: "move instructions to the top-level system field"
        })
      );
    }
  });
  if (body.system !== undefined && typeof body.system !== "string" && !Array.isArray(body.system)) {
    issues.push(
      issue("invalid_content", options, {
        field: "system",
        detail: "system must be text or text blocks"
      })
    );
  }
  return issues;
}

/** Validate the final provider-format body immediately before submission. */
export function validateProviderRequest(
  body: unknown,
  options: ProviderRequestValidationOptions = {}
): ProviderRequestLayoutDiagnostic[] {
  if (!body || typeof body !== "object") {
    return [issue("invalid_body", options, { detail: "request body must be an object" })];
  }
  const record = body as Record<string, unknown>;
  const wire = options.wire ?? "openai_chat";
  const fields =
    options.allowedFields ??
    (wire === "anthropic_messages" ? ANTHROPIC_FIELDS : OPENAI_CHAT_FIELDS);
  const issues = Object.keys(record)
    .filter((field) => !fields.includes(field))
    .map((field) =>
      issue("unsupported_field", options, {
        field,
        detail: `field is not supported by ${wire}`,
        remedy: "remove the field before serialization"
      })
    );
  if (wire === "anthropic_messages") return issues.concat(validateAnthropicBody(record, options));

  if (record.max_tokens !== undefined && record.max_completion_tokens !== undefined) {
    issues.push(
      issue("conflicting_token_fields", options, {
        field: "max_tokens",
        detail: "max_tokens and max_completion_tokens cannot be sent together"
      })
    );
  }
  if (
    options.reasoningEffortWithTools === "none_only" &&
    Array.isArray(record.tools) &&
    record.tools.length > 0 &&
    record.reasoning_effort !== undefined &&
    record.reasoning_effort !== "none"
  ) {
    issues.push(
      issue("unsupported_field", options, {
        field: "reasoning_effort",
        detail: "GPT-5 Chat Completions tool turns accept only reasoning_effort=none",
        remedy: "omit reasoning_effort or send none; use Responses for reasoning tool turns"
      })
    );
  }
  if (
    options.reasoningEffortWithTools === "forbidden" &&
    Array.isArray(record.tools) &&
    record.tools.length > 0 &&
    record.reasoning_effort !== undefined
  ) {
    issues.push(
      issue("unsupported_field", options, {
        field: "reasoning_effort",
        detail: "This provider does not accept reasoning_effort on tool turns",
        remedy: "remove reasoning_effort or use the provider's native reasoning field"
      })
    );
  }
  return issues.concat(validateOpenAiMessages(record, options));
}
