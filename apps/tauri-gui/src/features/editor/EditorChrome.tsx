/**
 * Editor chrome around the engine (Swift `EditorChromeViews.swift`): path
 * breadcrumb (folder segments reveal in the explorer), the Markdown / SVG
 * Code · Split · Preview switch for the header, disk/save banners as inset
 * cards, and the soft status bar.
 */

import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  weights,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { NoticeCard, type NoticeTone } from "../interactions/NoticeCard.js";
import { explorerFileGlyph } from "../inspector/explorer-model.js";
import type { EditorCursorInfo } from "./editor-adapter.js";
import {
  cursorLabel,
  eolLabel,
  indentLabel,
  saveIndicatorLabel,
  type EndOfLine,
  type IndentStyle,
  type SaveIndicator
} from "./editor-status.js";
import type { EditorViewMode } from "./editor-tabs.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

/** The editor reads and writes UTF-8 only — an encoding name, not UI copy. */
const TEXT_ENCODING = "UTF-8";

export function EditorBreadcrumb({
  mode,
  path,
  dirty = false,
  onRevealFolder
}: {
  mode: ThemeMode;
  path: string;
  /** The file has unsaved edits: an "Unsaved" capsule closes the row. */
  dirty?: boolean;
  onRevealFolder?: ((folder: string) => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const segments = path.split("/");
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: 32,
        padding: "0 12px",
        flexShrink: 0
      }}
    >
      <nav
        aria-label={uiText("editor.breadcrumb.label")}
        style={{ display: "flex", alignItems: "center", gap: 2, flex: 1, minWidth: 0 }}
      >
        {segments.map((segment, index) => {
          const last = index === segments.length - 1;
          const folder = segments.slice(0, index + 1).join("/");
          return (
            <span
              key={folder}
              style={{ display: "inline-flex", alignItems: "center", gap: 2, minWidth: 0 }}
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  style={{ color: palette.inkMuted, display: "inline-flex" }}
                >
                  <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
                </span>
              ) : null}
              {last ? (
                <span
                  aria-current="page"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    ...sizeStyle("caption", "semibold"),
                    color: palette.ink,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis"
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{ color: palette.inkMuted, display: "inline-flex" }}
                  >
                    <PhosphorGlyph id={explorerFileGlyph(segment)} size={iconSizes.caption} />
                  </span>
                  {segment}
                </span>
              ) : (
                <button
                  type="button"
                  title={onRevealFolder ? uiText("editor.breadcrumb.reveal", { folder }) : folder}
                  disabled={!onRevealFolder}
                  onClick={() => onRevealFolder?.(folder)}
                  className="cx-chrome-btn"
                  style={{
                    ...sizeStyle("caption", "medium"),
                    color: palette.inkSecondary,
                    padding: "1px 4px",
                    borderRadius: radii.segment,
                    whiteSpace: "nowrap"
                  }}
                >
                  {segment}
                </button>
              )}
            </span>
          );
        })}
      </nav>
      {dirty ? (
        <Chip mode={mode} size="compact" tone="accent">
          {uiText("editor.status.unsavedBadge")}
        </Chip>
      ) : null}
    </div>
  );
}

const VIEW_SEGMENTS = [
  { value: "code", label: uiText("editor.view.code"), glyph: "code" },
  { value: "split", label: uiText("editor.view.split"), glyph: "sidebar-simple" },
  { value: "preview", label: uiText("editor.view.preview"), glyph: "article" }
] as const;

/** Markdown / SVG Code · Split · Preview — Swift header `MokunSegmentedControl`, symbols only. */
export function EditorViewSwitch({
  mode,
  view,
  onSelectView
}: {
  mode: ThemeMode;
  view: EditorViewMode;
  onSelectView: (view: EditorViewMode) => void;
}): JSX.Element {
  return (
    <SegmentedControl
      mode={mode}
      label={uiText("editor.view.label")}
      segments={VIEW_SEGMENTS}
      value={view}
      onChange={onSelectView}
    />
  );
}

export interface BannerAction {
  label: string;
  onSelect: () => void;
  tone?: "danger" | "default";
}

/** Disk / save notice — the shared inset `NoticeCard` with compact actions. */
export function EditorBanner({
  mode,
  tone,
  children,
  actions = []
}: {
  mode: ThemeMode;
  tone: NoticeTone;
  children: ReactNode;
  actions?: BannerAction[];
}): JSX.Element {
  return (
    <NoticeCard
      mode={mode}
      tone={tone}
      role="alert"
      margin="0 10px 8px"
      actions={actions.map((action) => (
        <Button
          key={action.label}
          mode={mode}
          variant={action.tone === "danger" ? "danger" : "secondary"}
          onClick={action.onSelect}
          size="compact"
          style={{ flexShrink: 0 }}
        >
          {action.label}
        </Button>
      ))}
    >
      {children}
    </NoticeCard>
  );
}

export interface StatusBarInfo {
  cursor: EditorCursorInfo | null;
  language: string;
  indent: IndentStyle | null;
  eol: EndOfLine | null;
  save: SaveIndicator;
  wordWrap: boolean;
}

export function EditorStatusBar({
  mode,
  info,
  onToggleWordWrap,
  onGoToLine,
  goToLineShortcut,
  onSave
}: {
  mode: ThemeMode;
  info: StatusBarInfo;
  /** The platform's spelling of the chord (Ctrl+G). */
  goToLineShortcut: string;
  onToggleWordWrap: () => void;
  onGoToLine: () => void;
  /** Present while the file has unsaved changes. */
  onSave?: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const item = {
    ...sizeStyle("badge", "medium"),
    color: palette.inkMuted,
    whiteSpace: "nowrap"
  } as const;
  const hoverItem = { ...item, padding: "1px 6px", borderRadius: radii.segment } as const;
  const save = saveIndicatorLabel(info.save);
  return (
    <div
      role="status"
      aria-label={uiText("editor.status.label")}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        height: 28,
        ...paddingBox("0", "12px", "8px"),
        flexShrink: 0,
        borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`,
        background: withAlpha(palette.panelMuted, 0.35),
        fontFamily: fontStacks.chrome
      }}
    >
      <span
        style={{
          ...item,
          flex: 1,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          color: info.save === "dirty" ? palette.accent : item.color
        }}
      >
        {save ?? ""}
        {onSave ? (
          <button
            type="button"
            onClick={onSave}
            className="cx-chrome-btn"
            style={{ ...hoverItem, fontWeight: weights.semibold, color: palette.accent }}
          >
            {uiText("editor.status.save")}
          </button>
        ) : null}
      </span>
      {info.cursor ? (
        <button
          type="button"
          title={uiText("editor.status.goToLine", { shortcut: goToLineShortcut })}
          onClick={onGoToLine}
          className="cx-chrome-btn"
          style={hoverItem}
        >
          {cursorLabel(info.cursor)}
        </button>
      ) : null}
      {info.indent ? <span style={item}>{indentLabel(info.indent)}</span> : null}
      {info.eol ? (
        <>
          <span style={item}>{TEXT_ENCODING}</span>
          <span style={item}>{eolLabel(info.eol)}</span>
        </>
      ) : null}
      <span style={item}>{info.language}</span>
      <ToolbarButton
        mode={mode}
        label={uiText("editor.status.wordWrap")}
        glyph="arrow-elbow-down-left"
        pressed={info.wordWrap}
        size={tileSizes.xs}
        onClick={onToggleWordWrap}
        style={{ borderRadius: radii.segment }}
      />
    </div>
  );
}
