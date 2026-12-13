/**
 * The Design preview's one docked panel (Swift `DesignPagePanel.swift`): three fixed tabs over the
 * content of the current one — the tools are the preview bar's. Docked it sits beside the page in
 * the inspector's chrome; on a window too narrow for both it lies over the page's right edge
 * (`application/design-page-panel.ts`). Opening and closing is the bar's panel toggle. What it
 * shows is the owner's (`DesignPageContent`, `app/design-page-panel-node.tsx`).
 */

import type { JSX, ReactNode } from "react";
import {
  DESIGN_PAGE_PANEL_WIDTH,
  DESIGN_PAGE_TABS,
  type DesignPageTab,
  pagePanelDragMaximum,
  pagePanelPresentation,
  pagePanelWidth
} from "../../application/design-page-panel.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { elevation, layers, paletteFor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { PAGE_PANEL_WIDTH_VAR, RESIZE_SCOPE_ATTRIBUTE, pxValue } from "../shell/column-vars.js";
import { ResizeHandle } from "../shell/ResizeHandle.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";

/** The tabs' state: the one shown, how many comments are open, and the way to another. */
export interface DesignPanelTabs {
  value: DesignPageTab;
  /** Open comments; shown after the Comments label while there are any. */
  openComments: number;
  onChange: (tab: DesignPageTab) => void;
}

/** What the preview pane needs to dock the panel: its state, its content, what waits on the user. */
export interface DesignPanelDock {
  /** The panel is on screen: open, and the preview does not fill the window. */
  shown: boolean;
  tabs: DesignPanelTabs;
  /** The dragged width; null: the standard one. */
  storedWidth: number | null;
  onWidth: (width: number | null) => void;
  /** The preview row's width, so the panel can open by itself when the page keeps its width. */
  onRowWidth: (width: number | null) => void;
  /** The shown content. */
  content: ReactNode;
}

export interface DesignPagePanelProps {
  mode: ThemeMode;
  tabs: DesignPanelTabs;
  /** The width the layout resolved (`pagePanelWidth`). */
  width: number;
  /** Over the page's edge, not docked beside it. */
  overlay: boolean;
  /** The edge drag: the widest it may go, and the settled width (null: back to the standard). */
  dragMaximum: number;
  onWidth: (width: number | null) => void;
  /** The shown content. */
  children: ReactNode;
}

function PanelTabs(props: { mode: ThemeMode; tabs: DesignPanelTabs }): JSX.Element {
  const { tabs } = props;
  const comments = uiAction("design.comment").label;
  const labels: Record<DesignPageTab, string> = {
    change: uiText("design.pagePanel.tabChange"),
    comments: tabs.openComments > 0 ? `${comments} · ${tabs.openComments}` : comments,
    history: uiText("design.pagePanel.history")
  };
  return (
    <div style={{ padding: 8 }}>
      <SegmentedControl
        mode={props.mode}
        label={uiText("design.pagePanel.tabs")}
        fill
        segments={DESIGN_PAGE_TABS.map((value) => ({
          value,
          label: labels[value],
          title: labels[value]
        }))}
        value={tabs.value}
        onChange={tabs.onChange}
      />
    </div>
  );
}

export function DesignPagePanel(props: DesignPagePanelProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  return (
    <aside
      aria-label={uiText("design.pagePanel.label")}
      {...{ [RESIZE_SCOPE_ATTRIBUTE]: "" }}
      style={{
        [PAGE_PANEL_WIDTH_VAR as string]: pxValue(props.width),
        width: `var(${PAGE_PANEL_WIDTH_VAR})`,
        position: props.overlay ? "absolute" : "relative",
        ...(props.overlay ? { top: 0, bottom: 0, insetInlineEnd: 0 } : {}),
        flexShrink: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        borderInlineStart: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        background: palette.panelBackground,
        boxShadow: props.overlay ? elevation("overlay") : undefined,
        zIndex: props.overlay ? layers.raised : undefined
      }}
    >
      <ResizeHandle
        label={uiText("design.pagePanel.resize")}
        grow={-1}
        previewVar={PAGE_PANEL_WIDTH_VAR}
        value={props.width}
        min={DESIGN_PAGE_PANEL_WIDTH.minimum}
        max={props.dragMaximum}
        onCommit={props.onWidth}
        style={{ left: -SHELL_METRICS.resizeHandleHitWidth / 2 }}
      />
      <PanelTabs mode={mode} tabs={props.tabs} />
      <Divider mode={mode} strength="section" />
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {props.children}
      </div>
    </aside>
  );
}

/** The panel as the preview row lays it out: docked at its stored width, over the page's edge when the row is narrow. */
export function DesignPagePanelDock(props: {
  mode: ThemeMode;
  dock: DesignPanelDock;
  /** The preview row's width; null until measured. */
  rowWidth: number | null;
}): JSX.Element {
  const { dock, rowWidth } = props;
  const width = pagePanelWidth(dock.storedWidth, rowWidth);
  return (
    <DesignPagePanel
      mode={props.mode}
      tabs={dock.tabs}
      width={width}
      overlay={pagePanelPresentation(rowWidth, width) === "overlay"}
      dragMaximum={pagePanelDragMaximum(rowWidth)}
      onWidth={dock.onWidth}
    >
      {dock.content}
    </DesignPagePanel>
  );
}
