/**
 * The Canvas card's header (Swift `ChatCanvasChrome.swift`): the inspector's
 * heading language — accent kind tile, file name, kind subtitle — and the
 * borderless toolbar buttons that fill on hover. The pane decides which
 * controls the pinned file shows and what waits in "…"; Expand and Close are always last.
 */

import { useRef, useState, type CSSProperties, type JSX, type ReactNode } from "react";
import type { DriftBadgeView } from "../../domain/design-drift.js";
import { DriftMark } from "./DriftMark.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import type { CanvasFile } from "../../domain/canvas-files.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { IconTile, ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { CanvasMenuButton } from "./CanvasMenuButton.js";
import {
  paletteFor,
  type ThemeMode,
  lineHeights,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { paddingBox } from "../../ui/theme/logical-box.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { INSPECTOR_HEADER } from "../shell/MainShell.js";

/**
 * The inspector header ends `topInset + height` below its card top; the canvas card starts at
 * the same y, so this header puts both dividers on one line.
 */
export const CANVAS_CHROME = {
  headerHeight: INSPECTOR_HEADER.topInset + INSPECTOR_HEADER.height
} as const;

/** The row of the browser pane's header and the Design preview bar: one height, gap and padding. */
export const CHROME_ROW: CSSProperties = {
  height: CANVAS_CHROME.headerHeight,
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  gap: 6,
  ...paddingBox("0", "12px", "10px"),
  boxSizing: "border-box"
};

const ELLIPSIS = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export interface CanvasHeaderProps {
  mode: ThemeMode;
  glyph: string;
  title: string;
  /** The title's tooltip (the full path). */
  titleHint?: string | undefined;
  subtitle: string;
  /** A state of the pinned page worth a pill beside its name (Styles changed), with the action that clears it. */
  badge?: DriftBadgeView | undefined;
  /** The chat's other canvases (several): the title opens a menu to switch between them. */
  switcher?: { files: ReadonlyArray<CanvasFile>; onPick: (path: string) => void } | undefined;
  /** The bar's leading control (Preview / Source). */
  leading?: ReactNode;
  /** The bar's buttons that fit, in the contract's order (the element tool, device, Export). */
  buttons?: ReactNode;
  /** The bar's primary (Open in Design); absent where the page cannot go to Design. */
  primary?: ReactNode;
  /** The "…" menu: everything else the file offers (`canvas-menu-entries.ts`); none: no button. */
  menu: readonly MenuEntry[];
  /** Expand is offered only while a split is possible. */
  expand: { allowed: boolean; expanded: boolean; onToggle?: (() => void) | undefined };
  onClose: () => void;
}

export function CanvasHeader(props: CanvasHeaderProps): JSX.Element {
  const { mode, expand } = props;
  const palette = paletteFor(mode);
  return (
    <header
      style={{
        height: CANVAS_CHROME.headerHeight,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 10,
        ...paddingBox("0", "12px", "10px"),
        boxSizing: "border-box"
      }}
    >
      <IconTile mode={mode} glyph={props.glyph} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <h2
            title={props.titleHint}
            style={{
              margin: 0,
              minWidth: 0,
              ...roleStyle("body", "semibold"),
              color: palette.ink,
              ...ELLIPSIS
            }}
          >
            {props.switcher ? (
              <CanvasSwitcher
                mode={mode}
                title={props.title}
                files={props.switcher.files}
                onPick={props.switcher.onPick}
              />
            ) : (
              props.title
            )}
          </h2>
          {props.badge ? <DriftMark mode={mode} view={props.badge} /> : null}
        </div>
        <span
          style={{
            ...sizeStyle("caption", "medium"),
            lineHeight: lineHeights.badge,
            color: palette.inkMuted,
            ...ELLIPSIS
          }}
        >
          {props.subtitle}
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
        {props.leading}
        {props.buttons}
        {props.primary}
        {props.menu.length > 0 ? (
          <CanvasMenuButton
            mode={mode}
            label={uiText("chat.canvas.more")}
            menuLabel={uiText("chat.canvas.more")}
            glyph="dots-three"
            entries={[...props.menu]}
          />
        ) : null}
        {expand.allowed && expand.onToggle ? (
          <ToolbarButton
            mode={mode}
            {...uiAction("pane.fill", expand.expanded)}
            pressed={expand.expanded}
            onClick={expand.onToggle}
          />
        ) : null}
        <ToolbarButton
          mode={mode}
          label={uiText("chat.canvas.close")}
          glyph="x"
          onClick={props.onClose}
        />
      </div>
    </header>
  );
}

/** Preview | Source for a file that offers its text (Swift `MokunSegmentedControl` in the toolbar). */
export function CanvasSourceToggle(props: {
  mode: ThemeMode;
  source: boolean;
  onChange: (source: boolean) => void;
}): JSX.Element {
  return (
    <span style={{ marginInlineEnd: 6, display: "inline-flex" }}>
      <SegmentedControl
        mode={props.mode}
        label={uiText("chat.canvas.viewMode")}
        value={props.source ? "source" : "preview"}
        onChange={(value) => props.onChange(value === "source")}
        segments={[
          { value: "preview", label: uiText("chat.canvas.preview"), glyph: "eye" },
          { value: "source", label: uiText("chat.canvas.source"), glyph: "code" }
        ]}
      />
    </span>
  );
}

/** The file name as a menu button listing the chat's canvases (Swift `titleRow` menu, help "Switch canvas"). */
function CanvasSwitcher(props: {
  mode: ThemeMode;
  title: string;
  files: ReadonlyArray<CanvasFile>;
  onPick: (path: string) => void;
}): JSX.Element {
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const palette = paletteFor(props.mode);
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        title={uiText("chat.canvas.switchCanvas")}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(event) => {
          if (at) return setAt(null);
          const box = event.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 4 });
        }}
        style={{
          all: "unset",
          cursor: "default",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          maxWidth: "100%",
          color: "inherit"
        }}
      >
        <span style={ELLIPSIS}>{props.title}</span>
        <span style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
        </span>
      </button>
      {at ? (
        <ContextMenu
          mode={props.mode}
          label={uiText("chat.canvas.switchCanvas")}
          x={at.x}
          y={at.y}
          anchorRef={anchorRef}
          initialFocus="first"
          entries={props.files.map((file) => ({
            kind: "item" as const,
            id: file.path,
            label: file.name,
            onSelect: () => {
              setAt(null);
              props.onPick(file.path);
            }
          }))}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  );
}
