/**
 * Done-Arbitration plane — one exhaustion exit for completion redirects that
 * would otherwise loop forever (open work, steer vs Done contradiction).
 *
 * Shares the outcome-aware QA nudge budget (`recordOutcomeAwareQaNudge`) so
 * Done may fail, but not unboundedly — same class as verification exhaustion.
 */

import type { RecoveryModeState } from "./orchestrator/recovery/recovery-mode.js";
import {
  fingerprintBlockerTexts,
  type VerificationBlockerFingerprint
} from "./verification-enablement.js";
import type { UserActClass } from "./task-harness/task-harness-types.js";

export function fingerprintOpenWork(
  openWorkContents: readonly string[]
): VerificationBlockerFingerprint {
  return fingerprintBlockerTexts("open_work", openWorkContents);
}

/**
 * Steers that already authorize a final answer must not bounce Done back into
 * browse/curl via open_work — for **ask** turns only. Act / until-done submits
 * retry or exhaust instead of delivering “Still open after this answer”.
 */
export function steersAuthorizeTerminalDone(mode: RecoveryModeState | null | undefined): boolean {
  if (!mode) return false;
  if (mode.requiredNextAction === "finish_with_done") return true;
  const families = mode.allowedToolFamilies ?? [];
  if (families.includes("final answer")) return true;
  return mode.kind === "explore_exhausted";
}

/**
 * Residual open work may ride along with a delivered answer only on `ask`.
 * Until-done / bounded-act / bug-report / greenfield keep retrying (or exhaust).
 * `request_user_input` is a tool, not this text-only path.
 */
export function shouldAcceptOpenWorkBySteer(input: {
  actClass: UserActClass;
  mode: RecoveryModeState | null | undefined;
}): boolean {
  if (input.actClass !== "ask") return false;
  return steersAuthorizeTerminalDone(input.mode);
}

/** Why a delivery carries the residual list: the reminder budget ran out, or a steer authorized Done. */
export type OpenWorkYieldDecision = "retry_turn" | "accept_budget_spent" | "accept_steer";

export function decideOpenWorkYield(input: {
  actClass: UserActClass;
  mode: RecoveryModeState | null | undefined;
  recoveryAllowed: boolean;
}): OpenWorkYieldDecision {
  // A spent reminder budget delivers with the residual list — open work is
  // reported, never a blocked stop (stale bookkeeping blocked finished runs).
  if (!input.recoveryAllowed) return "accept_budget_spent";
  if (shouldAcceptOpenWorkBySteer(input)) return "accept_steer";
  return "retry_turn";
}

/**
 * Note appended to a DELIVERED **ask** answer when an active steer already
 * authorized Done while todos are still open.
 *
 * Not for until-done / bounded-act code submits — those retry or exhaust.
 * Deliberately not a harness stop: the turn completed, the list is leftover intent.
 */
export function formatOpenWorkAcceptedNote(
  openWork: Array<{ status: string; content: string }>
): string {
  return renderOpenWorkNote({
    items: openWork
      .slice(0, OPEN_WORK_NOTE_ITEMS)
      .map(({ status, content }) => ({ status, content })),
    more: Math.max(0, openWork.length - OPEN_WORK_NOTE_ITEMS)
  });
}

/** Todos the note lists; the rest is counted. @provenance cap */
const OPEN_WORK_NOTE_ITEMS = 12;

export const OPEN_WORK_NOTE_HEADING = "**Still open after this answer:**";

/** Status of a check that did not run: nothing failed, nothing was shown to pass. */
export const UNVERIFIED_STATUS = "unverified";

/** A part of the final verification that did not run, as a note item (`check` is an id, `reason` verifier text). */
export function unverifiedOpenWorkItem(
  check: string,
  reason: string
): { status: string; content: string } {
  return { status: UNVERIFIED_STATUS, content: `${check}: ${reason || "no reason recorded"}` };
}

/** The check id an unverified item names — its content up to the first `: ` — or undefined for any other item. */
export function unverifiedCheckOf(item: { status: string; content: string }): string | undefined {
  if (item.status !== UNVERIFIED_STATUS) return undefined;
  const at = item.content.indexOf(": ");
  const check = (at < 0 ? item.content : item.content.slice(0, at)).trim();
  return check || undefined;
}

/** What a still-open note says — what it is shown in another UI language from. */
export interface OpenWorkNote {
  items: Array<{ status: string; content: string }>;
  more: number;
}

/** A todo status as words (`in_progress` → `in progress`); the enum name is never shown. */
function openWorkStatusWords(status: string): string {
  return status.replaceAll("_", " ");
}

/** The note as it was stored before statuses were spelled as words — old answers still localize. */
export function renderLegacyOpenWorkNote(note: OpenWorkNote): string {
  return [
    OPEN_WORK_NOTE_HEADING,
    ...note.items.map((todo) => `- [${todo.status}] ${todo.content}`),
    note.more > 0 ? `- …and ${note.more} more` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

/** The base-language note (model history and stored answer). */
export function renderOpenWorkNote(note: OpenWorkNote): string {
  return [
    OPEN_WORK_NOTE_HEADING,
    ...note.items.map((todo) => `- [${openWorkStatusWords(todo.status)}] ${todo.content}`),
    note.more > 0 ? `- …and ${note.more} more` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The note a delivered answer carries, read back from the harness's own block —
 * only when rendering it again reproduces the block verbatim.
 */
export function decodeOpenWorkNote(text: string): OpenWorkNote | undefined {
  const start = text.lastIndexOf(OPEN_WORK_NOTE_HEADING);
  if (start < 0) return undefined;
  const lines = text
    .slice(start + OPEN_WORK_NOTE_HEADING.length)
    .split("\n")
    .slice(1);
  const note: OpenWorkNote = { items: [], more: 0 };
  for (const line of lines) {
    const item = /^- \[(?<status>[a-z_ ]+)\] (?<content>.*)$/.exec(line)?.groups;
    if (item && note.more === 0) {
      note.items.push({
        status: (item.status ?? "").replaceAll(" ", "_"),
        content: item.content ?? ""
      });
      continue;
    }
    const more = /^- …and (?<more>\d+) more$/.exec(line)?.groups?.more;
    if (more) note.more = Number(more);
    break;
  }
  if (note.items.length === 0) return undefined;
  return text.includes(renderOpenWorkNote(note)) ? note : undefined;
}
