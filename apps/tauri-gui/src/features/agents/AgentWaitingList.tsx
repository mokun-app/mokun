/**
 * "Waiting for you": runs of agents parked on a permission ask (runtime
 * `agentsStatus.waiting`). A dry run's question about a connected app's tool
 * has two answers, Run for real and Skip. Only this time answers the ask once; Always allow
 * writes the rule into the agent's grants and answers it; End run denies and
 * stops the run. The decision is the runtime's — these buttons only send it.
 */

import { useState, type JSX, type ReactNode } from "react";
import type { WaitingAnswer } from "../../app/use-agents-commands.js";
import { waitingToolText } from "../../domain/agent-inbox.js";
import type { DryRunAskView } from "../../domain/agent-dry-run.js";
import type { AgentWaitingView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { DryRunAsk } from "./AgentDryRunAsk.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SectionLabel } from "./agent-form.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

type Answer = (waiting: AgentWaitingView, answer: WaitingAnswer) => Promise<string | null>;
type Open = (waiting: AgentWaitingView) => Promise<string | null>;

function CardShell({ mode, children }: { mode: ThemeMode; children: ReactNode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      style={{
        display: "flex",
        gap: 10,
        padding: 14,
        borderRadius: radii.card,
        border: `1px solid ${palette.warning}`,
        borderInlineStart: `3px solid ${palette.warning}`,
        background: palette.panelBackground
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.warning }}>
        <PhosphorGlyph id="hand-palm" size={iconSizes.prominent} />
      </span>
      <div style={{ display: "grid", gap: 10, flex: 1, minWidth: 0 }}>{children}</div>
    </li>
  );
}

/** A dry run's question about a tool: Run for real or Skip, with the chat one click away. */
function DryRunCard({
  mode,
  waiting,
  ask,
  onAnswer,
  onOpen
}: {
  mode: ThemeMode;
  waiting: AgentWaitingView;
  ask: DryRunAskView;
  onAnswer: Answer;
  onOpen: Open;
}): JSX.Element {
  const [openError, setOpenError] = useState<string | null>(null);
  return (
    <CardShell mode={mode}>
      <DryRunAsk
        mode={mode}
        tool={waitingToolText(waiting) ?? waiting.agent}
        ask={ask}
        extra={
          <Button
            mode={mode}
            size="compact"
            variant="ghost"
            onClick={() => void onOpen(waiting).then(setOpenError)}
          >
            {uiText("agents.waiting.open")}
          </Button>
        }
        onAnswer={(choice) => onAnswer(waiting, choice === "run" ? "once" : "skip")}
      />
      {openError ? <InlineError mode={mode}>{openError}</InlineError> : null}
    </CardShell>
  );
}

function WaitingCard({
  mode,
  waiting,
  onAnswer,
  onOpen
}: {
  mode: ThemeMode;
  waiting: AgentWaitingView;
  onAnswer: Answer;
  onOpen: Open;
}): JSX.Element {
  const palette = paletteFor(mode);
  const tool = waitingToolText(waiting);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (waiting.dryRun) {
    return (
      <DryRunCard
        mode={mode}
        waiting={waiting}
        ask={waiting.dryRun}
        onAnswer={onAnswer}
        onOpen={onOpen}
      />
    );
  }
  const act = async (action: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    setError(null);
    const failure = await action();
    setBusy(false);
    if (failure !== null) setError(failure);
  };
  return (
    <CardShell mode={mode}>
      <div style={{ display: "grid", gap: 2 }}>
        <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
          {tool
            ? uiText("agents.waiting.wants", { agent: waiting.title, tool })
            : uiText("agents.waiting.asks", { agent: waiting.title })}
        </strong>
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
          {waiting.reason ? `${waiting.reason} · ` : ""}
          {uiText("agents.waiting.paused")}
        </span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Button
          mode={mode}
          size="compact"
          variant="ghost"
          disabled={busy}
          onClick={() => void act(() => onOpen(waiting))}
        >
          {uiText("agents.waiting.open")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          disabled={busy}
          onClick={() => void act(() => onAnswer(waiting, "end"))}
        >
          {uiText("agents.waiting.end")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          disabled={busy}
          onClick={() => void act(() => onAnswer(waiting, "once"))}
        >
          {uiText("agents.waiting.once")}
        </Button>
        {waiting.rememberRule ? (
          <Button
            mode={mode}
            size="compact"
            variant="primary"
            disabled={busy}
            onClick={() => void act(() => onAnswer(waiting, "always"))}
          >
            {uiText("agents.waiting.always")}
          </Button>
        ) : null}
      </div>
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
    </CardShell>
  );
}

export function AgentWaitingList({
  mode,
  waiting,
  onAnswer,
  onOpen
}: {
  mode: ThemeMode;
  waiting: readonly AgentWaitingView[];
  onAnswer: Answer;
  onOpen: Open;
}): JSX.Element | null {
  if (waiting.length === 0) return null;
  return (
    <section aria-label={uiText("agents.waiting.title")} style={{ display: "grid", gap: 10 }}>
      <SectionLabel mode={mode} title={uiText("agents.waiting.title")} count={waiting.length} />
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
        {waiting.map((entry) => (
          <WaitingCard
            key={entry.sessionId}
            mode={mode}
            waiting={entry}
            onAnswer={onAnswer}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}
