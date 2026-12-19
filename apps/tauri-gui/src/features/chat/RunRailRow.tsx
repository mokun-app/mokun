/**
 * The rounds of an edit → check loop on one file (`TurnGroupRun`), listed when its chip
 * opens: one line per round — its edits and searches, the thoughts that led in, and the
 * check that closed it; a round nobody checked yet says nothing about a check.
 * A failure a later step retried sits under its round as a quiet retry line, and
 * a round opens to its steps' own detail bodies.
 */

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
import { RetryLine } from "./RetryLine.js";
import { RowBodies } from "./RowBodies.js";
import { RailGutter, useRailOpen } from "./RailDisclosure.js";
import type { ChipView } from "./rail-beat-view.js";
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
  const body = resolveRowBody(own, (id) => detailHost?.messageFor(id) ?? null);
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

/** The rounds an opened run chip lists: one line each, with the retries that sit under them. */
export function RunRounds({
  mode,
  chatFontSize,
  view
}: {
  mode: ThemeMode;
  chatFontSize: number;
  view: ChipView;
}): JSX.Element | null {
  const run = view.run;
  if (!run) return null;
  const uiSize = proseMatchedSize(chatFontSize);
  const byId = new Map(view.members.map((step) => [step.id, step]));
  return (
    <>
      <ul
        data-role="run-rounds"
        style={{
          listStyle: "none",
          margin: 0,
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
      {view.retrySteps.length > 0 ? (
        <RetryLine mode={mode} uiSize={uiSize} steps={view.retrySteps} indent={0} />
      ) : null}
    </>
  );
}
