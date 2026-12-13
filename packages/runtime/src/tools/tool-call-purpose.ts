/**
 * The model's own word on why it makes a call, shown in the approval dialog
 * beside the runtime's description of what the call does. A builtin opts in by
 * declaring `TOOL_CALL_PURPOSE_PARAMETER` and joining `PURPOSE_DECLARING_TOOLS`
 * (ratchet: `tool-call-purpose.inventory.test.ts`); for any other tool a
 * `purpose` argument means something else and is never read here.
 *
 * It is a claim, not a fact: page text the agent read can steer what it
 * writes. Clients show it attributed to the agent, below the runtime's facts,
 * never instead of them.
 */

import { stripHiddenText } from "../agent/provenance/hidden-text-sanitizer.js";

export const TOOL_CALL_PURPOSE_ARGUMENT = "purpose";

export const TOOL_CALL_PURPOSE_PARAMETER = {
  type: "string",
  description:
    "Why you take this step, in a few words; shown when the user approves it " +
    '(e.g. "submit the signup form to check validation").'
} as const;

export const PURPOSE_DECLARING_TOOLS: ReadonlySet<string> = new Set(["browser"]);

const MAX_PURPOSE_CHARS = 160; // @provenance cap

/**
 * Model-written text as one line an approval dialog can show: no invisible or
 * bidi-reordering characters (they could make the line read as something
 * else), no control characters, whitespace collapsed, clipped with an ellipsis.
 */
export function toApprovalLine(text: string, maxChars: number): string {
  const line = stripHiddenText(text)
    .text.replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > maxChars ? `${line.slice(0, maxChars - 1).trimEnd()}…` : line;
}

/** The declared purpose as one clean line, or undefined when absent / not declared. */
export function readToolCallPurpose(
  toolName: string,
  args: Record<string, unknown>
): string | undefined {
  if (!PURPOSE_DECLARING_TOOLS.has(toolName)) return undefined;
  const raw = args[TOOL_CALL_PURPOSE_ARGUMENT];
  if (typeof raw !== "string") return undefined;
  return toApprovalLine(raw, MAX_PURPOSE_CHARS) || undefined;
}
