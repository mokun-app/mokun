/**
 * The dry-run panel: what the agent would have done (each simulated call with
 * its access icon and arguments; an MCP call the person skipped as "Would
 * call …"), the open question about a connected app's tool and, when its rules
 * do not cover the run, "This agent needs: …" with [Allow all] and [Review].
 * The runtime ran the reads for real and recorded the rest; the client only
 * shows the record.
 */

import type { JSX } from "react";
import type { DryRunAskView } from "../../domain/agent-dry-run.js";
import { waitingToolText } from "../../domain/agent-inbox.js";
import type { AgentRunView, AgentWaitingView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { DryRunAsk, type DryRunAnswer } from "./AgentDryRunAsk.js";
import { AccessIcon } from "./AgentPermissionParts.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

/** The question the dry run waits on, and how to answer it. */
export interface DryRunAskInput {
  waiting: AgentWaitingView;
  ask: DryRunAskView;
  onAnswer: (answer: DryRunAnswer) => Promise<string | null>;
}

export interface AgentDryRunPanelProps {
  mode: ThemeMode;
  /** The dry run to show; undefined while a just-started one has no record yet. */
  run: AgentRunView | undefined;
  pending: boolean;
  /** Rules the run needed that the draft's grants do not have. */
  missing: readonly string[];
  /** A rule in words. */
  labelOf: (rule: string) => string;
  locked: boolean;
  /** The rules were added to the form and are not saved yet. */
  addedToForm: boolean;
  ask: DryRunAskInput | undefined;
  onAllowAll: () => void;
  onReview: () => void;
  onOpenChat: (run: AgentRunView) => void;
}

function WouldDoList({
  mode,
  run,
  pending
}: {
  mode: ThemeMode;
  run: AgentRunView;
  pending: boolean;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const steps = run.wouldDo ?? [];
  if (steps.length === 0) {
    // A run still going has not listed anything yet; "nothing" is only true once it ended.
    if (pending) return null;
    return (
      <p style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkSecondary }}>
        {uiText("agents.dryRun.nothing")}
      </p>
    );
  }
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
      {steps.map((step, index) => (
        <li
          key={`${index}-${step.tool}`}
          style={{
            display: "grid",
            gridTemplateColumns: "auto 1fr",
            columnGap: 8,
            alignItems: "baseline",
            ...sizeStyle("bodySmall"),
            color: palette.ink
          }}
        >
          {step.access ? (
            <AccessIcon mode={mode} access={step.access} />
          ) : (
            <span aria-hidden="true" />
          )}
          <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
            {step.access ? step.label : uiText("agents.dryRun.wouldCall", { label: step.label })}
            {step.argsSummary ? (
              <span
                style={{
                  overflowWrap: "anywhere",
                  ...sizeStyle("caption"),
                  color: palette.inkMuted
                }}
              >
                {step.argsSummary}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function AgentDryRunPanel(props: AgentDryRunPanelProps): JSX.Element {
  const { mode, run, pending, missing } = props;
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("agents.dryRun.title")}
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="shield" size={iconSizes.large} />
        </span>
        <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
          {uiText("agents.dryRun.title")}
        </strong>
      </div>
      {pending ? (
        <p role="status" style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("agents.dryRun.running")}
        </p>
      ) : null}
      {run?.status === "failed" || run?.status === "cancelled" ? (
        <InlineError mode={mode}>{run.reasonText ?? uiText("agents.dryRun.ended")}</InlineError>
      ) : run ? (
        <>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("agents.dryRun.wouldDo")}
          </span>
          <WouldDoList mode={mode} run={run} pending={pending} />
        </>
      ) : null}
      {props.ask ? (
        <DryRunAsk
          mode={mode}
          tool={waitingToolText(props.ask.waiting) ?? props.ask.waiting.agent}
          ask={props.ask.ask}
          onAnswer={props.ask.onAnswer}
        />
      ) : null}
      {missing.length > 0 ? (
        <div
          role="group"
          aria-label={uiText("agents.dryRun.needsTitle")}
          style={{ display: "grid", gap: 8 }}
        >
          <p style={{ margin: 0, ...sizeStyle("bodySmall"), color: palette.ink }}>
            {uiText("agents.dryRun.needs", {
              rules: missing.map((rule) => props.labelOf(rule)).join(", ")
            })}
          </p>
          <p style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkSecondary }}>
            {uiText("agents.dryRun.allowNote")}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button
              mode={mode}
              variant="primary"
              disabled={props.locked}
              onClick={props.onAllowAll}
            >
              {uiText("agents.dryRun.allowAll")}
            </Button>
            <Button mode={mode} onClick={props.onReview}>
              {uiText("agents.dryRun.review")}
            </Button>
          </div>
        </div>
      ) : null}
      {props.addedToForm ? (
        <p
          role="status"
          style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkSecondary }}
        >
          {uiText("agents.dryRun.addedToForm")}
        </p>
      ) : null}
      {run ? (
        <Button mode={mode} size="compact" variant="ghost" onClick={() => props.onOpenChat(run)}>
          {uiText("agents.dryRun.openChat")}
        </Button>
      ) : null}
    </section>
  );
}
