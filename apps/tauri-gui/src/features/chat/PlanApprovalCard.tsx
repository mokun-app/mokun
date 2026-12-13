/**
 * The plan-approval card on the plan turn. The runtime marks the plan-mode
 * answer (`StoreMessage.planApproval`) and owns the decision
 * (`resolvePlanApproval`): approve leaves plan mode and admits the proceed
 * turn; request-changes stays in plan mode and sends the feedback. The card
 * never composes those calls itself.
 */

import { useState, type CSSProperties, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, type ThemeMode, radii, sizeStyle } from "../../ui/theme/tokens.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import {
  inlinePromptCardStyle,
  inlinePromptWellStyle,
  InlinePromptHeader,
  usePromptShortcuts
} from "../interactions/inline-prompt-chrome.js";

export interface PlanApprovalCardParams {
  /** The marked plan turn being answered; the runtime refuses a newer plan's stale card. */
  messageId?: string;
  decision: "approve" | "request_changes";
  feedback?: string;
}

export interface PlanApprovalCardProps {
  mode: ThemeMode;
  messageId: string;
  onResolve: (params: PlanApprovalCardParams) => Promise<{ success: boolean; reason?: string }>;
}

/**
 * Only the newest marked turn can be answered: the runtime retires older
 * marks, but a client holding an older snapshot must not offer stale buttons.
 */
export function isLatestPlanApproval(
  messages: readonly { id: string; planApproval?: true }[],
  message: { id: string; planApproval?: true }
): boolean {
  if (message.planApproval !== true) return false;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const candidate = messages[index];
    if (candidate?.planApproval === true) return candidate.id === message.id;
  }
  return false;
}

/** The row action that answers the card: offered only while the chat is in plan mode. */
export function planApprovalActions(
  store: { resolvePlanApproval: NonNullable<MessageActionHandlers["planApproval"]> },
  approvalMode: string | undefined
): Pick<MessageActionHandlers, "planApproval"> {
  return approvalMode === "plan"
    ? { planApproval: (params) => store.resolvePlanApproval(params) }
    : {};
}

const buttonStyle = (mode: ThemeMode, primary: boolean): CSSProperties => {
  const palette = paletteFor(mode);
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 12px",
    borderRadius: radii.pill,
    border: `1px solid ${primary ? palette.accentFill : palette.borderSoft}`,
    background: primary ? palette.accentFill : "transparent",
    color: primary ? palette.onAccent : palette.ink,
    ...sizeStyle("bodySmall"),
    cursor: "default"
  };
};

export function PlanApprovalCard({
  mode,
  messageId,
  onResolve
}: PlanApprovalCardProps): JSX.Element {
  const [busy, setBusy] = useState<"approve" | "feedback" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ready = busy === null;

  const approve = (): void => {
    if (!ready) return;
    setBusy("approve");
    setError(null);
    void onResolve({ messageId, decision: "approve" }).then((result) => {
      setBusy(null);
      if (!result.success) setError(result.reason ?? uiText("chat.approval.failed"));
    });
  };
  const sendFeedback = (): void => {
    const text = feedback.trim();
    if (!ready || !text) return;
    setBusy("feedback");
    setError(null);
    void onResolve({ messageId, decision: "request_changes", feedback: text }).then((result) => {
      setBusy(null);
      if (!result.success) setError(result.reason ?? uiText("chat.approval.failed"));
      else setFeedback("");
    });
  };
  usePromptShortcuts(ready, { onEnter: approve });

  return (
    <div
      data-testid="plan-approval-card"
      style={{ ...inlinePromptCardStyle(mode), marginTop: 8, marginBottom: 4 }}
    >
      <InlinePromptHeader
        mode={mode}
        glyph="clipboard-text"
        title={uiText("chat.approval.planApproval")}
      />
      <p style={{ margin: 0, ...sizeStyle("bodySmall"), opacity: 0.85 }}>
        {uiText("chat.approval.planPaused")}
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          data-testid="plan-approve"
          disabled={!ready}
          onClick={approve}
          style={buttonStyle(mode, true)}
        >
          {busy === "approve" ? uiText("chat.approval.approving") : uiText("chat.approval.approve")}
        </button>
        <span style={{ ...sizeStyle("caption"), opacity: 0.6 }}>⏎</span>
      </div>
      <div
        style={{ ...inlinePromptWellStyle(mode), display: "flex", flexDirection: "column", gap: 8 }}
      >
        <textarea
          data-testid="plan-feedback"
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
          placeholder={uiText("chat.approval.feedbackPlaceholder")}
          rows={2}
          style={{
            resize: "vertical",
            border: "none",
            background: "transparent",
            color: "inherit",
            ...sizeStyle("bodySmall"),
            fontFamily: "inherit"
          }}
        />
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            data-testid="plan-request-changes"
            disabled={!ready || feedback.trim().length === 0}
            onClick={sendFeedback}
            style={buttonStyle(mode, false)}
          >
            {busy === "feedback"
              ? uiText("chat.approval.sendingFeedback")
              : uiText("chat.approval.requestChanges")}
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" style={{ margin: 0, ...sizeStyle("bodySmall") }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
