/**
 * Building blocks of the chat Overview (Swift `ChatOverviewPanel` private
 * views): the empty hero's card, the plan rows and the source rows, both on the
 * panel text ladder. Presentation only — projections live in `chat-overview-model.ts`.
 */

import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import type { CSSProperties, JSX, ReactNode } from "react";
import { useEffect, useRef } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { TodoStatus } from "../../domain/todo.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PanelListRow, PanelTile } from "../../ui/primitives/PanelList.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  paletteFor,
  tintColor,
  withAlpha,
  type ThemeMode,
  type TintKey,
  radii,
  elevation,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { openCitationSource } from "../chat/Citations.js";
import type { OverviewSource } from "./chat-overview-model.js";

export function overviewCardStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    borderRadius: radii.panel,
    background: withAlpha(palette.panelBackground, 0.9),
    border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
    boxShadow: elevation("raised"),
    boxSizing: "border-box"
  };
}

/** In-progress glyph with the Swift `.symbolEffect(.pulse)` (skipped for reduced motion). */
function PulsingGlyph({ children }: { children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== "function" || prefersReducedMotion()) return;
    const animation = el.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], {
      duration: 1400,
      iterations: Number.POSITIVE_INFINITY,
      easing: "ease-in-out"
    });
    return () => animation.cancel();
  }, []);
  return (
    <span ref={ref} style={{ display: "inline-flex" }}>
      {children}
    </span>
  );
}

function todoStatusLabel(status: TodoStatus): string {
  switch (status) {
    case "completed":
      return uiText("inspector.status.done");
    case "in_progress":
      return uiText("inspector.status.inProgress");
    case "cancelled":
      return uiText("inspector.status.cancelled");
    case "pending":
      return uiText("inspector.status.pending");
  }
}

export function OverviewTodoRow({
  mode,
  text,
  status
}: {
  mode: ThemeMode;
  text: string;
  status: TodoStatus;
}): JSX.Element {
  const palette = paletteFor(mode);
  const glyph =
    status === "completed" ? (
      <span style={{ display: "inline-flex", color: palette.success }}>
        <PhosphorGlyph id="check-circle" size={iconSizes.control} />
      </span>
    ) : status === "in_progress" ? (
      <PulsingGlyph>
        <span style={{ display: "inline-flex", color: palette.accentFill }}>
          <PhosphorGlyph id="circle-dashed" size={iconSizes.control} />
        </span>
      </PulsingGlyph>
    ) : (
      <span style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph
          id={status === "cancelled" ? "minus-circle" : "circle"}
          size={iconSizes.control}
        />
      </span>
    );
  const ink = status === "in_progress" ? "ink" : status === "pending" ? "inkSecondary" : "inkMuted";
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "6px 0" }}>
      <span
        role="img"
        aria-label={todoStatusLabel(status)}
        style={{ width: 16, flexShrink: 0, display: "inline-flex", paddingTop: 1 }}
      >
        {glyph}
      </span>
      <span
        data-selectable=""
        style={{
          minWidth: 0,
          ...tierStyle(mode, "row", {
            weight: status === "in_progress" ? "medium" : "regular",
            ink
          }),
          textDecoration: status === "cancelled" ? "line-through" : undefined,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
          overflowWrap: "anywhere"
        }}
      >
        {text}
      </span>
    </li>
  );
}

/** One cited source: the site's icon, else the domain's letter (a document for a file), over the title, the domain as detail unless it is the title. */
export function OverviewSourceRow({
  mode,
  source
}: {
  mode: ThemeMode;
  source: OverviewSource;
}): JSX.Element {
  const isFile = source.target.kind === "managedPath";
  return (
    <PanelListRow
      mode={mode}
      tooltip={source.url}
      aria-label={`${source.title} — ${source.domain}`}
      onClick={(event) => openCitationSource(event, source.target)}
      tile={
        isFile ? (
          <PanelTile mode={mode} glyph="file-text" />
        ) : source.favicon ? (
          <PanelTile mode={mode} icon={source.favicon} />
        ) : (
          <PanelTile mode={mode} letter={source.domain.slice(0, 1).toUpperCase()} />
        )
      }
      title={source.title}
      detail={source.title === source.domain ? null : source.domain}
    />
  );
}

function HeroTile({
  mode,
  glyph,
  tint,
  rotate,
  offsetX
}: {
  mode: ThemeMode;
  glyph: string;
  tint: TintKey;
  rotate: number;
  offsetX: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const color = tintColor(mode, tint);
  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        left: `calc(50% - 26px + ${offsetX}px)`,
        top: offsetX === 0 ? 10 : 16,
        width: 52,
        height: 52,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.card,
        color,
        background: `linear-gradient(${withAlpha(color, 0.1)}, ${withAlpha(color, 0.1)}), ${palette.panelBackground}`,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        boxShadow: elevation("raised"),
        transform: rotate === 0 ? undefined : `rotate(${rotate}deg)`
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.large} />
    </span>
  );
}

export function OverviewEmptyHero({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        ...overviewCardStyle(mode),
        marginTop: 24,
        padding: "28px 20px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 14,
        textAlign: "center"
      }}
    >
      <div style={{ position: "relative", width: "100%", height: 72 }}>
        <HeroTile mode={mode} glyph="file-text" tint="blue" rotate={-10} offsetX={-30} />
        <HeroTile mode={mode} glyph="globe" tint="teal" rotate={10} offsetX={30} />
        <HeroTile mode={mode} glyph="list-checks" tint="accent" rotate={0} offsetX={0} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("inspector.overview.emptyTitle")}
        </span>
        <span style={{ ...roleStyle("caption", "inherit"), color: palette.inkMuted }}>
          {uiText("inspector.overview.emptyText")}
        </span>
      </div>
    </div>
  );
}
