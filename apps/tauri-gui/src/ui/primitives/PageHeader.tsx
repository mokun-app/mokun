/**
 * The title block of a Settings / destination page — Swift `MokunPageHeader`:
 * prose title over a one-line subtitle, trailing actions beside it. `framed` (a shell
 * modal's detail column) applies the page insets; an unframed header sits in a container
 * that already pads (a scrolling destination page).
 */

import type { JSX, ReactNode } from "react";
import { paddingBox } from "../theme/logical-box.js";
import { headerMetrics, paletteFor, type ThemeMode, roleStyle } from "../theme/tokens.js";

export function PageHeader({
  mode,
  title,
  subtitle,
  actions,
  framed = true,
  level = 2,
  textMaxWidth
}: {
  mode: ThemeMode;
  title: string;
  subtitle?: string | undefined;
  actions?: ReactNode;
  framed?: boolean;
  /** Heading level: 1 for a page that owns the window's content, 2 inside a dialog. */
  level?: 1 | 2;
  /** The reading width of the page below, so title and sections share one right edge. */
  textMaxWidth?: number | undefined;
}): JSX.Element {
  const Heading = level === 1 ? "h1" : "h2";
  const palette = paletteFor(mode);
  const m = headerMetrics;
  return (
    <header
      style={{
        flexShrink: 0,
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 16,
        ...(framed
          ? paddingBox(
              `${m.pageTopInset}px ${m.pageBottomInset}px`,
              `${m.pageInset}px`,
              `${m.pageTrailingInset}px`
            )
          : {})
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: m.pageTitleSpacing,
          minWidth: 0,
          maxWidth: textMaxWidth
        }}
      >
        <Heading
          style={{
            margin: 0,
            ...roleStyle("modalTitle"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {title}
        </Heading>
        {subtitle ? (
          <p
            style={{
              margin: 0,
              ...roleStyle("body", "inherit"),
              color: palette.inkSecondary,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden"
            }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: m.pageActionSpacing,
            flexShrink: 0
          }}
        >
          {actions}
        </div>
      ) : null}
    </header>
  );
}
