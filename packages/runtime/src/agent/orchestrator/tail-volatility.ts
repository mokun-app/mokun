/**
 * Tail volatility ordering.
 *
 * Run-controls and ephemeral tails are re-served every tool-loop turn. Anything
 * that changes every turn (turn counters, budget %, live todo list) must sit
 * LAST so a mutation only re-prefills the small volatile suffix — not the
 * larger stable blocks in front of it.
 */

import { noticeTraitsOf } from "../provenance/control-notice-heads.js";
import { SYSTEM_REMINDER_CLOSE, SYSTEM_REMINDER_OPEN } from "../provenance/control-injection.js";

export type TailVolatility = 0 | 1 | 2;

/** Named run-control keys that are derived context, not incident steering. */
const CONTEXT_TAIL_KEYS = new Set([
  "session-context",
  "session-manifest",
  "tool-context",
  "repo-context-map",
  "contracts",
  "dependency-budget",
  "occupancy"
]);

/**
 * Attachment-location blocks ([DOC_CONTEXT], [ATTACHMENT_EVIDENCE]) are the
 * submit's CORE payload, not re-served steering noise: they are the only
 * place the model learns WHERE an attachment landed and that it must not go
 * hunting. The ephemeral-tail byte clamp targets volatile steering; it must
 * never drop these (a deleted DOC_CONTEXT sends the model hunting uploads/ for
 * turns). They ride the tail per submit and age into path-preserving stubs via
 * history-aging-policy.
 */
export function isAttachmentContextBlock(content: string, key?: string): boolean {
  const text = unwrapTailControlBody(content);
  // Compact evidence/identity is mandatory regardless of size. Full document
  // or vision previews (`</document>`) stay optional disclosure.
  if (text.startsWith("[ATTACHMENT_EVIDENCE]")) return true;
  if (text.includes("[ATTACHMENT_EVIDENCE]")) {
    return key?.startsWith("context:") === true && !text.includes("</document>");
  }
  if (text.startsWith("[DOC_CONTEXT]")) {
    const hasOnlyIdentity =
      !text.includes("</document>") &&
      (text.includes('path="') || text.includes("path=`") || text.includes("path="));
    return hasOnlyIdentity;
  }
  return key?.startsWith("attachment-evidence:") === true;
}

/**
 * Strip control wrap / canary so prefix classifiers see the harness body.
 * Served control blocks are wrapped; unwrapped test fixtures still work.
 */
export function unwrapTailControlBody(content: string): string {
  let text = content.trim();
  text = text.replace(/<!--mokun-cx:[^>]*-->\s*/g, "");
  if (text.startsWith(SYSTEM_REMINDER_OPEN)) {
    text = text.slice(SYSTEM_REMINDER_OPEN.length);
    const trimmedEnd = text.trimEnd();
    if (trimmedEnd.endsWith(SYSTEM_REMINDER_CLOSE)) {
      text = trimmedEnd.slice(0, -SYSTEM_REMINDER_CLOSE.length);
    }
  }
  return text.trimStart();
}

/**
 * Map / contracts / ledger / session / TOOL CONTEXT — derived context, not
 * steering. Incident steering + reminders (recovery, todos, budget, turn class)
 * are the complement.
 */
export function isDerivedContextTailBlock(content: string, key?: string): boolean {
  if (key && CONTEXT_TAIL_KEYS.has(key)) return true;
  const text = unwrapTailControlBody(content);
  return (
    noticeTraitsOf(text)?.context === true ||
    text.startsWith("## SESSION CONTEXT") ||
    text.startsWith("## PROJECT MAP") ||
    text.startsWith("## PROJECT CONTRACTS") ||
    text.startsWith("## REPO CONTEXT MAP") ||
    text.startsWith("## SPEC DOCUMENT") ||
    text.startsWith("## SLICE PLAN") ||
    text.startsWith("## Workplan") ||
    text.startsWith("## GREENFIELD SCAFFOLD") ||
    text.startsWith("[AUTO VERIFY — post_write") ||
    text.startsWith("[AUTO VERIFY — post-write")
  );
}

/** Accounting bucket of a block written into history by the control delivery. */
export type TailBlockClass = "steering" | "context" | "attachment";

export function classifyTailBlock(content: string, key?: string): TailBlockClass {
  if (isAttachmentContextBlock(content, key)) return "attachment";
  return isDerivedContextTailBlock(content, key) ? "context" : "steering";
}

/** Higher = more volatile = later in the served tail. */
export function classifyTailVolatility(content: string, key?: string): TailVolatility {
  if (key === "session-context" || key === "session-manifest" || key === "context-budget") return 2;
  if (key === "task-nudge" || key === "tool-context") return 1;

  const text = unwrapTailControlBody(content);
  if (text.startsWith("## SESSION CONTEXT")) return 2;
  return noticeTraitsOf(text)?.volatility ?? 0;
}

export function compareTailVolatility(
  a: { content: string; key?: string },
  b: { content: string; key?: string }
): number {
  return classifyTailVolatility(a.content, a.key) - classifyTailVolatility(b.content, b.key);
}
