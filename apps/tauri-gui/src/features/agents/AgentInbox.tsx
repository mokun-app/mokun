/**
 * "Results": every finished unattended run, newest first, with the All /
 * Unread / Problems filter. An unread run carries a dot; a row opens the run
 * chat, which marks it read. What is unread, quiet or a problem is the
 * runtime's (`listAgentInbox`).
 */

import type { JSX } from "react";
import type { AgentsInbox } from "../../app/use-agents-inbox.js";
import { INBOX_FILTERS, type AgentInboxFilter } from "../../domain/agent-inbox.js";
import type { AgentRunView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { SectionLabel } from "./agent-form.js";
import { AgentRunRow } from "./AgentRunRow.js";
import type { RowError } from "./AgentRowError.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function filterTitle(filter: AgentInboxFilter): string {
  return uiText(`agents.inbox.filter.${filter}`);
}

export function AgentInbox({
  mode,
  inbox,
  now,
  error,
  onOpen
}: {
  mode: ThemeMode;
  inbox: AgentsInbox;
  now?: Date | undefined;
  /** The failure of opening a result, shown under that row. */
  error?: RowError | null | undefined;
  onOpen: (run: AgentRunView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { runs } = inbox;
  return (
    <section aria-label={uiText("agents.inbox.title")} style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <SectionLabel mode={mode} title={uiText("agents.inbox.title")} />
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {inbox.canNarrow ? (
            <Button
              mode={mode}
              size="compact"
              variant={inbox.scope === "project" ? "primary" : "secondary"}
              aria-pressed={inbox.scope === "project"}
              onClick={() => inbox.onScope(inbox.scope === "project" ? "all" : "project")}
            >
              {uiText("agents.inbox.thisProject")}
            </Button>
          ) : null}
          <SegmentedControl<AgentInboxFilter>
            mode={mode}
            label={uiText("agents.inbox.filterLabel")}
            value={inbox.filter}
            onChange={inbox.onFilter}
            segments={INBOX_FILTERS.map((value) => ({
              value,
              label: filterTitle(value),
              title: filterTitle(value)
            }))}
          />
        </div>
      </div>
      {inbox.error !== null ? (
        <InlineError mode={mode}>{inbox.error}</InlineError>
      ) : runs === null ? null : runs.length === 0 ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText(`agents.inbox.empty.${inbox.filter}`)}
        </span>
      ) : (
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            borderRadius: radii.card,
            border: `1px solid ${palette.borderSoft}`,
            background: palette.panelBackground
          }}
        >
          {runs.map((run, index) => (
            <AgentRunRow
              key={run.sessionId}
              mode={mode}
              run={run}
              first={index === 0}
              now={now}
              error={error?.key === run.sessionId ? error : null}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
