/**
 * The plan-approval card on the plan turn. The runtime marks the plan-mode
 * answer (`StoreMessage.planApproval`) and owns the decision
 * (`resolvePlanApproval`): approve leaves plan mode and admits the proceed
 * turn; request-changes stays in plan mode and sends the feedback. The card
 * never composes those calls itself.
 */

import { useState, type JSX } from "react";
import type { PlanApprovalAnswer, PlanStepView } from "../../domain/plan-approval.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import {
  inlinePromptCardStyle,
  inlinePromptWellStyle,
  InlinePromptHeader,
  usePromptShortcuts
} from "../interactions/inline-prompt-chrome.js";

export interface PlanApprovalCardProps {
  mode: ThemeMode;
  plan: Pick<ChatMessage, "id" | "planSteps">;
  onResolve: (params: PlanApprovalAnswer) => Promise<{ success: boolean; reason?: string }>;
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

function approveLabel(taken: number, total: number): string {
  return taken === total
    ? uiText("chat.approval.approve")
    : uiText("chat.approval.approveSteps", { taken, total });
}

/** The plan's steps, all ticked at first; an unticked one is left out. */
function PlanStepList({
  mode,
  steps,
  leftOut,
  onChange
}: {
  mode: ThemeMode;
  steps: readonly PlanStepView[];
  leftOut: ReadonlySet<string>;
  onChange: (leftOut: ReadonlySet<string>) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const toggle = (id: string): void => {
    const next = new Set(leftOut);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, ...sizeStyle("bodySmall") }}>
      <span style={{ color: palette.inkMuted }}>{uiText("chat.approval.untickSteps")}</span>
      {steps.map((step) => {
        const taken = !leftOut.has(step.id);
        return (
          <label key={step.id} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <input
              type="checkbox"
              className="cx-checkbox"
              style={{ marginTop: 2 }}
              checked={taken}
              onChange={() => toggle(step.id)}
            />
            <span style={{ minWidth: 0, color: taken ? palette.ink : palette.inkMuted }}>
              {step.title}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** Asking for changes: the plan stays and the text goes to Mokun. */
function FeedbackWell({
  mode,
  feedback,
  ready,
  sending,
  onEdit,
  onSend
}: {
  mode: ThemeMode;
  feedback: string;
  ready: boolean;
  sending: boolean;
  onEdit: (text: string) => void;
  onSend: () => void;
}): JSX.Element {
  return (
    <div
      style={{ ...inlinePromptWellStyle(mode), display: "flex", flexDirection: "column", gap: 8 }}
    >
      <textarea
        data-testid="plan-feedback"
        value={feedback}
        onChange={(event) => onEdit(event.target.value)}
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
        <Button
          mode={mode}
          size="medium"
          data-testid="plan-request-changes"
          disabled={!ready || feedback.trim().length === 0}
          onClick={onSend}
        >
          {sending
            ? uiText("chat.approval.sendingFeedback")
            : uiText("chat.approval.requestChanges")}
        </Button>
      </div>
    </div>
  );
}

export function PlanApprovalCard({ mode, plan, onResolve }: PlanApprovalCardProps): JSX.Element {
  const { id: messageId, planSteps: steps = [] } = plan;
  const [busy, setBusy] = useState<"approve" | "feedback" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const ready = busy === null;
  const taken = steps.filter((step) => !leftOut.has(step.id)).length;
  const approvable = ready && (steps.length === 0 || taken > 0);

  const approve = (): void => {
    if (!approvable) return;
    setBusy("approve");
    setError(null);
    void onResolve({
      messageId,
      decision: "approve",
      ...(leftOut.size > 0 ? { leaveOut: [...leftOut] } : {})
    }).then((result) => {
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
      {steps.length > 0 ? (
        <PlanStepList mode={mode} steps={steps} leftOut={leftOut} onChange={setLeftOut} />
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Button
          mode={mode}
          variant="primary"
          size="medium"
          data-testid="plan-approve"
          disabled={!approvable}
          onClick={approve}
        >
          {busy === "approve"
            ? uiText("chat.approval.approving")
            : approveLabel(taken, steps.length)}
        </Button>
        <span style={{ ...sizeStyle("caption"), opacity: 0.6 }}>⏎</span>
      </div>
      <FeedbackWell
        mode={mode}
        feedback={feedback}
        ready={ready}
        sending={busy === "feedback"}
        onEdit={setFeedback}
        onSend={sendFeedback}
      />
      {error ? (
        <p role="alert" style={{ margin: 0, ...sizeStyle("bodySmall") }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
