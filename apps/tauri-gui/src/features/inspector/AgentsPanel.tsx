/**
 * Inspector Agents tab (code mode): every sub-agent of the session, running
 * ones first. Selecting one drills into its details behind an "All agents"
 * back row — the inspector store's `selectedSubAgentId`, so anything that
 * opens an agent (a transcript row, a desk-pet cup) lands here too.
 */

import type { CSSProperties, JSX } from "react";
import {
  isSubAgentRunning,
  subAgentTypeLabel,
  type SubAgentRun
} from "../../domain/sub-agent-runs.js";
import {
  SUB_AGENT_OUTCOME_LABEL,
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  subAgentTokensLabel
} from "../../domain/sub-agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { SubAgentDetailContent } from "../chat/SubAgentDetailContent.js";
import { SubAgentIcon } from "../chat/SubAgentIcon.js";
import { SubAgentStatusGlyph, subAgentStatusTint, useNow } from "../chat/SubAgentStatusGlyph.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  radii,
  sizeStyle
} from "../../ui/theme/tokens.js";

export interface AgentsPanelProps {
  mode: ThemeMode;
  runs: ReadonlyArray<SubAgentRun>;
  selectedId: string | null;
  onSelect: (agentId: string | null) => void;
  /** Ends a running agent; false when it could not be stopped. */
  onStop?: ((agentId: string) => Promise<boolean>) | undefined;
}

/** Side padding of the Agents tab. @provenance design */
const INSET = 14;

export function AgentsPanel({
  mode,
  runs,
  selectedId,
  onSelect,
  onStop
}: AgentsPanelProps): JSX.Element {
  const running = runs.filter(isSubAgentRunning);
  const now = useNow(running.length > 0);
  const selected = selectedId === null ? null : runs.find((run) => run.agentId === selectedId);
  if (selected) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <BackRow mode={mode} onBack={() => onSelect(null)} />
        <SubAgentDetailContent
          mode={mode}
          name={selected.name}
          model={selected.model}
          now={now}
          inset={INSET}
          stop={onStop && (() => onStop(selected.agentId))}
          stepsOpen={false}
        />
      </div>
    );
  }
  const done = runs.filter((run) => !isSubAgentRunning(run));
  return (
    <div
      className="cx-fade-in"
      style={{ display: "flex", flexDirection: "column", gap: 16, padding: `16px ${INSET - 4}px` }}
    >
      <Group
        mode={mode}
        title={uiText("subAgents.groupRunning", { n: running.length })}
        runs={running}
        now={now}
        onSelect={onSelect}
      />
      <Group
        mode={mode}
        title={uiText("subAgents.groupDone", { n: done.length })}
        runs={done}
        now={now}
        onSelect={onSelect}
      />
    </div>
  );
}

function BackRow({ mode, onBack }: { mode: ThemeMode; onBack: () => void }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <PaneHeader mode={mode} divider="section">
      <button
        type="button"
        onClick={onBack}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: 0,
          ...sizeStyle("label", "semibold"),
          color: palette.accent
        }}
      >
        <PhosphorGlyph id="caret-left" size={iconSizes.caption} />
        {uiText("subAgents.back")}
      </button>
    </PaneHeader>
  );
}

function Group({
  mode,
  title,
  runs,
  now,
  onSelect
}: {
  mode: ThemeMode;
  title: string;
  runs: ReadonlyArray<SubAgentRun>;
  now: number;
  onSelect: (agentId: string) => void;
}): JSX.Element | null {
  if (runs.length === 0) return null;
  const palette = paletteFor(mode);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <h3
        style={{
          margin: 0,
          padding: "0 4px 4px",
          ...sizeStyle("bodySmall", "semibold"),
          color: palette.inkMuted
        }}
      >
        {title}
      </h3>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          gap: 2
        }}
      >
        {runs.map((run) => (
          <li key={run.agentId}>
            <AgentRow mode={mode} run={run} now={now} onSelect={() => onSelect(run.agentId)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AgentRow({
  mode,
  run,
  now,
  onSelect
}: {
  mode: ThemeMode;
  run: SubAgentRun;
  now: number;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { model } = run;
  const running = model.status === "running";
  const stopped = model.status === "interrupted";
  const type = subAgentTypeLabel(model);
  const tokens = subAgentTokensLabel(model.tokens);
  const facts = [
    subAgentStepCountLabel(model.rail.length + model.omittedSteps),
    subAgentElapsedLabel(model.startedAt, model.endedAt ?? now),
    ...(tokens ? [tokens] : [])
  ].join(" · ");
  const tint = subAgentStatusTint(model.status, mode);
  return (
    <button
      type="button"
      data-role="agent-row"
      data-status={model.status}
      onClick={onSelect}
      className="cx-sub-agent-compact"
      style={
        {
          display: "flex",
          alignItems: running ? "flex-start" : "center",
          gap: 10,
          width: "100%",
          padding: running ? "8px 8px" : "6px 8px",
          border: 0,
          borderRadius: radii.row,
          cursor: "default",
          textAlign: "start",
          color: stopped ? palette.inkMuted : palette.inkSecondary,
          ["--cx-row-hover" as string]: withAlpha(palette.panelMuted, 0.6)
        } as CSSProperties
      }
    >
      <SubAgentIcon icon={run.icon} size={running ? 36 : 28} muted={stopped} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            style={{
              ...sizeStyle("body", "semibold"),
              color: stopped ? palette.inkMuted : palette.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {run.name}
          </span>
          {running && type ? (
            <span
              style={{
                flexShrink: 0,
                padding: "0 6px",
                borderRadius: radii.badge,
                ...sizeStyle("caption", "medium"),
                color: palette.inkMuted,
                background: withAlpha(palette.panelMuted, 0.8)
              }}
            >
              {type}
            </span>
          ) : null}
          {!running ? (
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkMuted,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {model.title}
            </span>
          ) : null}
        </span>
        {running ? (
          <>
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkMuted,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden"
              }}
            >
              {model.title}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <SubAgentStatusGlyph mode={mode} status="running" size={iconSizes.caption} />
              <span
                className="cx-pulse"
                style={{
                  ...sizeStyle("bodySmall"),
                  color: palette.inkSecondary,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}
              >
                {model.activityLine}
              </span>
            </span>
            <span
              style={{
                ...sizeStyle("caption"),
                color: palette.inkMuted,
                fontVariantNumeric: "tabular-nums"
              }}
            >
              {facts}
            </span>
          </>
        ) : (
          <span
            style={{
              ...sizeStyle("bodySmall"),
              fontVariantNumeric: "tabular-nums",
              color: model.status === "failed" ? withAlpha(tint, 0.95) : palette.inkMuted
            }}
          >
            {SUB_AGENT_OUTCOME_LABEL[model.status]}
            <span style={{ color: palette.inkMuted }}> · {facts}</span>
          </span>
        )}
      </span>
    </button>
  );
}
