/**
 * A dry run's question about one tool of a connected app: run it for real, or
 * skip it (simulated). The same words in the chat's permission bar, on the
 * "Waiting for you" card and in the editor's dry-run panel; the runtime
 * decides whether the question exists and what each answer does
 * (`resolvePermission`), and offers no rule to remember.
 */

import { useState, type JSX, type ReactNode } from "react";
import type { DryRunAskView } from "../../domain/agent-dry-run.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export type DryRunAnswer = "run" | "skip";

export function DryRunAsk({
  mode,
  tool,
  ask,
  extra,
  onAnswer
}: {
  mode: ThemeMode;
  /** The tool as a person reads it. */
  tool: string;
  ask: DryRunAskView;
  /** A button that goes before the two answers. */
  extra?: ReactNode;
  /** Resolves to an error message, null on success. */
  onAnswer: (answer: DryRunAnswer) => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (choice: DryRunAnswer): Promise<void> => {
    setBusy(true);
    setError(null);
    const failure = await onAnswer(choice);
    setBusy(false);
    if (failure !== null) setError(failure);
  };
  const caption = { ...sizeStyle("caption"), color: palette.inkMuted } as const;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
        {uiText("agents.dryRun.ask.title", { tool })}
      </strong>
      <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
        {uiText("agents.dryRun.ask.explain")}
      </span>
      {ask.hint ? (
        <span style={caption}>{uiText(`agents.permissions.toolHint.${ask.hint}`)}</span>
      ) : null}
      {ask.argsSummary ? (
        <span style={{ ...caption, overflowWrap: "anywhere" }}>{ask.argsSummary}</span>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {extra}
        <Button mode={mode} size="compact" disabled={busy} onClick={() => void answer("skip")}>
          {uiText("agents.dryRun.ask.skip")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          variant="primary"
          disabled={busy}
          onClick={() => void answer("run")}
        >
          {uiText("agents.dryRun.ask.run")}
        </Button>
      </div>
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
    </div>
  );
}
