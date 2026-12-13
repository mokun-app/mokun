/**
 * Hidden-column access — Swift `ContentView` compact behavior. The leading
 * titlebar button toggles the navigation column (`sidebarMode`) when the
 * window can host it and otherwise offers it as an anchored popover. The
 * trailing inspector toggle hides a visible column or rail, shows it again (the layout then
 * resolves a column, or the 48 pt rail where there is no room) and
 * only without a rail presents the inspector as a popover. A rail slot opens
 * its panel as that popover, anchored left of the rail with the column's own
 * (user-dragged) width and `compactPanelHeight`.
 */

import type { JSX, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  compactPanelHeight,
  type ShellLayout,
  type SidebarMode
} from "../../application/derived/shell-layout.js";
import type { ShellInspectorMode } from "../../application/app-shell-store.js";
import { PopoverPanel } from "../../ui/primitives/Popover.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { radii } from "../../ui/theme/tokens.js";

export type CompactPanel = "left" | "right" | null;

export interface CompactPanelsState {
  open: CompactPanel;
  close: () => void;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  /** The inspector is a rail (no room for the column). */
  railShown: boolean;
  /** The trailing toggle has something to show or hide: the inspector, or the Design tab's page panel. */
  inspectorAvailable: boolean;
  /** What the toggle would hide: the inspector's column or rail, or the shown page panel. */
  inspectorShown: boolean;
  /** The toggle's shortcut drives the Design tab's page panel (there is no inspector, and no titlebar button, there). */
  pagePanel: boolean;
  /** The rail element: clicks on it toggle the popover instead of dismissing it. */
  railRef: RefObject<HTMLDivElement | null>;
  /** Opens the popover under the rail (a rail slot was picked). */
  openRail: () => void;
  /** Brings the inspector on screen: nothing when the column shows, else the rail's popover or the toggle. */
  revealInspector: () => void;
}

/**
 * Toggle rule (Swift `toggleInspectorForCurrentWindow`): a visible column or rail hides; a hidden
 * one is forced "shown" when the layout with "shown" would show it or can fall back to the rail;
 * otherwise the compact popover flips (null).
 */
export function nextInspectorMode(
  layout: Pick<ShellLayout, "showsRightInspector">,
  showsWhenShown: boolean,
  rail: { shown: boolean; possible: boolean } = { shown: false, possible: false }
): ShellInspectorMode | null {
  if (layout.showsRightInspector || rail.shown) return "hidden";
  return showsWhenShown || rail.possible ? "shown" : null;
}

/**
 * Sidebar toggle rule: flip `sidebarMode` auto ↔ hidden while the window can
 * host the column; a column the window (or an open companion) squeezes out
 * is offered as the popover instead of a toggle with no visible effect.
 */
export function nextSidebarMode(
  layout: Pick<ShellLayout, "widthAllowsLeftSidebar" | "showsLeftSidebar">,
  sidebarMode: SidebarMode
): SidebarMode | null {
  if (!layout.widthAllowsLeftSidebar) return null;
  if (sidebarMode === "hidden") return "auto";
  return layout.showsLeftSidebar ? "hidden" : null;
}

export interface CompactInspectorControl {
  /** False disables the toggle (no inspector on this view). Default true. */
  available?: boolean;
  /** The Design tab has no inspector: the toggle shows and hides its page panel instead. */
  page?: { shown: boolean; toggle: () => void } | undefined;
  /** The layout with inspectorMode "shown" shows the column (default: width allows it). */
  showsWhenShown?: boolean;
  /** The layout falls back to the rail when the column does not fit; `shown` = it does now. */
  rail?: { shown: boolean } | undefined;
}

export function useCompactPanels(
  layout: ShellLayout,
  setInspectorMode: (mode: ShellInspectorMode) => void,
  sidebar?: { mode: SidebarMode; setMode: (mode: SidebarMode) => void },
  inspector: CompactInspectorControl = {}
): CompactPanelsState {
  const inspectorAvailable = inspector.available ?? true;
  const page = inspector.page;
  const showsWhenShown = inspector.showsWhenShown ?? layout.widthAllowsInspector;
  const railShown = inspector.rail?.shown === true;
  const railPossible = inspector.rail !== undefined;
  const railRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<CompactPanel>(null);
  // A column that becomes visible retires its popover (never both at once); the rail's popover
  // goes with the rail.
  useEffect(() => {
    if (open === "left" && layout.showsLeftSidebar) setOpen(null);
    if (open === "right" && (layout.showsRightInspector || (railPossible && !railShown)))
      setOpen(null);
  }, [open, layout.showsLeftSidebar, layout.showsRightInspector, railPossible, railShown]);
  const close = useCallback(() => setOpen(null), []);
  const toggleSidebar = useCallback(() => {
    const next = sidebar ? nextSidebarMode(layout, sidebar.mode) : null;
    if (next === null) setOpen((current) => (current === "left" ? null : "left"));
    else sidebar?.setMode(next);
  }, [layout, sidebar]);
  const toggleInspector = useCallback(() => {
    if (!inspectorAvailable) return;
    if (page) {
      page.toggle();
      return;
    }
    const next = nextInspectorMode(layout, showsWhenShown, {
      shown: railShown,
      possible: railPossible
    });
    if (next === null) setOpen((current) => (current === "right" ? null : "right"));
    else setInspectorMode(next);
  }, [inspectorAvailable, page, layout, showsWhenShown, setInspectorMode, railShown, railPossible]);
  const openRail = useCallback(() => setOpen("right"), []);
  const revealInspector = useCallback(() => {
    if (page || layout.showsRightInspector) return;
    if (railShown) setOpen("right");
    else toggleInspector();
  }, [page, layout.showsRightInspector, railShown, toggleInspector]);
  return {
    open,
    close,
    toggleSidebar,
    toggleInspector,
    railShown,
    inspectorAvailable,
    inspectorShown: page ? page.shown : layout.showsRightInspector || railShown,
    pagePanel: page !== undefined,
    railRef,
    openRail,
    revealInspector
  };
}

/** Titlebar button geometry shared with `WindowChrome` (Swift 28×26 at y 8). */
export const CHROME_BUTTON = { width: 28, height: 28, top: 8 } as const;

export interface CompactPanelsProps {
  mode: ThemeMode;
  state: CompactPanelsState;
  /** Left edge of the sidebar toggle (viewport x). */
  sidebarAnchorX: number;
  /** Width of the rail column the popover anchors to. */
  railWidth: number;
  sidebar: ReactNode;
  inspector: ReactNode;
  /** Toggle buttons — clicks on them toggle rather than dismiss-and-reopen. */
  sidebarAnchorRef?: RefObject<HTMLElement | null>;
  /** The columns' own clamped widths (the popover shows the same column). */
  sidebarWidth: number;
  inspectorWidth: number;
}

export function CompactPanels({
  mode,
  state,
  sidebarAnchorX,
  railWidth,
  sidebar,
  inspector,
  sidebarAnchorRef,
  sidebarWidth,
  inspectorWidth
}: CompactPanelsProps): JSX.Element | null {
  if (state.open === null) return null;
  const width = state.open === "left" ? sidebarWidth : inspectorWidth;
  const height = compactPanelHeight(typeof window === "undefined" ? 800 : window.innerHeight);
  const top = CHROME_BUTTON.top + CHROME_BUTTON.height + 11;
  if (state.open === "left") {
    const arrowCenter = CHROME_BUTTON.width / 2;
    const left = Math.max(8, sidebarAnchorX + arrowCenter - width / 2);
    return (
      <PopoverPanel
        mode={mode}
        label={uiText("shell.panels.sidebar")}
        width={width}
        arrowX={sidebarAnchorX + arrowCenter - left}
        onClose={state.close}
        anchorRef={sidebarAnchorRef}
        style={{ top, left, height, padding: 0, overflow: "visible" }}
      >
        <div style={{ height: "100%", borderRadius: radii.bubble, overflow: "hidden" }}>
          {sidebar}
        </div>
      </PopoverPanel>
    );
  }
  return (
    <PopoverPanel
      mode={mode}
      label={uiText("shell.panels.inspector")}
      width={width}
      onClose={state.close}
      anchorRef={state.railRef}
      style={{ top: top - 6, right: railWidth + 4, height, padding: 0, overflow: "visible" }}
    >
      <div style={{ height: "100%", borderRadius: radii.bubble, overflow: "hidden" }}>
        {inspector}
      </div>
    </PopoverPanel>
  );
}
