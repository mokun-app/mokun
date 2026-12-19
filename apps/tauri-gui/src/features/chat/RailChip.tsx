/**
 * One call of a beat, as quiet text without border or fill: the glyph, what the call did (in its running form with the shimmer while it
 * runs), its targets and its outcome or diff. A chip that has something to show is a button that
 * opens its body under the beat (the row hover shows it); one without is plain content. A failure paints in the danger ink.
 */

import type { CSSProperties, JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { ChatStepView } from "../../domain/presentation.js";
import { isRunning } from "./rail-beats.js";
import { chipDiff, chipOutcome, chipTargets, chipTitle, type ChipView } from "./rail-beat-view.js";
import { StepDiffBadges } from "./StepDiffBadges.js";
import { detailIsCode } from "./step-body.js";
import { useChatSurface } from "./chat-surface.js";
import { StepGlyph } from "./StepGlyph.js";
import { MIN_RUNNING_SECONDS, runningStepSince, settledStepSeconds } from "./step-time.js";
import { useAgentChipTitle } from "./SubAgentRailRow.js";
import { useNow } from "./SubAgentStatusGlyph.js";
import { subAgentElapsedLabel } from "../../domain/sub-agents.js";

function ChipGlyph({ mode, view }: { mode: ThemeMode; view: ChipView }): JSX.Element {
  const { chip, members } = view;
  const last = members[members.length - 1];
  if (!last) return <span />;
  if (chip.kind === "explore") {
    return (
      <span style={{ color: paletteFor(mode).railInk, display: "inline-flex" }}>
        <PhosphorGlyph id="magnifying-glass" size={iconSizes.caption} />
      </span>
    );
  }
  return (
    <StepGlyph
      mode={mode}
      step={{ ...last, phase: chip.phase, ...(chip.kind === "run" ? { icon: "write" } : {}) }}
    />
  );
}

/** How long the chip's steps ran: settled, a tooltip; running, a ticking clock once it has run a few seconds. */
function useChipTime(steps: readonly ChatStepView[]): {
  settled: string | null;
  clock: string | null;
} {
  const settled = settledStepSeconds(steps);
  const since = settled === null ? runningStepSince(steps) : null;
  const now = useNow(since !== null);
  const seconds = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
  return {
    settled: settled === null ? null : subAgentElapsedLabel(0, settled * 1000),
    clock:
      since !== null && seconds >= MIN_RUNNING_SECONDS
        ? subAgentElapsedLabel(0, seconds * 1000)
        : null
  };
}

export function RailChip({
  mode,
  uiSize,
  view,
  open,
  hasBody,
  failure,
  onToggle
}: {
  mode: ThemeMode;
  uiSize: number;
  view: ChipView;
  open: boolean;
  hasBody: boolean;
  /** What went wrong, in the failure's own first line. */
  failure: string | null;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { chip } = view;
  const running = isRunning(chip.phase);
  const failed = chip.phase === "failed";
  const agentTitle = useAgentChipTitle(chip.agentId, view.members);
  const title = chip.kind === "agent" ? agentTitle : chipTitle(view);
  const targets = chipTargets(view);
  // Files and hosts are code in a code project; in a chat they are words like the rest of the row.
  const surface = useChatSurface();
  const codeTargets = surface === "code" && targets ? detailIsCode(view.members, targets) : false;
  const outcome = chipOutcome(view);
  const diff = chipDiff(view);
  const time = useChipTime(view.members);
  const ink = failed ? palette.danger : palette.railInk;
  const titleStyle: CSSProperties = running
    ? ({ "--cx-shimmer-base": ink, "--cx-shimmer-peak": palette.ink } as CSSProperties)
    : { color: ink };
  const content = (
    <>
      <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0 }}>
        <ChipGlyph mode={mode} view={view} />
      </span>
      <span
        {...(running ? { className: "cx-shimmer-text" } : {})}
        style={{ flexShrink: 0, whiteSpace: "nowrap", ...titleStyle }}
      >
        {title}
      </span>
      {targets ? (
        <span
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: ink,
            ...(codeTargets ? { fontFamily: fontStacks.mono, fontSize: uiSize - 1 } : {})
          }}
        >
          {targets}
        </span>
      ) : null}
      {failed && failure ? (
        <span
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: palette.danger
          }}
        >
          {failure}
        </span>
      ) : null}
      {time.clock ? (
        <span data-role="step-time" className="cx-xfade-in" style={{ color: palette.railInk }}>
          {time.clock}
        </span>
      ) : null}
      {outcome ? (
        <span style={{ flexShrink: 0, whiteSpace: "nowrap", color: palette.railInk }}>
          {outcome}
        </span>
      ) : null}
      {failed ? null : <StepDiffBadges mode={mode} {...diff} />}
    </>
  );
  const style: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    maxWidth: "100%",
    minHeight: 24,
    padding: "2px 6px",
    margin: "0 -6px",
    boxSizing: "border-box",
    fontFamily: fontStacks.chrome,
    fontSize: Math.min(typeScale.caption, uiSize),
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
    borderRadius: radii.row,
    color: ink
  };
  const data = {
    "data-role": "rail-chip",
    "data-kind": chip.kind,
    "data-phase": chip.phase,
    ...(time.settled ? { title: time.settled } : {})
  };
  if (!hasBody)
    return (
      <span {...data} style={style}>
        {content}
      </span>
    );
  return (
    <button
      type="button"
      {...data}
      aria-expanded={open}
      onClick={onToggle}
      className="cx-hover-row"
      style={{
        ...style,
        border: 0,
        background: "transparent",
        cursor: "default",
        textAlign: "start"
      }}
    >
      {content}
    </button>
  );
}
