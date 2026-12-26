/**
 * Answer-commit plane — when a text-only turn becomes a *user-visible*
 * final answer, and when a discard may show a withdraw banner.
 *
 * Failure class this prevents: an answer the user watched stream disappears
 * ("fertig", then "Antwort weg"). Text-only turns defer the client commit until
 * the final-turn gates decide; a gate that wants more work commits the streamed
 * answer as an intermediate message and the run continues below it (the
 * Stop-hook shape). Only invalid output (`isInvalidOutputDiscardCode`) is taken
 * back; `isVisibleWithdrawCode` names when that withdrawal shows a banner.
 *
 * AGENTS.md: one plane owns commit/withdraw policy; gates stay pure signals.
 */

import type { UserActClass } from "../../task-harness/task-harness-types.js";

/** User ask vs act — drives how aggressive plan-recovery is. */
export type ChatTurnUserIntent = "ask" | "act";

/**
 * The user turn for final-answer recovery strictness: a view of the submit
 * snapshot's act class (`TaskHarnessContext.actClass`); without a snapshot the
 * turn counts as an act. The user's words are never read here.
 */
export function classifyChatTurnUserIntent(actClass?: UserActClass): ChatTurnUserIntent {
  return actClass === "ask" ? "ask" : "act";
}

/**
 * Codes that may show a visible "withdrew the completed answer" banner
 * *after* a client commit. Plan / missing-tool recoveries stay silent when
 * the answer was never committed (deferred-commit path).
 */
const VISIBLE_WITHDRAW_CODES = new Set([
  "xml_tool_remnant",
  "stream_repetition",
  "steering_echo",
  "deliverable_partial",
  "verification_incomplete",
  "fidelity_exhausted",
  "forbidden_write_path"
]);

function normalizeDiscardCode(code: string): string {
  return code.trim().toLowerCase().replace(/-/g, "_");
}

export function isVisibleWithdrawCode(code: string | undefined): boolean {
  if (!code) return false;
  const normalized = normalizeDiscardCode(code);
  if (VISIBLE_WITHDRAW_CODES.has(normalized)) return true;
  return (
    normalized.includes("verif") ||
    normalized.includes("open_work") ||
    normalized.includes("fidelity") ||
    normalized.includes("qa_")
  );
}

/**
 * Output that is not an answer at all — leaked tool markup, a degenerate
 * repetition, echoed steering, a fabricated tool result.
 * The only text a final-turn gate may take back after the user watched it
 * stream. Every other gate decision ("not done yet": open work, unverified
 * claims, pending background work, a narrated action without its tool call,
 * failing verification) keeps the streamed answer and continues below it.
 */
const INVALID_OUTPUT_DISCARD_CODES = new Set([
  "xml_tool_remnant",
  "stream_repetition",
  "steering_echo",
  "fabricated_tool_result"
]);

export function isInvalidOutputDiscardCode(code: string | undefined): boolean {
  if (!code) return false;
  return INVALID_OUTPUT_DISCARD_CODES.has(normalizeDiscardCode(code));
}

/** Soft-continue recoveries — prefer silent discard when uncommitted. */
export function isSoftContinueDiscardCode(code: string | undefined): boolean {
  if (!code) return true;
  const n = normalizeDiscardCode(code);
  return (
    n.startsWith("text_only_tool_plan") ||
    n.startsWith("narrated_missing") ||
    n === "open_work_incomplete" ||
    n === "attachment_evidence_unread" ||
    n === "missing_tool" ||
    n === "uncommitted_draft_retry" ||
    n === "web_collection_redirect" ||
    // Offered-surface fidelity: restore / unknown-name retries are soft continues
    // while the answer is still uncommitted — same family as narrated-missing.
    n === "surface_miss" ||
    n === "tool_surface_missing" ||
    n === "tool_failure"
  );
}
