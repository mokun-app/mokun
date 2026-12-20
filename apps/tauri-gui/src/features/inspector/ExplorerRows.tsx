/**
 * Explorer rows — Swift `ExplorerTreeRowView` / `ExplorerNodeLabel`: 32 px rows
 * (`controlSizes.treeRow`), a 20 px disclosure column, 20 px icon slot,
 * 14 px name (semibold folders, medium files), 16 px indent per level,
 * git badge capsule on the trailing edge.
 * VS Code additions: names tinted by git status, a dot on folders with
 * changed descendants, drop-target / just-changed fills, the selected or
 * active-editor row as the sidebar's raised card (`selectedRowCardStyle`), and
 * fuzzy-match highlighting for filter results. Behavior (keyboard, drag,
 * menus) is attached by the tree view through `rowProps`.
 */

import type { HTMLAttributes, JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { HighlightRun } from "../../domain/fuzzy-highlight.js";
import {
  fontStacks,
  paletteFor,
  motion,
  radii,
  selectedRowCardStyle,
  sidebarDerivedColors,
  tintColor,
  withAlpha,
  type ThemeMode,
  controlSizes,
  weights,
  lineHeights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { LiveRowMark } from "../../domain/working-folder-activity.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { explorerFileGlyph, type BadgeTone, type RowBadge } from "./explorer-model.js";

export interface ExplorerEntry {
  path: string;
  name: string;
  isDirectory: boolean;
}

/** `GitPathStatus.color` as an opaque hex (fill/tint derive from it). */
export function badgeHex(tone: BadgeTone, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  switch (tone) {
    case "accent":
      return palette.accent;
    case "success":
      return palette.success;
    case "warning":
      return palette.warning;
    case "danger":
      return palette.danger;
    case "rename":
      return tintColor(mode, "purple");
    default:
      return palette.inkMuted;
  }
}

function Highlighted({ runs, accent }: { runs: HighlightRun[]; accent: string }): JSX.Element {
  return (
    <>
      {runs.map((run, index) =>
        run.match ? (
          <mark
            key={index}
            style={{
              background: "transparent",
              color: accent,
              fontWeight: weights.bold,
              padding: 0
            }}
          >
            {run.text}
          </mark>
        ) : (
          <span key={index}>{run.text}</span>
        )
      )}
    </>
  );
}

/** The trailing capsule: a git letter or a working-folder mark in its tone. */
export function RowBadgeCapsule({
  mode,
  badge
}: {
  mode: ThemeMode;
  badge: RowBadge;
}): JSX.Element {
  return (
    <span
      title={badge.title}
      style={{
        fontFamily: fontStacks.mono,
        ...sizeStyle("badge", "bold"),
        lineHeight: lineHeights.micro,
        color: withAlpha(badgeHex(badge.tone, mode), badge.tone === "rename" ? 0.85 : 1),
        padding: "2px 6px",
        borderRadius: radii.badge,
        background: withAlpha(badgeHex(badge.tone, mode), 0.12),
        flexShrink: 0
      }}
    >
      {badge.badge}
    </span>
  );
}

function liveTitle(live: LiveRowMark): string {
  switch (live) {
    case "read":
      return uiText("inspector.folder.readingNow");
    case "write":
      return uiText("inspector.folder.writingNow");
    default:
      return uiText("inspector.folder.workingBelow");
  }
}

/**
 * Mokun touches this file right now (pulsing; reduced motion stills
 * it through `.cx-pulse`), or a file below this folder (quieter, static).
 */
function LiveDot({ mode, live }: { mode: ThemeMode; live: LiveRowMark }): JSX.Element {
  const palette = paletteFor(mode);
  const label = liveTitle(live);
  const here = live !== "below";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-live={live}
      className={here ? "cx-pulse" : undefined}
      style={{
        width: here ? 7 : 6,
        height: here ? 7 : 6,
        borderRadius: radii.badge,
        flexShrink: 0,
        background: here ? palette.accent : withAlpha(palette.accent, 0.4)
      }}
    />
  );
}

export interface ExplorerRowProps {
  mode: ThemeMode;
  entry: ExplorerEntry;
  depth: number;
  expanded: boolean;
  /** Git letter or working-folder mark (trailing capsule, name tint). */
  badge?: RowBadge | null | undefined;
  /** Filter results: no disclosure, dim folder after the name. */
  showPath?: boolean;
  selected?: boolean;
  /** The file shown in the editor. */
  active?: boolean;
  dropTarget?: boolean;
  /** Folder with changed descendants (VS Code dot). */
  changedBelow?: boolean;
  /** A change this chat just made: a brief accent fill that fades. */
  highlighted?: boolean;
  /** Mokun reads / writes this file now, or a file below this folder. */
  live?: LiveRowMark | null | undefined;
  nameRuns?: HighlightRun[] | undefined;
  dirRuns?: HighlightRun[] | undefined;
  rowProps?: HTMLAttributes<HTMLDivElement> & {
    [attribute: `data-${string}`]: string | number | undefined;
  };
}

export function ExplorerRow({
  mode,
  entry,
  depth,
  expanded,
  badge = null,
  showPath = false,
  selected = false,
  active = false,
  dropTarget = false,
  changedBelow = false,
  highlighted = false,
  live = null,
  nameRuns,
  dirRuns,
  rowProps
}: ExplorerRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const ignored = badge?.tone === "muted" && badge.badge === "!";
  const tint = badge && !ignored ? badgeHex(badge.tone, mode) : null;
  const labelColor = ignored
    ? withAlpha(palette.inkMuted, 0.55)
    : tint
      ? tint
      : entry.isDirectory
        ? palette.ink
        : active
          ? palette.ink
          : palette.inkSecondary;
  const card = (selected || active) && !dropTarget && !highlighted;
  const surface = dropTarget
    ? {
        background: withAlpha(palette.accent, 0.22),
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.accentFill, 0.6)}`
      }
    : highlighted
      ? { background: withAlpha(palette.accent, 0.3), boxShadow: "none" }
      : selectedRowCardStyle(sidebarDerivedColors(palette), card);
  const dir =
    showPath && entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
  return (
    <div
      className={card ? undefined : "cx-hover-row"}
      {...rowProps}
      style={{
        display: "flex",
        alignItems: "center",
        height: controlSizes.treeRow,
        borderRadius: radii.segment,
        cursor: "default",
        outlineOffset: -2,
        ...surface,
        transition: `background ${motion.standard}, box-shadow ${motion.quick}`,
        ...rowProps?.style
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 20,
          height: controlSizes.treeRow,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: palette.inkMuted,
          visibility: entry.isDirectory && !showPath ? "visible" : "hidden"
        }}
      >
        <PhosphorGlyph id={expanded ? "caret-down" : "caret-right"} size={iconSizes.chevron} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: `0 8px 0 ${8 + depth * 16}px`
        }}
      >
        <span
          aria-hidden="true"
          style={{ width: 20, flexShrink: 0, display: "inline-flex", color: labelColor }}
        >
          <PhosphorGlyph
            id={entry.isDirectory ? "folder" : explorerFileGlyph(entry.name)}
            size={iconSizes.control}
          />
        </span>
        <span
          style={{
            minWidth: 0,
            flexShrink: 1,
            ...sizeStyle("body"),
            lineHeight: lineHeights.badge,
            fontWeight: entry.isDirectory ? weights.semibold : weights.medium,
            color: labelColor,
            textDecoration: badge?.badge === "D" ? "line-through" : undefined,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {nameRuns ? <Highlighted runs={nameRuns} accent={palette.accent} /> : entry.name}
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            ...sizeStyle("badge"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {dir ? dirRuns ? <Highlighted runs={dirRuns} accent={palette.accent} /> : dir : null}
        </span>
        {live ? <LiveDot mode={mode} live={live} /> : null}
        {changedBelow && !badge ? (
          <span
            aria-label={uiText("inspector.explorer.containsChanges")}
            style={{
              width: 6,
              height: 6,
              borderRadius: radii.pill,
              flexShrink: 0,
              background: withAlpha(palette.accent, 0.85)
            }}
          />
        ) : null}
        {badge && (!entry.isDirectory || !ignored) ? (
          <RowBadgeCapsule mode={mode} badge={badge} />
        ) : null}
      </span>
    </div>
  );
}
