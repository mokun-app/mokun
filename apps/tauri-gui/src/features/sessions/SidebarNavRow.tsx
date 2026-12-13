/**
 * The sidebar's one compact row — New chat, Search, the destinations and the
 * Archive entry share it: 32 pt, 8 pt radius, a 22 pt icon column (16 pt glyph,
 * flush with the column's leading edge: the one left edge every glyph, chevron,
 * section title and loose chat title of the sidebar starts on) and a 14 pt
 * regular ink label (the second edge, where a project's chats start too), an
 * optional trailing hint. The page on screen gets the selected-row card
 * (`selectedRowCardStyle`) and a semibold label, hover a lighter fill (`cx-hover-row`). A quiet
 * row (the Archive footer) sets a 12 pt regular muted label.
 */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  controlSizes,
  iconSizes,
  motion,
  paletteFor,
  radii,
  sidebarDerivedColors,
  sidebarMetrics,
  sizeStyle,
  weights,
  type ThemeMode,
  selectedRowCardStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/** Geometry shared by every sidebar row, so labels line up; a chat row is `sidebarMetrics.rowHeight` tall. */
export const NAV_ROW = {
  height: controlSizes.treeRow,
  radius: sidebarMetrics.rowCornerRadius,
  insetX: 8,
  /** The gap between a row's icon column and its label. */
  iconGap: 10
} as const;

/**
 * Where a chat inside a project starts: its title sits on the navigation labels' edge.
 * @provenance derived
 */
export const NAV_LABEL_INDENT = sidebarMetrics.iconColumnWidth + NAV_ROW.iconGap;

/** The custom property a nested chat list sets: its rows indent their content while their fill keeps the full row width. */
const CHAT_INDENT_VAR = "--cx-chat-indent";

/** Style of a nested chat list `level` steps deep (a project's chats are level 1). */
export function chatIndentStyle(level: number): Record<string, string> {
  return { [CHAT_INDENT_VAR]: `${level * NAV_LABEL_INDENT}px` };
}

/** A chat-list row's leading padding: its own inset plus the nested list's indent. */
export const CHAT_ROW_INSET = `calc(${NAV_ROW.insetX}px + var(${CHAT_INDENT_VAR}, 0px))`;

export interface SidebarNavRowProps {
  mode: ThemeMode;
  label: string;
  /** Phosphor glyph id; `leading` replaces it (the New chat circle). */
  glyph?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** The page this row opens is on screen. */
  active?: boolean;
  /** A footer-weight row: smaller, regular, muted. */
  quiet?: boolean;
  /** Hover tooltip when the label alone does not say what the row does. */
  title?: string | undefined;
  onClick: () => void;
}

export function SidebarNavRow({
  mode,
  label,
  glyph,
  leading,
  trailing,
  active = false,
  quiet = false,
  title,
  onClick
}: SidebarNavRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  return (
    <button
      type="button"
      className="cx-hover-row"
      data-selected={active}
      aria-label={label}
      title={title}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: NAV_ROW.iconGap,
        height: NAV_ROW.height,
        padding: `0 ${NAV_ROW.insetX}px`,
        border: 0,
        borderRadius: NAV_ROW.radius,
        ...selectedRowCardStyle(derived, active),
        transition: `background ${motion.quick}, box-shadow ${motion.quick}`,
        color: palette.ink,
        textAlign: "start"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: sidebarMetrics.iconColumnWidth,
          height: sidebarMetrics.iconColumnWidth,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "flex-start",
          flexShrink: 0,
          lineHeight: 0,
          // Swift `SidebarNavRow`: the glyph takes the title's colour.
          color: quiet && !active ? palette.inkMuted : palette.ink
        }}
      >
        {leading ??
          (glyph ? (
            <PhosphorGlyph id={glyph} size={quiet ? iconSizes.title : iconSizes.toolbar} />
          ) : null)}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          ...sizeStyle(quiet && !active ? "caption" : "body"),
          fontWeight: active ? weights.semibold : weights.regular,
          color: quiet && !active ? palette.inkMuted : palette.ink
        }}
      >
        {label}
      </span>
      {trailing}
    </button>
  );
}

/**
 * The ghost button at the trailing edge of "New chat": starts an incognito chat. It overlays the
 * row (a button inside a button is invalid), so the row reserves room for it at its end.
 * @provenance design
 */
const INCOGNITO_BUTTON = 24;

function IncognitoRowButton({
  mode,
  onClick
}: {
  mode: ThemeMode;
  onClick: () => void;
}): JSX.Element {
  const label = uiText("nav.sessionList.newIncognitoChat");
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="cx-hover-row"
      onClick={onClick}
      style={{
        position: "absolute",
        insetInlineEnd: 4,
        top: (NAV_ROW.height - INCOGNITO_BUTTON) / 2,
        width: INCOGNITO_BUTTON,
        height: INCOGNITO_BUTTON,
        padding: 0,
        border: 0,
        borderRadius: radii.segment,
        background: "transparent",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        color: paletteFor(mode).inkMuted
      }}
    >
      <PhosphorGlyph id="ghost" size={iconSizes.control} />
    </button>
  );
}

/** "New chat" (Swift `NewChatRowLabel`): a plain plus glyph (the accent is for primary actions), the shortcut at the end and, in the Chat tab, the incognito ghost. */
export function NewChatRow({
  mode,
  onClick,
  onIncognito,
  label = uiText("nav.sessionList.newChat")
}: {
  mode: ThemeMode;
  onClick: () => void;
  /** Starts an incognito chat (Chat tab only); shows the ghost button. */
  onIncognito?: (() => void) | undefined;
  /** The row's words; the Design tab's "New design" shares the row. */
  label?: string;
}): JSX.Element {
  const row = (
    <SidebarNavRow
      mode={mode}
      label={label}
      onClick={onClick}
      glyph="plus"
      trailing={
        onIncognito ? (
          <span aria-hidden="true" style={{ width: INCOGNITO_BUTTON, flexShrink: 0 }} />
        ) : undefined
      }
    />
  );
  if (!onIncognito) return row;
  return (
    <div style={{ position: "relative" }}>
      {row}
      <IncognitoRowButton mode={mode} onClick={onIncognito} />
    </div>
  );
}

/** "Search": the palette opens on "Everywhere". */
export function SidebarSearchRow({
  mode,
  onOpen
}: {
  mode: ThemeMode;
  onOpen: () => void;
}): JSX.Element {
  return (
    <SidebarNavRow
      mode={mode}
      glyph="magnifying-glass"
      label={uiText("nav.search.open")}
      title={uiText("nav.search.label")}
      onClick={onOpen}
    />
  );
}

/** The list's last row: archive glyph, "Archive", the archived-chat count (none at 0), a chevron. Quiet — muted label, no accent. */
export function ArchiveRow({
  mode,
  active,
  count = 0,
  onOpen
}: {
  mode: ThemeMode;
  active: boolean;
  /** Archived chats of the served workspace. */
  count?: number;
  onOpen: () => void;
}): JSX.Element {
  return (
    <SidebarNavRow
      mode={mode}
      glyph="archive"
      label={uiText("archive.row")}
      active={active}
      quiet
      onClick={onOpen}
      trailing={
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            color: paletteFor(mode).inkMuted,
            flexShrink: 0
          }}
        >
          {count > 0 ? <span style={sizeStyle("sectionLabel")}>{count}</span> : null}
          <span aria-hidden="true" style={{ display: "inline-flex" }}>
            <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
          </span>
        </span>
      }
    />
  );
}
