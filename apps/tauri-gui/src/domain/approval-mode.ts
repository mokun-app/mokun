/**
 * Session approval mode — read side of the runtime `AgentState.approvalMode`
 * (`packages/runtime/src/permissions/approval-mode.ts`): how much this chat
 * asks before acting. The runtime owns every decision behind it (permission
 * middleware, plan-mode refusals, plan approval via `resolvePlanApproval`);
 * the client only shows the mode and switches it (`setApprovalMode`,
 * session-scoped).
 *
 * Full-snapshot field only — the patch plane never carries it. Missing or
 * unknown values (older runtimes) read as the runtime default `accept-edits`.
 */

import { uiText } from "../i18n/ui-text.js";

export type ApprovalMode = "ask" | "accept-edits" | "full-auto" | "plan";

export const APPROVAL_MODES: ReadonlyArray<ApprovalMode> = [
  "ask",
  "accept-edits",
  "full-auto",
  "plan"
];

/**
 * The mode Shift+Tab goes to; the same round in every client. Full auto is not in it: nobody stops
 * the questions by a key press too many, only by choosing it.
 */
export function nextApprovalMode(mode: ApprovalMode): ApprovalMode {
  const round: readonly ApprovalMode[] = ["accept-edits", "plan", "ask"];
  return round[(round.indexOf(mode) + 1) % round.length] ?? DEFAULT_APPROVAL_MODE;
}

export const DEFAULT_APPROVAL_MODE: ApprovalMode = "accept-edits";

/** Tolerant decode: anything but a known mode is the runtime default. */
export function readApprovalMode(raw: unknown): ApprovalMode {
  return typeof raw === "string" && (APPROVAL_MODES as ReadonlyArray<string>).includes(raw)
    ? (raw as ApprovalMode)
    : DEFAULT_APPROVAL_MODE;
}

export interface ApprovalModeChrome {
  /** Menu row + toolbar pill label. */
  label: string;
  /** Phosphor glyph id. */
  glyph: string;
  /** One-line tooltip describing what the mode lets the agent do. */
  help: string;
}

export function approvalModeChrome(mode: ApprovalMode): ApprovalModeChrome {
  switch (mode) {
    case "ask":
      return {
        label: uiText("app.domain.approval.ask.label"),
        glyph: "hand-palm",
        help: uiText("app.domain.approval.ask.help")
      };
    case "accept-edits":
      return {
        label: uiText("app.domain.approval.acceptEdits.label"),
        glyph: "pencil",
        help: uiText("app.domain.approval.acceptEdits.help")
      };
    case "full-auto":
      return {
        label: uiText("app.domain.approval.fullAuto.label"),
        glyph: "lightning",
        help: uiText("app.domain.approval.fullAuto.help")
      };
    case "plan":
      return {
        label: uiText("app.domain.approval.plan.label"),
        glyph: "list-checks",
        help: uiText("app.domain.approval.plan.help")
      };
  }
}

export interface ApprovalModeResult {
  success: boolean;
  reason?: string;
}
