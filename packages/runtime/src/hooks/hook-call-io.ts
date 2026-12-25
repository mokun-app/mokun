/**
 * Tool-call I/O of the hook runner (`project-hooks.ts`): the stdin payload a
 * hook sees, matcher evaluation, and how hook context is appended to a tool
 * result.
 */

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { MokunHookEvent } from "./hooks-config-normalize.js";

export function toolInput(
  workspaceRoot: string,
  toolCall: ProviderToolCall
): Record<string, unknown> {
  return {
    cwd: workspaceRoot,
    tool_name: toolCall.function.name,
    tool_input_raw: toolCall.function.arguments,
    tool_input: safeJson(toolCall.function.arguments)
  };
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** @provenance cap */
const MAX_MATCH_TARGET_CHARS = 128;

export function matches(
  matcher: string | undefined,
  event: MokunHookEvent,
  input: Record<string, unknown>
): boolean {
  if (!matcher || matcher === "*") return true;
  const raw = event.includes("Tool") ? input.tool_name : input.matcher;
  // Tool names are short identifiers; the cap bounds a repo-chosen pattern's cost.
  const target = typeof raw === "string" ? raw.slice(0, MAX_MATCH_TARGET_CHARS) : "";
  if (/^[A-Za-z0-9_|-]+$/.test(matcher)) {
    return matcher.split("|").includes(target);
  }
  return compileMatcher(matcher)?.test(target) ?? false;
}

function compileMatcher(matcher: string): RegExp | null {
  try {
    return new RegExp(matcher);
  } catch (error) {
    noteSuppressedError("hook-call-io.matcher", error, "probe");
    return null;
  }
}

/** Why a matcher can never fire (it is not a valid pattern), or undefined when it can. */
export function invalidMatcherReason(matcher: string | undefined): string | undefined {
  if (!matcher || matcher === "*" || /^[A-Za-z0-9_|-]+$/.test(matcher)) return undefined;
  return compileMatcher(matcher)
    ? undefined
    : `hook matcher "${matcher}" is not a valid pattern, so its hooks never fire`;
}

/** The tool executor's own failure line (`[tool <name> execution failed: …]`) opens the output. */
export function toolExecutionFailed(output: string, toolName: string): boolean {
  return output.startsWith(`[tool ${toolName} execution failed:`);
}

export function appendContext(output: string, context: string | undefined): string {
  if (!context?.trim()) return output;
  return `${output}\n\n[Project hook context]\n${context.trim()}`;
}
