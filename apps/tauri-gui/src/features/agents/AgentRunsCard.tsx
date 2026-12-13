/**
 * The editor's "Runs" panel for a saved agent: the latest run in detail
 * (status, how it started, duration, why it failed) and the earlier ones, each
 * opening its chat. The runtime keeps the ledger (`listAgentRuns`).
 */

import { useEffect, useState, type JSX } from "react";
import type { AgentsResult } from "../../application/agents-api.js";
import type { AgentRunView } from "../../domain/agents.js";
import { runStartText } from "../../domain/agent-inbox.js";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { Section } from "./agent-form.js";
import { AgentRunRow } from "./AgentRunRow.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function RunList({
  mode,
  label,
  runs,
  now,
  onOpen
}: {
  mode: ThemeMode;
  label: string;
  runs: readonly AgentRunView[];
  now?: Date | undefined;
  onOpen: (run: AgentRunView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>{label}</span>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          borderRadius: radii.card,
          border: `1px solid ${palette.borderSoft}`
        }}
      >
        {runs.map((run, index) => (
          <AgentRunRow
            key={run.sessionId}
            mode={mode}
            run={run}
            title={run.title ?? runStartText(run.trigger)}
            first={index === 0}
            now={now}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </div>
  );
}

export function AgentRunsCard({
  mode,
  load,
  now,
  reloadKey,
  onOpen
}: {
  mode: ThemeMode;
  load: () => Promise<AgentsResult<AgentRunView[]>>;
  now?: Date | undefined;
  /** The list is asked again when this changes (the agent as the runtime last reported it). */
  reloadKey?: unknown;
  onOpen: (run: AgentRunView) => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [runs, setRuns] = useState<AgentRunView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void load().then((result) => {
      if (!current) return;
      if (result.ok) {
        setRuns(result.value);
        setError(null);
      } else {
        setError(result.error);
      }
    });
    return () => {
      current = false;
    };
    // `load` is a fresh closure every render; the key says when the ledger may have moved.
  }, [reloadKey]);

  const open = (run: AgentRunView): void => {
    setError(null);
    void onOpen(run).then((failure) => setError(failure));
  };
  const [latest, ...earlier] = runs ?? [];
  return (
    <Section mode={mode} title={uiText("agents.runs.title")}>
      {error !== null ? <InlineError mode={mode}>{error}</InlineError> : null}
      {runs !== null && !latest ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("agents.runs.none")}
        </span>
      ) : null}
      {latest ? (
        <RunList
          mode={mode}
          label={uiText("agents.runs.latest")}
          runs={[latest]}
          now={now}
          onOpen={open}
        />
      ) : null}
      {earlier.length > 0 ? (
        <RunList
          mode={mode}
          label={uiText("agents.runs.earlier")}
          runs={earlier}
          now={now}
          onOpen={open}
        />
      ) : null}
    </Section>
  );
}
