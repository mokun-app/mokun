import type { JSX, ReactNode } from "react";
import { useState } from "react";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { railHeader, type RailHeader } from "../../domain/rail-header.js";
import { GroupHeaderButton } from "./TurnGroupHeader.js";
import { RailOpenAllProvider } from "./RailDisclosure.js";
import {
  groupHeaderLabel,
  type exploreCollapseIcon,
  type GroupHeader
} from "./turn-group-header.js";
import type { RailProjection } from "./rail-rows.js";
import { uiText } from "../../i18n/ui-text.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";
import { Reveal } from "./Reveal.js";

/** The reader's remembered choices of one group; they last only while a live group is live. */
function useGroupChoice(groupId: string, live: boolean) {
  const [choice, setChoice] = useState<boolean | null>(() =>
    turnGroupExpansion.choice(groupId, live)
  );
  const [showAll, setShowAll] = useState(() => turnGroupExpansion.revealsAll(groupId, live));
  const [allOpen, setAllOpen] = useState(() => turnGroupExpansion.opensBodies(groupId, live));
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (wasLive) {
      turnGroupExpansion.settle(groupId);
      setChoice(null);
      setShowAll(false);
      setAllOpen(false);
    }
  }
  return { choice, setChoice, showAll, setShowAll, allOpen, setAllOpen };
}

/**
 * One thinking/tool batch — Swift `TurnCollapsedExploreGroup`. The user's
 * choice (`choice`) opens or shuts it; until then it sits at `openByDefault`.
 * A choice (and the earlier-steps reveal) made while the group is the live
 * trailing one lasts only while it is live: when it settles it snaps back to
 * the default. A choice made after that persists.
 */
export function TurnStepGroup({
  groupId,
  mode,
  header,
  icon,
  chatFontSize,
  onExpand,
  openByDefault,
  live,
  hasHeader,
  projection,
  diff,
  plan,
  foldedCard,
  children
}: {
  /** The segment id: stable for the whole turn, the key of the remembered choice. */
  groupId: string;
  mode: ThemeMode;
  header: GroupHeader;
  icon: ReturnType<typeof exploreCollapseIcon>;
  chatFontSize: number;
  onExpand: () => void;
  openByDefault: boolean;
  /** The group is the in-flight trailing one of a live turn. */
  live: boolean;
  hasHeader: boolean;
  projection: RailProjection;
  /** The +/- of the writing steps, shown before the chevron. */
  diff: { additions: number; deletions: number };
  /** The group runs one plan item: its glyph replaces the activity icon, done once the group settled. */
  plan?: "active" | "done";
  /** The settled group's last browser card: stays under the header while the group is folded. */
  foldedCard?: JSX.Element | null;
  /** Renders the rows from the given index on; the ones before it sit behind the earlier-steps fold. */
  children: (from: number, thoughtClock: string | undefined) => JSX.Element;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { choice, setChoice, showAll, setShowAll, allOpen, setAllOpen } = useGroupChoice(
    groupId,
    live
  );
  const expanded = choice ?? openByDefault;
  const from = showAll ? 0 : projection.visibleFrom;
  // The thought clock is said once: on the live line while open, in the header while folded.
  const clockOnLine = expanded && live && header.runningThoughtLabel !== null;
  const shown = railHeader({
    ...header,
    headlineText: header.headline,
    runningThoughtLabel: clockOnLine ? null : header.runningThoughtLabel,
    expanded,
    hasFoldedRows: from > 0
  });
  // ⌥-click: everything opens (the group, its folded rows, every body); once more it closes again.
  const toggleAll = (): void => {
    const open = !allOpen;
    if (open && !expanded) onExpand();
    turnGroupExpansion.rememberBodies(groupId, open, live);
    turnGroupExpansion.rememberChoice(groupId, open, live);
    setAllOpen(open);
    setChoice(open);
    if (open) {
      turnGroupExpansion.rememberRevealAll(groupId, live);
      setShowAll(true);
    }
  };
  const rows = (
    <RailOpenAllProvider value={allOpen}>
      {from > 0 ? (
        <EarlierStepsButton
          palette={palette}
          chatFontSize={chatFontSize}
          foldedSteps={projection.foldedSteps}
          onReveal={() => {
            turnGroupExpansion.rememberRevealAll(groupId, live);
            setShowAll(true);
          }}
        />
      ) : null}
      {children(from, clockOnLine ? (header.runningThoughtLabel ?? undefined) : undefined)}
    </RailOpenAllProvider>
  );
  // One tree whether or not a header shows, so the rows keep their identity when one arrives.
  const headed = hasHeader || choice !== null;
  return (
    <div data-role="turn-group">
      {headed ? (
        <GroupHeaderButton
          mode={mode}
          header={shown}
          label={groupHeaderLabel(
            clockOnLine ? { ...header, runningThoughtLabel: null } : header,
            expanded,
            from > 0
          )}
          icon={icon}
          chatFontSize={chatFontSize}
          expanded={expanded}
          live={live}
          plan={plan}
          diff={diff}
          allOpen={allOpen}
          onToggleAll={toggleAll}
          onToggle={() => {
            if (!expanded) onExpand();
            else {
              turnGroupExpansion.rememberBodies(groupId, false, live);
              setAllOpen(false);
            }
            turnGroupExpansion.rememberChoice(groupId, !expanded, live);
            setChoice(!expanded);
          }}
        />
      ) : null}
      <Reveal open={!headed || expanded}>
        <GroupRowsFrame headed={headed} palette={palette}>
          {headed ? (
            <ChipsLine header={shown} palette={palette} chatFontSize={chatFontSize} />
          ) : null}
          {rows}
        </GroupRowsFrame>
      </Reveal>
      {headed && !expanded && !live && foldedCard ? (
        <ul
          data-role="turn-folded-card"
          style={{
            listStyle: "none",
            margin: 0,
            marginTop: turnActivityMetrics.rowSpacing,
            padding: 0
          }}
        >
          {foldedCard}
        </ul>
      ) : null}
    </div>
  );
}

/** The rows' column; under a folding header it sits one step in, on a hairline from the header glyph's centre, and the gutters stay clear of it. */
function GroupRowsFrame({
  headed,
  palette,
  children
}: {
  headed: boolean;
  palette: ReturnType<typeof paletteFor>;
  children: ReactNode;
}): JSX.Element {
  return (
    <div style={{ paddingTop: headed ? turnActivityMetrics.rowSpacing : 0 }}>
      <div
        data-role="turn-group-rows"
        style={
          headed
            ? {
                marginInlineStart:
                  turnActivityMetrics.disclosureWidth + turnActivityMetrics.columnWidth / 2,
                paddingInlineStart: 8,
                borderInlineStart: `1px solid ${palette.borderSoft}`
              }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}

/** The fold above a group's rows: reveals the steps before the visible window. */
function EarlierStepsButton({
  palette,
  chatFontSize,
  foldedSteps,
  onReveal
}: {
  palette: ReturnType<typeof paletteFor>;
  chatFontSize: number;
  foldedSteps: number;
  onReveal: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="cx-hover-row"
      data-role="turn-fold"
      onClick={onReveal}
      style={{
        display: "block",
        minHeight: turnActivityMetrics.rowMinHeight,
        marginBottom: turnActivityMetrics.rowSpacing,
        padding: 0,
        paddingInlineStart: turnActivityMetrics.contentLeading,
        fontFamily: fontStacks.chrome,
        fontSize: proseMatchedSize(chatFontSize),
        lineHeight: 1.2,
        color: palette.railInk,
        fontVariantNumeric: "tabular-nums",
        textAlign: "start",
        background: "transparent",
        border: 0,
        cursor: "default"
      }}
    >
      {uiText("chat.turn.earlierSteps", { count: foldedSteps })}
    </button>
  );
}

/** The activity chips: the first line under an opened header. */
function ChipsLine({
  header,
  palette,
  chatFontSize
}: {
  header: RailHeader;
  palette: ReturnType<typeof paletteFor>;
  chatFontSize: number;
}): JSX.Element | null {
  if (header.chipsLine.length === 0) return null;
  return (
    <div
      data-role="turn-chips-line"
      style={{
        minHeight: turnActivityMetrics.rowMinHeight,
        marginBottom: turnActivityMetrics.rowSpacing,
        display: "flex",
        alignItems: "center",
        fontFamily: fontStacks.chrome,
        fontSize: Math.min(typeScale.caption, proseMatchedSize(chatFontSize)),
        fontVariantNumeric: "tabular-nums",
        color: palette.railInk
      }}
    >
      {header.chipsLine.map((chip, index) => (
        <span
          key={index}
          data-role={chip.failed ? "turn-chip-failed" : "turn-chip"}
          style={chip.failed ? { color: palette.danger } : undefined}
        >
          {index > 0 ? ", " : ""}
          {chip.text}
        </span>
      ))}
    </div>
  );
}
