/**
 * A rail group's header line: the disclosure gutter, the activity icon (or plan glyph), the title
 * and right after it the cluster (summed diff, then the time or the running thought's clock).
 * ⌥-click, or "Expand all" in the line's context menu, opens the group with everything in it.
 */

import type { CSSProperties, JSX, KeyboardEvent, MouseEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  typeScale,
  weights,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ChatStepView } from "../../domain/presentation.js";
import type { RailHeader } from "../../domain/rail-header.js";
import { CrossFade } from "./CrossFade.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { RailGutter } from "./RailDisclosure.js";
import { StepDiffBadges } from "./StepDiffBadges.js";
import { StopCommandButtons } from "./StopCommandButton.js";
import { TodoStatusGlyph } from "./TodoStatusGlyph.js";
import type { exploreCollapseIcon } from "./turn-group-header.js";

/** How the plan item a group ran under stands. */
export type PlanMark = "active" | "done" | "stopped";

const GLYPH_SIZE = turnActivityMetrics.iconSize - 1;

function PlanGlyph({ mark }: { mark: PlanMark }): JSX.Element {
  if (mark === "stopped") return <PhosphorGlyph id="stop-circle" size={GLYPH_SIZE} />;
  return (
    <TodoStatusGlyph status={mark === "done" ? "completed" : "in_progress"} size={GLYPH_SIZE} />
  );
}

export interface GroupHeaderProps {
  mode: ThemeMode;
  header: RailHeader;
  label: string;
  icon: ReturnType<typeof exploreCollapseIcon>;
  chatFontSize: number;
  expanded: boolean;
  live: boolean;
  /** The title says what is happening right now: it shimmers. */
  shimmer?: boolean;
  plan: PlanMark | undefined;
  diff: { additions: number; deletions: number };
  /** Every row's body is open (the group's ⌥-click state). */
  allOpen: boolean;
  onToggle: () => void;
  /** ⌥-click and the menu's entry: open everything, or close the group again. */
  onToggleAll: () => void;
}

/** The context menu over the header; the context-menu key opens it at the line for keyboard users. */
function useHeaderMenu(props: GroupHeaderProps): {
  handlers: {
    onContextMenu: (event: MouseEvent<HTMLElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
  menu: JSX.Element | null;
} {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const handlers = {
    onContextMenu: (event: MouseEvent<HTMLElement>): void => {
      event.preventDefault();
      setAt({ x: event.clientX, y: event.clientY });
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>): void => {
      if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      setAt({ x: rect.left + 12, y: rect.bottom });
    }
  };
  const menu = at ? (
    <ContextMenu
      mode={props.mode}
      label={props.label}
      x={at.x}
      y={at.y}
      initialFocus="first"
      entries={[
        {
          kind: "item",
          id: "expand-all",
          label: props.allOpen
            ? uiText("chat.filesChanged.collapseAll")
            : uiText("chat.turn.expandAll"),
          onSelect: props.onToggleAll
        }
      ]}
      onClose={() => setAt(null)}
    />
  ) : null;
  return { handlers, menu };
}

/** The header and, behind it, the stops of the commands a shut live group has no row for. */
export function GroupHeaderLine({
  commands,
  ...header
}: GroupHeaderProps & { commands: readonly ChatStepView[] }): JSX.Element {
  const stops = StopCommandButtons({ steps: commands });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <GroupHeaderButton {...header} fitted={stops.length > 0} />
      {stops}
    </div>
  );
}

function GroupHeaderButton(props: GroupHeaderProps & { fitted?: boolean }): JSX.Element {
  const { mode, header, label, icon, chatFontSize, expanded, live, plan, diff } = props;
  const palette = paletteFor(mode);
  const { handlers, menu } = useHeaderMenu(props);
  const caption = Math.min(typeScale.caption, proseMatchedSize(chatFontSize));
  return (
    <>
      <button
        type="button"
        className="cx-turn-header cx-rail-line"
        aria-expanded={expanded}
        aria-label={label}
        onClick={(event) => (event.altKey ? props.onToggleAll() : props.onToggle())}
        {...handlers}
        style={{
          display: "flex",
          alignItems: "center",
          ...(props.fitted ? { minWidth: 0 } : { width: "100%" }),
          minHeight: turnActivityMetrics.rowMinHeight,
          padding: 0,
          fontFamily: fontStacks.chrome,
          fontSize: proseMatchedSize(chatFontSize),
          fontWeight: weights.regular,
          lineHeight: 1.2,
          color: palette.railInk,
          textAlign: "start",
          background: "transparent",
          border: 0
        }}
      >
        <RailGutter mode={mode} expandable open={expanded} />
        <span
          style={{
            width: turnActivityMetrics.columnWidth,
            marginInlineEnd: turnActivityMetrics.iconTextGap,
            flexShrink: 0,
            display: "inline-flex",
            justifyContent: "center",
            position: "relative",
            color: plan && live ? palette.accentFill : palette.railInk
          }}
          aria-hidden="true"
        >
          <CrossFade motion="slide" glyph id={plan ? `plan-${plan}` : `icon-${icon}`}>
            {plan ? <PlanGlyph mark={plan} /> : <Icon id={icon} size={GLYPH_SIZE} />}
          </CrossFade>
        </span>
        <GroupHeaderTitle
          header={header}
          danger={palette.danger}
          ink={palette.inkSecondary}
          peak={palette.ink}
          shimmer={props.shimmer === true}
          label={label}
        />
        {header.clock ? (
          <span
            data-role="turn-clock"
            style={{
              flexShrink: 0,
              marginInlineStart: 8,
              fontSize: caption,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
              color: palette.railInk
            }}
          >
            {header.clock}
          </span>
        ) : null}
        <span
          data-role="turn-cluster"
          style={{
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            marginInlineStart: 8,
            fontSize: caption,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {header.showsDiff ? (
            <StepDiffBadges mode={mode} additions={diff.additions} deletions={diff.deletions} />
          ) : null}
          {header.trailing ? (
            <span
              data-role="turn-trailing"
              style={{
                position: "relative",
                whiteSpace: "nowrap",
                color: palette.railInk
              }}
            >
              <CrossFade
                motion="slide-text"
                keep
                segments={[{ text: header.trailing }]}
                style={{ display: "inline-block" }}
              />
            </span>
          ) : null}
        </span>
      </button>
      {menu}
    </>
  );
}

/** The header's title: the headline or activity chips in the secondary ink, a failed one in the danger tone. */
function GroupHeaderTitle({
  header,
  danger,
  ink,
  peak,
  shimmer,
  label
}: {
  header: RailHeader;
  danger: string;
  ink: string;
  peak: string;
  shimmer: boolean;
  label: string;
}): JSX.Element {
  const segments =
    header.title.length === 0
      ? [{ text: label }]
      : header.title.map((part, index) => ({
          text: `${index > 0 ? ", " : ""}${part.text}`,
          ...(part.failed ? { color: danger } : {})
        }));
  const wasLive = useRef(shimmer);
  useEffect(() => {
    wasLive.current = shimmer;
  });
  return (
    <CrossFade
      motion="slide-text"
      dataRole="turn-title"
      segments={segments}
      keep={wasLive.current === shimmer}
      live={shimmer}
      holdWidth
      chips
      style={{
        ...({ "--cx-shimmer-base": ink } as CSSProperties),
        color: shimmer ? peak : ink,
        flex: "0 1 auto",
        minWidth: 0,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        fontWeight: weights.medium
      }}
    />
  );
}
