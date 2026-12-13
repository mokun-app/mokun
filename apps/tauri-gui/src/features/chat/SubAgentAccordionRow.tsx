/**
 * Sub-agent timeline row — Swift `SubAgentAccordionRow` (`SubAgentViews.swift`).
 * A running agent is a card: its coffee icon, name and goal, one live line
 * (pulse + current activity) and steps with run time. A finished one shrinks
 * to a rail-height row: icon, name, "<title> · <outcome>", facts, chevron.
 * Clicking opens the agent in the inspector's Agents tab; with the inspector
 * collapsed (or no port) it opens the details dialog (`SubAgentDetailDialog`).
 * All text comes from `domain/sub-agents.ts`; this view only lays it out.
 */

import type { JSX } from "react";
import type { CSSProperties } from "react";
import { useState } from "react";
import {
  buildSubAgentRowModel,
  SUB_AGENT_OUTCOME_LABEL,
  SUB_AGENT_STATUS_LABEL,
  SUB_AGENT_TYPE_PRESENTATION,
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  type SubAgentBlock,
  type SubAgentRowModel,
  type SubAgentType,
  type SubAgentView
} from "../../domain/sub-agents.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  weights
} from "../../ui/theme/tokens.js";
import { chatGutter, turnActivityMetrics } from "./chat-gutter.js";
import { SubAgentDetailDialog } from "./SubAgentDetailDialog.js";
import { SubAgentIcon } from "./SubAgentIcon.js";
import { SubAgentStatusGlyph, subAgentStatusTint, useNow } from "./SubAgentStatusGlyph.js";
import { useSubAgentInspector } from "./sub-agent-inspector.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SubAgentAccordionRowProps {
  mode: ThemeMode;
  block: SubAgentBlock;
  /** Live `currentAction` from `activeSubAgents` while the agent runs. */
  liveAction?: string;
  /** Roster type (`activeSubAgents`) when the agent is still listed. */
  agentType?: SubAgentType;
  /** Roster entry (full brief) for the detail dialog. */
  roster?: SubAgentView;
  chatFontSize: number;
  /** Inside the rail, which already owns the gutter. */
  inRail?: boolean;
}

const ellipsis = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
} as const;

interface RowFace {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  /** Text sizes: the transcript's UI size and the one below it. */
  uiSize: number;
  secondarySize: number;
  /** "N steps · 1m 17s". */
  facts: string;
  ariaLabel: string;
  tooltip: string;
  /** Drawn in the rail: no trailing chevron, the edge is the cluster's. */
  inRail: boolean;
  /** The click goes to the inspector, not a dialog. */
  inInspector: boolean;
  onOpen: () => void;
}

export function SubAgentAccordionRow({
  mode,
  block,
  liveAction,
  agentType,
  roster,
  chatFontSize,
  inRail = false
}: SubAgentAccordionRowProps): JSX.Element {
  const model = buildSubAgentRowModel(block, liveAction, roster);
  const running = model.status === "running";
  const [detailOpen, setDetailOpen] = useState(false);
  const now = useNow(running);
  const inspector = useSubAgentInspector();
  const agentId = model.agentId;
  const inInspector = inspector !== null && inspector.shown && agentId !== null;

  const uiSize = proseMatchedSize(chatFontSize);
  const shownType = model.agentType ?? agentType;
  const typeLabel = shownType ? SUB_AGENT_TYPE_PRESENTATION[shownType].label : null;
  const face: RowFace = {
    mode,
    name: block.name,
    model,
    uiSize,
    secondarySize: Math.max(11, uiSize - 1),
    facts: [
      subAgentStepCountLabel(model.rail.length + model.omittedSteps),
      subAgentElapsedLabel(model.startedAt, model.endedAt ?? now)
    ].join(" · "),
    ariaLabel: [
      model.title,
      block.name,
      typeLabel,
      SUB_AGENT_STATUS_LABEL[model.status],
      model.activityLine
    ]
      .filter((part): part is string => Boolean(part))
      .join(", "),
    tooltip: inInspector
      ? uiText("subAgents.open", { name: block.name })
      : uiText("chat.subAgent.showSteps", { name: block.name }),
    inRail,
    inInspector,
    onOpen: () => {
      if (inspector && inInspector && agentId !== null) inspector.open(agentId);
      else setDetailOpen(true);
    }
  };
  return (
    <div
      data-role="sub-agent"
      data-status={model.status}
      style={{
        padding: inRail
          ? `3px 0 3px ${turnActivityMetrics.disclosureWidth}px`
          : `3px ${chatGutter.rowHorizontal}px`
      }}
    >
      {running ? <RunningCard {...face} /> : <CompactRow {...face} />}
      {detailOpen ? (
        <SubAgentDetailDialog
          mode={mode}
          name={block.name}
          model={model}
          roster={roster}
          now={now}
          onClose={() => setDetailOpen(false)}
        />
      ) : null}
    </div>
  );
}

function RunningCard(face: RowFace): JSX.Element {
  const { mode, name, model, uiSize, secondarySize } = face;
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-label={face.ariaLabel}
      aria-haspopup={face.inInspector ? undefined : "dialog"}
      title={face.tooltip}
      onClick={face.onOpen}
      className="cx-sub-agent-card"
      style={
        {
          display: "flex",
          alignItems: "center",
          gap: 12,
          width: "100%",
          padding: "10px 12px",
          borderRadius: radii.cluster,
          border: 0,
          textAlign: "start",
          cursor: "default",
          fontFamily: fontStacks.chrome,
          // Hover tones come from `.cx-sub-agent-card` (globals.css).
          ["--cx-card-bg" as string]: withAlpha(palette.panelMuted, 0.34),
          ["--cx-card-bg-hover" as string]: withAlpha(palette.panelMuted, 0.62),
          ["--cx-card-ring" as string]: withAlpha(palette.borderSoft, 0.6),
          ["--cx-card-ring-hover" as string]: withAlpha(palette.borderSoft, 0.95)
        } as CSSProperties
      }
    >
      <SubAgentIcon icon={model.icon} size={30} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <span style={{ flex: 1, ...ellipsis, fontSize: uiSize, lineHeight: 1.25 }}>
            <span style={{ fontWeight: weights.semibold, color: withAlpha(palette.ink, 0.92) }}>
              {name}
            </span>
            <span style={{ marginInlineStart: 8, color: palette.inkMuted }}>{model.title}</span>
          </span>
          <RowFacts face={face} />
        </span>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            minWidth: 0,
            fontSize: secondarySize
          }}
        >
          <SubAgentStatusGlyph mode={mode} status="running" size={iconSizes.caption} />
          <span className="cx-pulse" style={{ flex: 1, ...ellipsis, color: palette.inkSecondary }}>
            {model.activityLine ?? SUB_AGENT_STATUS_LABEL.running}
          </span>
        </span>
      </span>
    </button>
  );
}

function RowFacts({ face }: { face: RowFace }): JSX.Element {
  return (
    <span
      style={{
        flexShrink: 0,
        whiteSpace: "nowrap",
        fontSize: face.secondarySize,
        fontVariantNumeric: "tabular-nums",
        color: paletteFor(face.mode).inkMuted
      }}
    >
      {face.facts}
    </span>
  );
}

function CompactRow(face: RowFace): JSX.Element {
  const { mode, name, model, uiSize } = face;
  const palette = paletteFor(mode);
  const stopped = model.status === "interrupted";
  const failed = model.status === "failed";
  return (
    <button
      type="button"
      aria-label={face.ariaLabel}
      aria-haspopup={face.inInspector ? undefined : "dialog"}
      title={face.tooltip}
      onClick={face.onOpen}
      className="cx-sub-agent-compact"
      data-tone={failed ? "failed" : stopped ? "stopped" : "done"}
      style={
        {
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          minHeight: 28,
          padding: face.inRail ? "4px 4px 4px 2px" : "4px 8px",
          borderRadius: radii.row,
          border: 0,
          textAlign: "start",
          cursor: "default",
          fontFamily: fontStacks.chrome,
          fontSize: uiSize,
          color: stopped ? palette.inkMuted : palette.inkSecondary,
          ["--cx-row-hover" as string]: withAlpha(palette.panelMuted, 0.5)
        } as CSSProperties
      }
    >
      <SubAgentIcon icon={model.icon} size={18} muted={stopped} />
      <span style={{ flex: 1, ...ellipsis, display: "flex", alignItems: "baseline", gap: 8 }}>
        <span
          style={{
            flexShrink: 0,
            fontWeight: weights.semibold,
            color: stopped ? palette.inkMuted : withAlpha(palette.ink, 0.88)
          }}
        >
          {name}
        </span>
        <span style={{ ...ellipsis, flex: 1, color: palette.inkMuted }}>
          {model.title}
          {" · "}
          <span
            style={
              failed
                ? { color: withAlpha(subAgentStatusTint(model.status, mode), 0.95) }
                : undefined
            }
          >
            {SUB_AGENT_OUTCOME_LABEL[model.status]}
          </span>
        </span>
      </span>
      <RowFacts face={face} />
      {face.inRail ? null : (
        <span
          aria-hidden="true"
          style={{ flexShrink: 0, display: "inline-flex", color: withAlpha(palette.inkMuted, 0.5) }}
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
        </span>
      )}
    </button>
  );
}
