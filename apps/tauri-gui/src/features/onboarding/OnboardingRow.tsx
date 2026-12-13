/**
 * One row of an onboarding list card: a leading mark, name and a line of
 * detail, and the row's action on the right. Rows of one card are separated
 * by an inset hairline (`OnboardingList`).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { Children, Fragment, type JSX, type ReactNode } from "react";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";

export function OnboardingList({
  mode,
  children,
  label,
  bare = false
}: {
  mode: ThemeMode;
  children: ReactNode;
  label?: string;
  /** No frame of its own: a scroll container around it draws it. */
  bare?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const rows = Children.toArray(children);
  return (
    <div
      role="list"
      aria-label={label}
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        background: palette.panelBackground,
        ...(bare
          ? {}
          : {
              borderRadius: radii.card,
              boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
            })
      }}
    >
      {rows.map((row, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <Divider mode={mode} strength="section" style={{ margin: "0 16px" }} />
          ) : null}
          {row}
        </Fragment>
      ))}
    </div>
  );
}

export function OnboardingRow({
  mode,
  leading,
  title,
  detail,
  trailing,
  below,
  trailingBelow = false
}: {
  mode: ThemeMode;
  leading: ReactNode;
  title: string;
  detail?: ReactNode;
  trailing?: ReactNode;
  /** A line under the row (a failed action). */
  below?: ReactNode;
  /** Put the actions under the text, in its column, when two of them would squeeze the name. */
  trailingBelow?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="listitem"
      style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 16px" }}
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
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {title}
          </span>
          {detail ? (
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkSecondary,
                overflow: "hidden",
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2
              }}
            >
              {detail}
            </span>
          ) : null}
          {trailing && trailingBelow ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
              {trailing}
            </div>
          ) : null}
        </div>
        {trailing && !trailingBelow ? (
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
