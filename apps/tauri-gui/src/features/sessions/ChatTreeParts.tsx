/** Small parts of the Chat tree: a section header (with its "+"), the quiet action row of an empty section and the quiet "Show N more" row. */

import { useState, type CSSProperties, type HTMLAttributes, type JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  iconSizes,
  motion,
  paletteFor,
  radii,
  sidebarMetrics,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { CHAT_ROW_INSET, chatIndentStyle, NAV_ROW } from "./SidebarNavRow.js";

/**
 * The air above a section title (Projects, Chats): the blocks of the sidebar part without a line.
 * @provenance design
 */
export const SECTION_GAP = 20;

export function ChatTreeSectionHeader(props: {
  mode: ThemeMode;
  title: string;
  /** The "+" of the section and its accessible name. */
  add?: { label: string; onAdd: () => void } | undefined;
  dropActive?: boolean | undefined;
  drop?: HTMLAttributes<HTMLElement> | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // The "+" shows on hover or keyboard focus only; it keeps its place so nothing shifts.
  const revealed = hovered || focused;
  const controls: CSSProperties = {
    opacity: revealed ? 1 : 0,
    pointerEvents: revealed ? undefined : "none",
    transition: `opacity ${motion.quick}`
  };
  return (
    <div
      {...props.drop}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        height: controlSizes.miniIcon + 4,
        padding: `0 ${NAV_ROW.insetX}px`,
        marginTop: SECTION_GAP,
        borderRadius: radii.row,
        background: props.dropActive ? withAlpha(palette.accent, 0.14) : undefined,
        transition: `background ${motion.quick}`
      }}
    >
      <h3
        style={{
          margin: 0,
          flex: 1,
          ...sizeStyle("caption", "semibold"),
          color: props.dropActive ? palette.accent : palette.inkMuted
        }}
      >
        {props.title}
      </h3>
      <span style={{ display: "inline-flex", ...controls }}>
        {props.add ? (
          <ToolbarButton
            mode={props.mode}
            label={props.add.label}
            glyph="plus"
            size={controlSizes.miniIcon}
            onClick={props.add.onAdd}
          />
        ) : null}
      </span>
    </div>
  );
}

/**
 * The one quiet row of an empty section ("New project", "New chat"): inkMuted regular, ink on hover. With a
 * glyph it sits on the navigation rows' edges (glyph on edge A, label on edge B); without one the label
 * starts where the list it is in puts its titles (edge B inside a project, `level` 1 to ask for it on top).
 */
export function QuietActionRow(props: {
  mode: ThemeMode;
  label: string;
  glyph?: string | undefined;
  level?: number | undefined;
  /** A list with its own row geometry (Settings › Providers) passes it and gets that list's text size. */
  metrics?: { height: number; insetX: number; glyphWidth: number } | undefined;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="cx-hover-row cx-quiet-row"
      onClick={props.onClick}
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: NAV_ROW.iconGap,
        height: props.metrics?.height ?? (props.glyph ? NAV_ROW.height : sidebarMetrics.rowHeight),
        padding: props.glyph
          ? `0 ${props.metrics?.insetX ?? NAV_ROW.insetX}px`
          : `0 ${NAV_ROW.insetX}px 0 ${CHAT_ROW_INSET}`,
        borderRadius: NAV_ROW.radius,
        textAlign: "start",
        ...(props.level ? chatIndentStyle(props.level) : {}),
        ...sizeStyle(props.metrics ? "label" : "body", "regular")
      }}
    >
      {props.glyph ? (
        <span
          aria-hidden="true"
          style={{
            width: props.metrics?.glyphWidth ?? sidebarMetrics.iconColumnWidth,
            display: "inline-flex",
            justifyContent: props.metrics ? "center" : "flex-start",
            flexShrink: 0,
            lineHeight: 0
          }}
        >
          <PhosphorGlyph id={props.glyph} size={iconSizes.toolbar} />
        </span>
      ) : null}
      <span
        style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
      >
        {props.label}
      </span>
    </button>
  );
}

/** "Show N more" / "Show less" at the end of a cut-off list, on the left edge of the rows above it. */
export function ChatTreeShowMoreRow(props: {
  mode: ThemeMode;
  title: string;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      className="cx-hover-row"
      onClick={props.onClick}
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        height: NAV_ROW.height,
        paddingInlineStart: CHAT_ROW_INSET,
        borderRadius: NAV_ROW.radius,
        textAlign: "start",
        ...sizeStyle("caption", "medium"),
        color: palette.inkMuted
      }}
    >
      {props.title}
    </button>
  );
}
