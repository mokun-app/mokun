/**
 * "Ready to run on its own?" for a saved agent, a panel under the test run.
 * "Check now" runs the unattended-start preflight (model reachable,
 * connections up, folders readable, a script's grant) on demand, starting
 * nothing. It shows what the runtime last found wrong under the current
 * definition and the answer of a fresh check. The runtime judges; the words
 * for each fact are `domain/agent-inbox.ts`.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import type { AgentsResult } from "../../application/agents-api.js";
import { diagnosticText } from "../../domain/agent-inbox.js";
import type { AgentDiagnostic, AgentView } from "../../domain/agents.js";
import type { AgentCheckView } from "../../domain/agent-templates-wire.js";
import { uiText } from "../../i18n/ui-text.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

/** The card the editor scrolls to when a result without a chat sends the user here. */
export const CHECK_CARD_ID = "agent-check";

export function AgentCheckCard({
  mode,
  agent,
  onCheck,
  autoCheck = false
}: {
  mode: ThemeMode;
  agent: AgentView;
  onCheck: (agent: AgentView) => Promise<AgentsResult<AgentCheckView>>;
  /** Checks on arrival and scrolls here: the editor was opened from a result that never ran. */
  autoCheck?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [problems, setProblems] = useState<readonly AgentDiagnostic[]>(agent.diagnostics ?? []);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await onCheck(agent);
    setBusy(false);
    if (result.ok) {
      setProblems(result.value.problems);
      setChecked(true);
    } else {
      setError(result.error);
    }
  };

  const card = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!autoCheck) return;
    card.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    void check();
    // Once, on arrival.
  }, []);

  return (
    <section
      ref={card}
      id={CHECK_CARD_ID}
      aria-label={uiText("agents.check.title")}
      style={{
        display: "grid",
        gap: 10,
        padding: 16,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="shield-check" size={iconSizes.prominent} />
        </span>
        <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
          {uiText("agents.check.title")}
        </strong>
      </div>
      <p style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkSecondary }}>
        {uiText("agents.check.note")}
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {problems.map((problem) => (
          <Badge key={`${problem.code}:${problem.subject}`} mode={mode} tone="warning">
            {diagnosticText(problem)}
          </Badge>
        ))}
        {problems.length === 0 && checked ? (
          <Badge mode={mode} tone="success">
            {uiText("agents.check.ready")}
          </Badge>
        ) : null}
      </div>
      <div>
        <Button mode={mode} size="compact" disabled={busy} onClick={() => void check()}>
          {busy ? uiText("agents.check.checking") : uiText("agents.check.now")}
        </Button>
      </div>
      {error !== null ? <InlineError mode={mode}>{error}</InlineError> : null}
    </section>
  );
}
