/**
 * Application shell: three measured regions from the pure layout policy
 * (`resolveShellLayout`, contract `contracts/shell-layout.json`).
 * Reference: `MainShellLayout.swift` / `ContentView.swift` → `MainShell.tsx`.
 * Hidden columns unmount (no state contract requires them mounted yet); the
 * window-level `chrome` overlay (window controls, app menu, column toggles,
 * compact popovers) spans all three columns above the titlebar row. Visible
 * columns carry a `ResizeHandle` on their inner edge.
 *
 * The window is the plain ground tone (`sidebarBackground`), translucent over
 * the window's backdrop where the shell has one (`translucentGround`). The sidebar and
 * the inspector sit flat on it; the middle column is one `sheet` card
 * (`windowBackground`, `float` shadow) inset from the window edges and the
 * side panels. The companion surfaces beside the chat
 * (editor, canvas, browser, previews, terminal) are `paper` cards inside it
 * (`shellCardStyle(mode, "paper")`). The compact popover stays as is.
 *
 * Where the inspector column has no room, a 48 pt rail takes its column instead (`rail`).
 *
 * Column widths reach the DOM as two variables on the root (`--cx-sidebar-w`,
 * `--cx-inspector-w`); the grid, the handle placement and the window-axis
 * offset all derive from them, so a drag moves the columns without a React
 * render.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { SHELL_METRICS, type ShellLayout } from "../../application/derived/shell-layout.js";
import { DRAG_REGION_ATTRIBUTE } from "../../infrastructure/tauri/window-chrome.js";
import { useDocumentTheme } from "../../ui/theme/document-theme.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  elevation,
  groundBackdrop,
  layers
} from "../../ui/theme/tokens.js";
import { ResizeHandle, type ResizeHandleProps } from "./ResizeHandle.js";
import { useWindowGround } from "./window-ground.js";
import {
  INSPECTOR_WIDTH_VAR,
  RESIZE_SCOPE_ATTRIBUTE,
  SIDEBAR_WIDTH_VAR,
  pxValue
} from "./column-vars.js";
import { WINDOW_AXIS_OFFSET_VAR } from "../../ui/primitives/window-axis.js";
import { uiText } from "../../i18n/ui-text.js";

/**
 * Shell card metrics (Swift `ShellCardMetrics` / `ShellFloatingCard`).
 */
export const SHELL_CARD = { inset: 8, radius: radii.card } as const;

/** Inspector card geometry (column insets; the column's top edge is the titlebar band's bottom). */
export const INSPECTOR_CARD = {
  right: SHELL_CARD.inset,
  bottom: SHELL_CARD.inset,
  left: 0
} as const;

/**
 * The inspector header row sits `topInset` below its card's top edge; the canvas, browser and
 * editor headers add up to the same line (`CANVAS_CHROME`).
 * @provenance design
 */
export const INSPECTOR_HEADER = { topInset: 6, height: 44 } as const;

export type ShellCardDepth = "sheet" | "paper";

/** Sheet: the window fill the conversation is read on, `float` shadow. Paper: panel fill, hairline, `float` shadow. */
export function shellCardStyle(mode: ThemeMode, depth: ShellCardDepth): CSSProperties {
  const palette = paletteFor(mode);
  const paper = depth === "paper";
  return {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    boxSizing: "border-box",
    borderRadius: SHELL_CARD.radius,
    background: paper ? palette.panelBackground : palette.windowBackground,
    ...(paper ? { border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}` } : {}),
    boxShadow: elevation("float"),
    overflow: "hidden"
  };
}

/** Padding that places a paper in the companion column: inset from the sheet's top, side and bottom edges. */
export const BACK_CARD_PADDING = `${SHELL_CARD.inset}px ${SHELL_CARD.inset}px ${SHELL_CARD.inset}px`;

/** Drag range + callbacks for one column edge; placement is MainShell's. */
export type ColumnResize = Omit<ResizeHandleProps, "label" | "grow" | "style" | "previewVar">;

export interface MainShellProps {
  mode: ThemeMode;
  layout: ShellLayout;
  sidebar: ReactNode;
  titleBar: ReactNode;
  main: ReactNode;
  inspector: ReactNode;
  /** The inspector rail and its column width; shown while the column itself is not. */
  rail?: ReactNode;
  railWidth?: number;
  /** Window-level titlebar overlay (`WindowChrome`). */
  chrome?: ReactNode;
  /** Sidebar trailing-edge drag (omitted → not resizable). */
  sidebarResize?: ColumnResize | undefined;
  /** Inspector leading-edge drag (omitted → not resizable). */
  inspectorResize?: ColumnResize | undefined;
  /** The window shows a native backdrop (`capabilities.translucentGround`): the ground lets it through. */
  translucentGround?: boolean;
}

/** The inspector column, flat on the ground (the rail is the same column at 48 pt), in grid column 3. */
function InspectorCard({
  marker,
  centered = false,
  children
}: {
  marker: string;
  centered?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <aside
      aria-label={uiText("shell.panels.inspector")}
      style={{
        gridRow: "1 / 3",
        gridColumn: 3,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        boxSizing: "border-box",
        padding: `${SHELL_METRICS.titlebarHeight}px ${INSPECTOR_CARD.right}px ${INSPECTOR_CARD.bottom}px ${INSPECTOR_CARD.left}px`
      }}
    >
      {/* Same top edge as the sheet, below the shared titlebar band. */}
      <div
        {...{ [marker]: "" }}
        className="cx-fade-in"
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: centered ? "center" : undefined
        }}
      >
        {children}
      </div>
    </aside>
  );
}

/**
 * `ShellLayout.windowAxisOffset` from the live column variables, so centered content
 * stays on the mode switch's axis during a drag; a companion splits the sheet, and the
 * chat then centers in its own column.
 */
function windowAxisOffset(layout: ShellLayout): string {
  return layout.companion.presentation === "none"
    ? `calc((var(${INSPECTOR_WIDTH_VAR}) - var(${SIDEBAR_WIDTH_VAR})) / 2)`
    : "0px";
}

export function MainShell({
  mode,
  layout,
  sidebar,
  titleBar,
  main,
  inspector,
  rail,
  railWidth = 0,
  chrome,
  sidebarResize,
  inspectorResize,
  translucentGround = false
}: MainShellProps): JSX.Element {
  const half = SHELL_METRICS.resizeHandleHitWidth / 2;
  const palette = paletteFor(mode);
  useDocumentTheme(mode);
  useWindowGround(translucentGround, mode);
  return (
    <div
      data-theme={mode}
      {...{ [RESIZE_SCOPE_ATTRIBUTE]: "" }}
      style={{
        [SIDEBAR_WIDTH_VAR as string]: pxValue(layout.leftWidth),
        [INSPECTOR_WIDTH_VAR as string]: pxValue(layout.inspectorWidth || railWidth),
        display: "grid",
        gridTemplateColumns: `var(${SIDEBAR_WIDTH_VAR}) minmax(0, 1fr) var(${INSPECTOR_WIDTH_VAR})`,
        gridTemplateRows: `${SHELL_METRICS.titlebarHeight}px minmax(0, 1fr)`,
        position: "relative",
        height: "100vh",
        overflow: "hidden",
        ...groundBackdrop(mode, translucentGround),
        color: palette.ink
      }}
    >
      {layout.showsLeftSidebar ? (
        // Same shared fade as the inspector card: both columns move alike.
        <div
          className="cx-fade-in"
          style={{
            gridRow: "1 / 3",
            gridColumn: 1,
            minHeight: 0,
            display: "flex",
            boxSizing: "border-box",
            padding: `${SHELL_METRICS.titlebarHeight}px 0 ${SHELL_CARD.inset}px ${SHELL_CARD.inset}px`
          }}
        >
          <div data-sidebar-card="" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {sidebar}
          </div>
        </div>
      ) : null}
      {layout.showsLeftSidebar ? (
        <div
          aria-hidden="true"
          {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
          style={{ gridRow: 1, gridColumn: 1, zIndex: layers.sticky, pointerEvents: "auto" }}
        />
      ) : null}
      <div style={{ gridRow: 1, gridColumn: 2, minWidth: 0 }}>{titleBar}</div>
      <div
        style={{
          gridRow: "1 / 3",
          gridColumn: 2,
          minWidth: 0,
          minHeight: 0,
          display: "flex",
          boxSizing: "border-box",
          padding: `${SHELL_METRICS.titlebarHeight}px ${SHELL_CARD.inset}px ${SHELL_CARD.inset}px`,
          pointerEvents: "none",
          [WINDOW_AXIS_OFFSET_VAR as string]: windowAxisOffset(layout)
        }}
      >
        <main
          aria-label={uiText("shell.panels.main")}
          data-sheet-card=""
          style={{
            ...shellCardStyle(mode, "sheet"),
            overflowX: "hidden",
            overflowY: "auto",
            pointerEvents: "auto"
          }}
        >
          {main}
        </main>
      </div>
      {layout.showsRightInspector ? (
        <InspectorCard marker="data-inspector-card">{inspector}</InspectorCard>
      ) : railWidth > 0 ? (
        <InspectorCard marker="data-inspector-rail-card" centered>
          {rail}
        </InspectorCard>
      ) : null}
      {layout.showsRightInspector || railWidth > 0 ? (
        <div
          aria-hidden="true"
          {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
          style={{ gridRow: 1, gridColumn: 3, zIndex: layers.sticky, pointerEvents: "auto" }}
        />
      ) : null}
      {layout.showsLeftSidebar && sidebarResize ? (
        <ResizeHandle
          label={uiText("shell.panels.resizeSidebar")}
          grow={1}
          previewVar={SIDEBAR_WIDTH_VAR}
          {...sidebarResize}
          style={{
            left: `calc(var(${SIDEBAR_WIDTH_VAR}) - ${half}px)`,
            top: SHELL_METRICS.titlebarHeight
          }}
        />
      ) : null}
      {layout.showsRightInspector && inspectorResize ? (
        <ResizeHandle
          label={uiText("shell.panels.resizeInspector")}
          grow={-1}
          previewVar={INSPECTOR_WIDTH_VAR}
          {...inspectorResize}
          style={{
            right: `calc(var(${INSPECTOR_WIDTH_VAR}) - ${half}px)`,
            top: SHELL_METRICS.titlebarHeight
          }}
        />
      ) : null}
      {chrome}
    </div>
  );
}
