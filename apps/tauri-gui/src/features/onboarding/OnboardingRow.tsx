/**
 * One row of an onboarding list card: a leading mark, name and a line of
 * detail, and the row's action on the right. Rows of one card are separated
 * by an inset hairline (`OnboardingList`); a card may end in a footer row that
 * stays in place while its rows scroll.
 */

import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { Children, Fragment, type CSSProperties, type JSX, type ReactNode } from "react";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";

/**
 * What a scrolling card keeps on a small screen: three rows and a cut one, and its footer.
 * @provenance design
 */
const FILLED_LIST_MIN_HEIGHT = 230;

/** A row's texts wrap once in a narrow card; a longer one is cut there. */
const twoLines: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
  overflowWrap: "anywhere"
};

/** The card's rows with the hairlines between them. */
function rowsOf(mode: ThemeMode, children: ReactNode): ReactNode {
  return Children.toArray(children).map((row, index) => (
    <Fragment key={index}>
      {index > 0 ? <Divider mode={mode} strength="section" style={{ margin: "0 16px" }} /> : null}
      {row}
    </Fragment>
  ));
}

export function OnboardingList({
  mode,
  children,
  label,
  footer,
  fills = false
}: {
  mode: ThemeMode;
  children: ReactNode;
  label?: string;
  /** The card's last row, outside the list (what shows more or fewer of it). */
  footer?: ReactNode;
  /** The card takes the height its column leaves and scrolls its rows inside. */
  fills?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const rows = (
    <div role="list" aria-label={label} style={{ display: "flex", flexDirection: "column" }}>
      {rowsOf(mode, children)}
    </div>
  );
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        ...(fills ? { flex: "1 1 0", minHeight: FILLED_LIST_MIN_HEIGHT } : {}),
        background: palette.panelBackground,
        borderRadius: radii.card,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {fills ? (
        <ScrollArea style={{ flex: "1 1 0", margin: "1px 1px 0" }}>{rows}</ScrollArea>
      ) : (
        rows
      )}
      {footer ? (
        <>
          <Divider mode={mode} strength="section" style={{ margin: fills ? 0 : "0 16px" }} />
          {footer}
        </>
      ) : null}
    </div>
  );
}

/** A card's last row: the one way on from its list (more of it, or one of your own). */
export function OnboardingListButton({
  mode,
  label,
  expanded,
  onClick
}: {
  mode: ThemeMode;
  label: string;
  /** Set where the row opens and closes the list above it. */
  expanded?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-expanded={expanded}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        flexShrink: 0,
        height: 40,
        border: "none",
        borderRadius: `0 0 ${radii.card}px ${radii.card}px`,
        background: "transparent",
        cursor: "default",
        ...sizeStyle("bodySmall", "semibold"),
        color: paletteFor(mode).accent
      }}
    >
      {label}
      {expanded === undefined ? null : (
        <PhosphorGlyph id={expanded ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
      )}
    </button>
  );
}

export function OnboardingRow({
  mode,
  leading,
  title,
  detail,
  trailing,
  below
}: {
  mode: ThemeMode;
  leading: ReactNode;
  title: string;
  detail?: ReactNode;
  trailing?: ReactNode;
  /** A line under the row (a failed action). */
  below?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="listitem"
      style={{ display: "flex", flexDirection: "column", gap: 10, padding: "8px 16px" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <span
          aria-hidden="true"
          style={{
            width: 36,
            height: 36,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radii.control,
            background: withAlpha(palette.accent, 0.1),
            color: palette.accent
          }}
        >
          {leading}
        </span>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span
            style={{
              fontFamily: fontStacks.chrome,
              ...sizeStyle("sectionTitle", "semibold"),
              color: palette.ink,
              ...twoLines
            }}
          >
            {title}
          </span>
          {detail ? (
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkSecondary,
                ...twoLines
              }}
            >
              {detail}
            </span>
          ) : null}
        </div>
        {trailing ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {trailing}
          </div>
        ) : null}
      </div>
      {below}
    </div>
  );
}

/** A small status dot, `success` or `warning`. */
export function StatusDot({
  mode,
  tone
}: {
  mode: ThemeMode;
  tone: "success" | "warning";
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 8,
        height: 8,
        flexShrink: 0,
        borderRadius: radii.badge,
        background: paletteFor(mode)[tone]
      }}
    />
  );
}

/** "In use" / "Key saved": a small green status chip. */
export function StatusChip({ mode, label }: { mode: ThemeMode; label: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("caption", "semibold"),
        color: palette.success
      }}
    >
      <StatusDot mode={mode} tone="success" />
      {label}
    </span>
  );
}
