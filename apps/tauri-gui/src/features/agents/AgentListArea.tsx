/** The Automations list area: the agent list with its project filter, or its loading, failure and empty states. */

import type { JSX } from "react";
import type { AgentsCommands } from "../../app/use-agents-commands.js";
import { didNotRunOf, pendingOf, type AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SidebarListSkeleton } from "../sessions/SidebarListSkeleton.js";
import { AgentList } from "./AgentList.js";
import { AgentProjectFilter } from "./AgentProjectFilter.js";
import type { RowError } from "./AgentRowError.js";
import { SectionLabel } from "./agent-form.js";
import { ALL_HOMES, filteredByHome, homesInUse } from "./agent-project-filter.js";

/** The agent list, or its loading, failure and empty states. */
export function AgentListArea({
  mode,
  commands,
  actions,
  filter,
  onFilter,
  onOpen,
  onCheck
}: {
  mode: ThemeMode;
  commands: AgentsCommands;
  /** The failure of the last row action, shown under its row. */
  actions: {
    error: RowError | null;
    runNow: (agent: AgentView) => void;
    setPaused: (agent: AgentView, paused: boolean) => void;
  };
  /** The project filter (`agent-project-filter.ts`) and its change. */
  filter: string;
  onFilter: (value: string) => void;
  onOpen: (agent: AgentView) => void;
  onCheck: (agent: AgentView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const all = commands.listing?.agents ?? [];
  const homes = commands.homes;
  const inUse = homesInUse(all);
  // A filter on a project that has no automation left shows everything again.
  const active = inUse.includes(filter) ? filter : ALL_HOMES;
  const agents = homes ? filteredByHome(all, active) : all;
  return (
    <>
      {commands.listing === null ? (
        commands.error !== null && !commands.loading ? (
          <EmptyState
            mode={mode}
            role="alert"
            glyph="warning"
            title={uiText("agents.errors.loadTitle")}
            text={commands.error}
            action={
              <Button mode={mode} size="compact" onClick={commands.onRetry}>
                {uiText("agents.retry")}
              </Button>
            }
          />
        ) : (
          <SidebarListSkeleton mode={mode} rows={3} label={uiText("agents.loading")} />
        )
      ) : agents.length === 0 ? (
        <EmptyState
          mode={mode}
          glyph="robot"
          title={uiText("agents.empty.title")}
          text={uiText("agents.empty.text")}
        />
      ) : (
        <section aria-label={uiText("agents.list.title")} style={{ display: "grid", gap: 10 }}>
          {homes && inUse.length > 1 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <AgentProjectFilter
                mode={mode}
                inUse={inUse}
                projects={homes}
                nameOf={(id) =>
                  all.find((agent) => agent.homeProjectId === id)?.homeProjectName ?? id
                }
                value={active}
                onChange={onFilter}
              />
              <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                {agents.length}
              </span>
            </div>
          ) : (
            <SectionLabel
              mode={mode}
              title={homes ? uiText("agents.list.allProjects") : uiText("agents.list.title")}
              count={agents.length}
            />
          )}
          <AgentList
            mode={mode}
            agents={agents}
            homes={homes}
            triggerDiagnostics={commands.status.triggerDiagnostics}
            pendingOf={(agent) => pendingOf(commands.status, agent)}
            didNotRunOf={(agent) => didNotRunOf(commands.status, agent)}
            error={actions.error}
            triggersHidden={commands.triggersHidden}
            onOpen={onOpen}
            onCheck={onCheck}
            onRunNow={actions.runNow}
            onSetPaused={actions.setPaused}
          />
          {commands.error !== null ? <InlineError mode={mode}>{commands.error}</InlineError> : null}
        </section>
      )}
    </>
  );
}
