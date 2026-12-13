/**
 * An edit → check loop on one file as one rail row (`TurnGroupRun`): the pencil,
 * what the run did, the file and how many edits it took. Opened, it lists one
 * line per round — its edits and searches, the thoughts that led in, and the
 * check that closed it; a round nobody checked yet says nothing about a check.
 * A failure a later step retried sits under its round as a quiet retry line, and
 * a round opens to its steps' own detail bodies.
 */

import { railRowFacts } from "../../domain/rail-row-facts.js";
import type { JSX } from "react";
import type { ChatStepView, TurnRunRoundView } from "../../domain/presentation.js";
import { subAgentElapsedLabel } from "../../domain/sub-agents.js";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  proseMatchedSize,
  radii,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { ActivityEllipsis } from "./StepGlyph.js";
import { RetryLine } from "./RetryLine.js";
import { RowBodies } from "./RowBodies.js";
import { RailCluster } from "./RailCluster.js";
import { RailGutter, useRailOpen } from "./RailDisclosure.js";
import type { RailRowView } from "./rail-row-view.js";
import { resolveRowBody } from "./step-body.js";
import { useStepDetailHost } from "./step-detail-host.js";

/**
 * A check shorter than this shows no time.
 * @provenance design
 */
const MIN_CHECK_MS = 500;

const roundCell = turnActivityMetrics.columnWidth;
const roundIndent = turnActivityMetrics.disclosureWidth + roundCell;

function RoundLine({
  mode,
  uiSize,
  round,
  index,
  steps
}: {
  mode: ThemeMode;
  uiSize: number;
  round: TurnRunRoundView;
  index: number;
  steps: readonly ChatStepView[];
}): JSX.Element {
  const palette = paletteFor(mode);
  const detailHost = useStepDetailHost();
  const { open, toggle } = useRailOpen();
  const failed = steps.filter((step) => step.phase === "failed");
  const own = steps.filter((step) => step.phase !== "failed");
  const body = resolveRowBody(own, (id) => detailHost?.messageFor(id) ?? null, undefined);
  const parts = [
    round.edits > 0 ? uiText("chat.turn.runEdits", { count: round.edits }) : "",
    round.lookups > 0 ? uiText("chat.turn.runSearches", { count: round.lookups }) : ""
  ].filter(Boolean);
  const inBrowser = own.some((step) => step.icon === "browser");
  const checkTime =
    round.checkMs !== undefined && round.checkMs >= MIN_CHECK_MS
      ? subAgentElapsedLabel(0, Math.round(round.checkMs / 1000) * 1000)
      : null;
  const quiet = withAlpha(palette.railInk, 0.7);
  const line = (
    <>
      <RailGutter mode={mode} expandable={body !== null} open={open} />
      <span
        aria-label={uiText("chat.turn.runRound", { n: index + 1 })}
        style={{
          width: roundCell,
          flexShrink: 0,
          textAlign: "center",
          fontVariantNumeric: "tabular-nums",
          color: quiet
        }}
      >
        {index + 1}
      </span>
      <span style={{ flexShrink: 0, whiteSpace: "nowrap" }}>{parts.join(" · ")}</span>
      {round.thoughts > 0 ? (
        <span
          aria-label={uiText("chat.turn.runThoughts", { count: round.thoughts })}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            color: quiet,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          <Icon id="memory" size={iconSizes.caption} />
          {round.thoughts}
        </span>
      ) : null}
      {round.checked ? (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          <PhosphorGlyph id="check" size={iconSizes.caption} />
          <span style={{ whiteSpace: "nowrap" }}>
            {inBrowser ? uiText("chat.turn.runCheckedBrowser") : uiText("chat.turn.runChecked")}
          </span>
          {checkTime ? (
            <span style={{ fontVariantNumeric: "tabular-nums", color: quiet }}>{checkTime}</span>
          ) : null}
        </span>
      ) : null}
    </>
  );
  const lineStyle = {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
    minHeight: turnActivityMetrics.rowMinHeight,
    fontFamily: fontStacks.chrome,
    fontSize: uiSize,
    lineHeight: 1.2,
    color: palette.railInk
  } as const;
  return (
    <li data-role="run-round" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {body ? (
        <button
          type="button"
          className="cx-hover-row cx-rail-line"
          aria-expanded={open}
          onClick={toggle}
          style={{
            ...lineStyle,
            width: "100%",
            padding: 0,
            border: 0,
            borderRadius: radii.row,
            background: "transparent",
            textAlign: "start",
            cursor: "default"
          }}
        >
          {line}
        </button>
      ) : (
        <div style={{ ...lineStyle, cursor: "default" }}>{line}</div>
      )}
      {body && open ? (
        <RowBodies mode={mode} uiSize={uiSize} body={body} indent={roundIndent} />
      ) : null}
      {round.retries > 0 && failed.length > 0 ? (
        <RetryLine mode={mode} uiSize={uiSize} steps={failed} indent={roundIndent} />
      ) : null}
    </li>
  );
}

export function RunRailRow({
  mode,
  chatFontSize,
  view,
  enter = false
}: {
  mode: ThemeMode;
  chatFontSize: number;
  view: RailRowView;
  /** The row was appended to a live group: it fades in once. */
  enter?: boolean;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const { open, toggle } = useRailOpen();
  const run = view.run;
  if (!run) return null;
  const uiSize = proseMatchedSize(chatFontSize);
  const contentLeading = turnActivityMetrics.contentLeading;
  const byId = new Map(view.members.map((step) => [step.id, step]));
  const edits = run.rounds.reduce((sum, round) => sum + round.edits, 0);
  const running = view.row.phase === "running" || view.row.phase === "pending";
  const target = railRowFacts({
    title: run.title,
    detail: run.targetLabel,
    programs: [],
    running,
    failed: false,
    merged: true
  }).detail;
  return (
    <li
      {...(enter ? { className: "cx-row-in" } : {})}
      data-kind="run"
      data-phase={view.row.phase}
      style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}
    >
      <button
        type="button"
        className="cx-hover-row cx-rail-line"
        aria-expanded={open}
        onClick={toggle}
        {...(run.targetPath && run.targetPath !== target ? { title: run.targetPath } : {})}
        style={{
          minWidth: 0,
          minHeight: turnActivityMetrics.rowMinHeight,
          display: "flex",
          alignItems: "center",
          paddingInline: 4,
          marginInline: -4,
          border: 0,
          borderRadius: radii.row,
          background: "transparent",
          textAlign: "start",
          cursor: "default",
          fontFamily: fontStacks.chrome,
          fontSize: uiSize,
          lineHeight: 1.2,
          color: palette.railInk
        }}
      >
        <RailGutter mode={mode} expandable open={open} />
        <span
          aria-hidden="true"
          style={{
            width: turnActivityMetrics.columnWidth,
            height: turnActivityMetrics.rowMinHeight,
            marginInlineEnd: turnActivityMetrics.iconTextGap,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          {running ? (
            <ActivityEllipsis size={turnActivityMetrics.iconSize} />
          ) : (
            <Icon id="write" size={turnActivityMetrics.iconSize - 1} />
          )}
        </span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ flexShrink: 0, whiteSpace: "nowrap" }}>{run.title}</span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {target}
          </span>
          <RailCluster steps={view.members} uiSize={uiSize}>
            <span>{uiText("chat.turn.runEdits", { count: edits })}</span>
          </RailCluster>
        </span>
      </button>
      {open ? (
        <ul
          data-role="run-rounds"
          style={{
            listStyle: "none",
            margin: 0,
            marginInlineStart: contentLeading - turnActivityMetrics.disclosureWidth,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 6
          }}
        >
          {run.rounds.map((round, index) => (
            <RoundLine
              key={round.stepIds[0] ?? index}
              mode={mode}
              uiSize={uiSize}
              round={round}
              index={index}
              steps={round.stepIds.flatMap((id) => byId.get(id) ?? [])}
            />
          ))}
        </ul>
      ) : null}
      {view.retrySteps.length > 0 ? (
        <RetryLine mode={mode} uiSize={uiSize} steps={view.retrySteps} indent={contentLeading} />
      ) : null}
    </li>
  );
}
