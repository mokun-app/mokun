/**
 * Classify tool *result text* for success / failure / policy block.
 *
 * Rule: only the top-level envelope or a leading prefix — never scan dumps for
 * embedded `"success": false` / `"error"` substrings (CodeGraph source, etc.).
 *
 * Model-facing formatters use `withToolResultChrome` (`OK:` / `Failed:` …) —
 * not Unicode `[✓]` / `[✗]`. Those glyphs remain recognized here only for
 * restored sessions that still carry old tool-result text.
 *
 * Distinct from `tool-result-envelope.ts` (structured listing/file payloads) and
 * `tool-diagnostic-envelope.ts` (harness diagnostics).
 */

import { parseJsonLenient } from "../../agent/dialect/json-repair.js";
import { returnsToolContent } from "../tool-effects-content.js";
import { parseToolResultEnvelope } from "./tool-result-envelope-parse.js";

export type ToolResultOutcomeStatus = "blocked" | "failure" | "success" | "unknown";

export interface ToolResultOutcome {
  status: ToolResultOutcomeStatus;
}

export type ToolResultChromeKind = "success" | "failure" | "warning" | "info";

/**
 * Single emitter for model-facing outcome leads. Call sites must not invent
 * parallel `[✓]` / `[✗]` prefixes.
 */
export function formatToolResultChrome(kind: ToolResultChromeKind): string {
  switch (kind) {
    case "success":
      return "OK:";
    case "failure":
      return "Failed:";
    case "warning":
      return "Warning:";
    case "info":
      return "Note:";
  }
}

export function withToolResultChrome(kind: ToolResultChromeKind, body: string): string {
  const lead = formatToolResultChrome(kind);
  const text = body.trim();
  return text ? `${lead} ${text}` : lead;
}

/**
 * The one tolerant reader of a refusal in result text: the heads `renderRefusal` writes (`[BLOCKED:`
 * and the `not_run` answer of a call the harness did not run), plus the heads of stored history and
 * of results that arrive as plain strings.
 */
export function looksLikePolicyBlockContent(content: string): boolean {
  const trimmed = content.trimStart();
  return (
    /^\[BLOCKED:/i.test(trimmed) ||
    /^\[TOOL OUTCOME\] status=not_run\b/.test(trimmed) ||
    /^\[permission denied[\] :]/i.test(trimmed) ||
    /^\[DISCOVERY CRAFT\]/i.test(trimmed) ||
    /^\[TODO GATE\]/i.test(trimmed)
  );
}

/**
 * Top-level JSON / leading-prefix outcome. Prose dumps with no envelope are
 * `unknown` (callers decide whether unknown counts as success for their gate).
 */
export function classifyToolResultOutcome(content: string, toolName?: string): ToolResultOutcome {
  const trimmed = content.trim();
  if (!trimmed) return { status: "unknown" };

  if (looksLikePolicyBlockContent(trimmed)) {
    return { status: "blocked" };
  }
  if (toolName !== undefined && returnsToolContent(toolName)) {
    return classifyContentToolResult(trimmed);
  }
  if (
    /^Failed:/i.test(trimmed) ||
    /^\[✗\]/.test(trimmed) ||
    /^<error>/i.test(trimmed) ||
    /^error:/i.test(trimmed) ||
    (/^\[tool /i.test(trimmed) && /(failed|not found)/i.test(trimmed.slice(0, 200)))
  ) {
    return { status: "failure" };
  }

  // Current chrome + legacy glyph for restored sessions.
  if (/^OK:/i.test(trimmed) || /^\[✓\]/.test(trimmed)) {
    return { status: "success" };
  }

  if (!trimmed.startsWith("{")) {
    return { status: "unknown" };
  }

  const parsed = parseLeadingEnvelope(trimmed);
  if (!parsed) {
    // Leading `{` but not an envelope — do not substring-scan the body.
    return { status: "unknown" };
  }
  if (parsed.success === false || parsed.ok === false) {
    return { status: "failure" };
  }
  if (parsed.success === true || parsed.ok === true) {
    // Shell envelopes may mark the tool invocation ok while the command failed.
    if (
      typeof parsed.status === "string" &&
      (parsed.status === "failed" || parsed.status === "error" || parsed.status === "killed")
    ) {
      return { status: "failure" };
    }
    if (typeof parsed.exit_code === "number" && parsed.exit_code !== 0) {
      return { status: "failure" };
    }
    if (
      Array.isArray(parsed.console_errors) &&
      parsed.console_errors.some((line) => typeof line === "string" && line.trim())
    ) {
      return { status: "failure" };
    }
    return { status: "success" };
  }
  if (
    "error" in parsed &&
    parsed.error !== null &&
    parsed.error !== undefined &&
    parsed.success !== true &&
    parsed.ok !== true
  ) {
    return { status: "failure" };
  }
  if (
    typeof parsed.status === "string" &&
    (parsed.status === "failed" || parsed.status === "error" || parsed.status === "killed")
  ) {
    return { status: "failure" };
  }
  if (typeof parsed.exit_code === "number" && parsed.exit_code !== 0) {
    return { status: "failure" };
  }
  return { status: "unknown" };
}

/**
 * A content tool's body is the file's own text, so only forms the harness or
 * handler writes on purpose count: failure chrome, the failure envelope, the
 * `[tool … failed]` wrapper and the airlock's `{success, error, code}` refusal.
 */
function classifyContentToolResult(trimmed: string): ToolResultOutcome {
  if (
    /^Failed:/i.test(trimmed) ||
    (/^\[tool /i.test(trimmed) && /(failed|not found)/i.test(trimmed.slice(0, 200)))
  ) {
    return { status: "failure" };
  }
  if (parseToolResultEnvelope(trimmed)?.ok === false) return { status: "failure" };
  if (isAirlockRefusal(trimmed)) return { status: "failure" };
  return { status: "unknown" };
}

function isAirlockRefusal(trimmed: string): boolean {
  if (!trimmed.startsWith("{")) return false;
  const parsed = parseLeadingEnvelope(trimmed);
  return (
    parsed?.success === false &&
    typeof parsed.error === "string" &&
    typeof parsed.code === "string" &&
    Object.keys(parsed).length === 3
  );
}

/** Top-level `{…}` even when a vision/screenshot trailer follows the envelope. */
function parseLeadingEnvelope(trimmed: string): Record<string, unknown> | null {
  const repaired = parseJsonLenient(trimmed, { extractFromProse: true, expectRoot: "object" });
  if (!repaired.ok || !repaired.value || typeof repaired.value !== "object") return null;
  return repaired.value as Record<string, unknown>;
}

/**
 * A result whose envelope says the call was called off (`"cancelled": true` at the top level, as a
 * question the person dismissed): a stop, not an error, so no failure and no failure text.
 */
export function declaresCancelledResult(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return false;
  return parseLeadingEnvelope(trimmed)?.cancelled === true;
}

/** What the model reads for a call that was stopped before its result arrived. */
export function stoppedCallText(toolName: string | undefined): string {
  return `[${toolName ?? "call"} stopped before it finished: no result]`;
}

/** True for policy blocks and envelope failures (UI / isToolError / store). */
export function isToolResultFailure(content: string, toolName?: string): boolean {
  const status = classifyToolResultOutcome(content, toolName).status;
  return status === "blocked" || status === "failure";
}

/**
 * GUI / store `isError`. Invocation `outcome.ok` means the tool ran, not that
 * a check passed. Structured envelopes (`{success:false}`) always win.
 * `Failed:` chrome + `outcome.ok` stays a formatter lie (successful replace).
 *
 * Pass `rawBody` (dual-channel model text) so a Failed: summary cannot hide a
 * JSON check failure.
 */
export function isPresentedToolResultError(
  text: string,
  outcome?: { status?: string },
  rawBody?: string
): boolean {
  if (outcome?.status === "error") return true;

  const textStatus = classifyToolResultOutcome(text).status;
  const rawStatus =
    rawBody !== undefined && rawBody !== text
      ? classifyToolResultOutcome(rawBody).status
      : undefined;

  if (textStatus === "blocked" || rawStatus === "blocked") return true;
  if (
    isStructuredCheckFailure(text) ||
    (rawBody !== undefined && isStructuredCheckFailure(rawBody))
  ) {
    return true;
  }
  if (textStatus === "success" || rawStatus === "success") return false;
  if (textStatus === "failure") {
    if (outcome?.status === "ok" || outcome?.status === "ok_partial") return false;
    return true;
  }
  return false;
}

function isStructuredCheckFailure(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return false;
  return classifyToolResultOutcome(trimmed).status === "failure";
}

/**
 * Non-empty result that is not a top-level failure/block — suitable for
 * clearing recovery that requires a successful high-rung locate.
 */
export function isToolResultClearSuccess(content: string, toolName?: string): boolean {
  if (content.trim().length === 0) return false;
  return !isToolResultFailure(content, toolName);
}
