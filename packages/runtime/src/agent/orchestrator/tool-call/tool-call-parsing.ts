import type {
  ProviderMessage,
  ProviderToolCall
} from "../../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../../provider/openai-provider-types.js";
import { asStringArray } from "../../../tools/definitions/handlers/tool-arg-utils.js";
import { WORKSPACE_READ_MAX_PATHS } from "../../../tools/workspace-read/result-cap.js";
import { parseNormalizedToolArguments } from "../../../tools/tool-arg-normalize.js";
import { extractWritePathsFromArgs } from "../../../tools/tool-effects.js";
import { isSessionSourced } from "../../session/session-messages.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

export function lastUserMessageText(messages: ProviderMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role === "user") return messageContentText(msg.content);
  }
  return "";
}

/**
 * The submit's brief: the latest user message when the user wrote it. A message
 * another session sent is foreign input and sets no brief ("") — the task shape,
 * run goal and obligations are not derived from it.
 */
export function lastUserAuthoredText(messages: ProviderMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role === "user") return isSessionSourced(msg) ? "" : messageContentText(msg.content);
  }
  return "";
}

/** The messages after the latest user message: the current request's working history. */
export function messagesSinceLastUser<T extends { role: string }>(messages: readonly T[]): T[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") return messages.slice(i + 1);
  }
  return [...messages];
}

/**
 * True when a call matching `names` (a name set or a predicate) returned a
 * result since the latest user message — scoped to the current request, so an
 * earlier request's call does not count.
 */
export function historyExecutedToolSinceLastUser(
  messages: ProviderMessage[],
  names: ReadonlySet<string> | ((call: ProviderToolCall) => boolean)
): boolean {
  const matches =
    typeof names === "function" ? names : (call: ProviderToolCall) => names.has(call.function.name);
  const calledIds = new Set<string>();
  let executed = false;
  for (const message of messages) {
    if (message.role === "user") {
      calledIds.clear();
      executed = false;
      continue;
    }
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        if (call.id && matches(call)) calledIds.add(call.id);
      }
      continue;
    }
    if (message.role === "tool" && message.tool_call_id && calledIds.has(message.tool_call_id)) {
      executed = true;
    }
  }
  return executed;
}

/** True when any tool returned a result since the latest user message. */
export function historyHasToolResultSinceLastUser(messages: ProviderMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const role = messages[i]!.role;
    if (role === "user") return false;
    if (role === "tool") return true;
  }
  return false;
}

export function parseWriteToolPaths(toolName: string, argumentsJson: string): string[] {
  if (!toolName) return [];
  const args = parseNormalizedToolArguments(argumentsJson);
  return extractWritePathsFromArgs(toolName, args);
}

/** Non-write `path` reads (workspace_read and similar). Write tools should prefer parseWriteToolPaths. */
export function parseToolPath(argumentsJson: string, toolName = ""): string | undefined {
  if (toolName) {
    const writes = parseWriteToolPaths(toolName, argumentsJson);
    if (writes.length > 0) return writes[0];
  }
  const args = parseNormalizedToolArguments(argumentsJson);
  return typeof args.path === "string" && args.path.trim() ? args.path.trim() : undefined;
}

/**
 * Every path a read call targets, as the tool itself resolves them: `path` /
 * `file` / `ref` after the tool's alias canonicalization, plus `paths` capped at
 * what the tool opens. A directory `.` beside a list is not a target, and a
 * list of several files replaces the single path. Empty for a pathless call
 * (the tool then falls back to the pending attachment).
 */
export function readTargetPaths(toolName: string, argumentsJson: string): string[] {
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const listed = asStringArray(args.paths, WORKSPACE_READ_MAX_PATHS);
  if (listed.length > 1) return [...new Set(listed)];
  const single = [args.path, args.file].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  const directory = single?.trim() === "." || single?.trim() === "./";
  const targets = single && !(directory && listed.length > 0) ? [single.trim(), ...listed] : listed;
  return [...new Set(targets)];
}

export function parseToolContent(argumentsJson: string): string | undefined {
  try {
    const args = JSON.parse(argumentsJson) as { content?: unknown };
    return typeof args.content === "string" ? args.content : undefined;
  } catch (error) {
    noteSuppressedError("tool-call-parsing.parseToolContent", error, "probe");
    return undefined;
  }
}

export function fingerprintAppendContent(content: string | undefined): string | undefined {
  const normalized = content?.replace(/\r\n/g, "\n").trim();
  if (!normalized || normalized.length < 80) return undefined;
  return `${normalized.length}:${normalized.slice(0, 512)}:${normalized.slice(-512)}`;
}
