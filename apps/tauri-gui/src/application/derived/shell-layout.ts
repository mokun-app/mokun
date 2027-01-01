/**
 * Pure port of Swift `MainShellLayout.resolve`
 * (`packages/swift-gui/Mokun/Views/MainShellLayout.swift`).
 *
 * One resolver owns every column of the shell: navigation sidebar, inspector,
 * and the chat ↔ companion (Canvas / code editor / browser) split inside the
 * detail area. Both clients assert the metrics and the width → layout table
 * in `contracts/shell-layout.json`, so a change here must land in Swift too.
 *
 * Priority when space runs out: chat > companion > navigation > inspector.
 * An open companion first collapses the inspector, then the sidebar; only a
 * window too narrow for chat + companion side by side falls back to an
 * exclusive pane with a visible Chat / Canvas switch — the chat is never
 * silently hidden. The Canvas and browser also retire an auto-shown
 * inspector outright: the inspector would only repeat what they show. In the
 * chat surface they retire even a forced one — the chat overview is not worth
 * squeezing the page for, and closing the companion brings it back. The user
 * has the last word: an inspector reopened beside the open companion stays
 * (`inspectorBesideCompanion`) until that companion closes. The code editor
 * keeps it, because there the inspector is the file explorer.
 */

export type InspectorMode = "shown" | "hidden" | "auto";
export type ShellSurface = "chat" | "code";
export type SidebarMode = "auto" | "hidden";
export type ShellCompanion = "none" | "canvas" | "editor" | "browser" | "changes";
export type ShellCompanionFocus = "companion" | "chat";
export type ShellCompanionPresentation = "none" | "split" | "exclusive";

export interface ShellLayoutInput {
  windowWidth: number;
  inspectorMode: InspectorMode;
  /** Chat retires even a forced inspector for Canvas / browser. Defaults to code. */
  surface?: ShellSurface;
  supportsInspector: boolean;
  /**
   * The inspector has something to show (chat: plan, files, sources or a run
   * log; code: always — the explorer). Auto mode keeps an empty inspector
   * closed; a forced ("shown") inspector ignores this.
   */
  inspectorHasContent?: boolean;
  sidebarMode?: SidebarMode;
  detailMinimumWidth?: number;
  /** User-preferred column widths; clamped to the metric ranges. */
  sidebarWidth?: number;
  inspectorWidth?: number;
  /** Side surface inside the chat detail. Pass "none" outside the chat view. */
  companion?: ShellCompanion;
  companionWidth?: number;
  /** The room chat and companion shared when that width was chosen. */
  companionRoom?: number;
  /** User asked for the companion to fill the detail (full screen). */
  companionExpanded?: boolean;
  /** Which pane the exclusive (too narrow to split) presentation shows. */
  companionFocus?: ShellCompanionFocus;
  /**
   * The user reopened the inspector beside the open companion: it is not
   * closed, it only yields when the split cannot fit. Cleared when it closes.
   */
  inspectorBesideCompanion?: boolean;
  /**
   * The navigation column keeps its place when the split cannot fit: the
   * companion goes exclusive instead (the Design tab's tree is its only way
   * between designs).
   */
  sidebarOutranksCompanion?: boolean;
}

export interface ShellCompanionLayout {
  presentation: ShellCompanionPresentation;
  showsChat: boolean;
  showsCompanion: boolean;
  chatWidth: number;
  companionWidth: number;
  /** Chat and companion fit side by side once the columns yield. */
  allowsSplit: boolean;
}

export interface ShellLayout {
  showsLeftSidebar: boolean;
  showsRightInspector: boolean;
  widthAllowsLeftSidebar: boolean;
  widthAllowsInspector: boolean;
  leftWidth: number;
  inspectorWidth: number;
  middleWidth: number;
  /**
   * How far the window center lies right of the middle column's center.
   * Centered content follows the window axis like the mode switch, so a
   * sidebar or inspector toggle leaves it in place; a companion splits the
   * content, and the chat then centers in its own column.
   */
  windowAxisOffset: number;
  companion: ShellCompanionLayout;
}

export const SHELL_METRICS = {
  minimumWindowWidth: 640,
  minimumWindowHeight: 600,
  minimumDetailWidth: 420,
  /** Auto mode opens the inspector only while the detail keeps this width. */
  comfortableDetailWidth: 720,
  minimumInspectorWindowWidth: 760,
  hideLeftBelowWidth: 780,
  sidebarMinWidth: 220,
  sidebarDefaultWidth: 272,
  sidebarMaxWidth: 380,
  inspectorMinWidth: 280,
  inspectorDefaultWidth: 320,
  inspectorMaxWidth: 480,
  companionChatMinWidth: 380,
  canvasMinWidth: 420,
  canvasDefaultWidth: 560,
  editorMinWidth: 380,
  editorDefaultWidth: 520,
  browserMinWidth: 420,
  browserDefaultWidth: 560,
  changesMinWidth: 420,
  changesDefaultWidth: 560,
  resizeHandleHitWidth: 8,
  titlebarHeight: 56,
  terminalMaxHeightRatio: 0.3,
  terminalMaxHeightCap: 600,
  compactPanelMaxHeight: 720
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function clampSidebarWidth(width: number | undefined): number {
  const m = SHELL_METRICS;
  return clamp(width ?? m.sidebarDefaultWidth, m.sidebarMinWidth, m.sidebarMaxWidth);
}

export function clampInspectorWidth(width: number | undefined): number {
  const m = SHELL_METRICS;
  return clamp(width ?? m.inspectorDefaultWidth, m.inspectorMinWidth, m.inspectorMaxWidth);
}

export function companionMinWidth(companion: ShellCompanion): number {
  if (companion === "editor") return SHELL_METRICS.editorMinWidth;
  if (companion === "browser") return SHELL_METRICS.browserMinWidth;
  if (companion === "changes") return SHELL_METRICS.changesMinWidth;
  return SHELL_METRICS.canvasMinWidth;
}

/**
 * Canvas, browser and changes replace an auto inspector (it would only repeat
 * what they show) and, in the chat surface, a forced one too; the editor and the
 * changes of a code project keep it as their file list.
 */
export function companionRetiresInspector(
  companion: ShellCompanion,
  inspectorMode: InspectorMode,
  surface: ShellSurface
): boolean {
  if (companion === "none" || companion === "editor") return false;
  if (companion === "changes" && surface === "code") return false;
  return inspectorMode === "auto" || surface === "chat";
}

export function companionDefaultWidth(companion: ShellCompanion): number {
  if (companion === "editor") return SHELL_METRICS.editorDefaultWidth;
  if (companion === "browser") return SHELL_METRICS.browserDefaultWidth;
  if (companion === "changes") return SHELL_METRICS.changesDefaultWidth;
  return SHELL_METRICS.canvasDefaultWidth;
}

/** The companion's column beside the chat. A width chosen with more room yields by share, so the
 * chat is not left at its minimum. */
function splitCompanionWidth(
  input: ShellLayoutInput,
  companion: Exclude<ShellCompanion, "none">,
  middleWidth: number
): number {
  const share = Math.min(1, middleWidth / (input.companionRoom ?? middleWidth));
  return clamp(
    Math.round((input.companionWidth ?? companionDefaultWidth(companion)) * share),
    companionMinWidth(companion),
    middleWidth - SHELL_METRICS.companionChatMinWidth
  );
}

export function resolveShellLayout(input: ShellLayoutInput): ShellLayout {
  const m = SHELL_METRICS;
  const width = Math.max(0, input.windowWidth);
  const leftWidth = clampSidebarWidth(input.sidebarWidth);
  const inspectorWidth = clampInspectorWidth(input.inspectorWidth);
  const minimum = Math.max(m.minimumDetailWidth, input.detailMinimumWidth ?? m.minimumDetailWidth);
  const middle = (left: boolean, inspector: boolean) =>
    Math.max(0, width - (left ? leftWidth : 0) - (inspector ? inspectorWidth : 0));

  const widthAllowsLeftSidebar = width >= Math.max(m.hideLeftBelowWidth, leftWidth + minimum);
  const widthAllowsInspector =
    input.supportsInspector &&
    width >= Math.max(m.minimumInspectorWindowWidth, inspectorWidth + minimum);

  let showsLeftSidebar = input.sidebarMode !== "hidden" && widthAllowsLeftSidebar;
  const wantsInspector =
    input.inspectorMode === "shown" ||
    (input.inspectorMode === "auto" &&
      input.inspectorHasContent !== false &&
      middle(showsLeftSidebar, true) >= m.comfortableDetailWidth);
  let showsRightInspector = widthAllowsInspector && wantsInspector;

  // A forced inspector has priority over the navigation column only while the
  // detail can still meet its minimum; otherwise the inspector yields.
  if (showsLeftSidebar && showsRightInspector && middle(true, true) < minimum) {
    if (input.inspectorMode === "shown") {
      showsLeftSidebar = false;
    } else {
      showsRightInspector = false;
    }
  }

  const companion = input.companion ?? "none";
  if (companion === "none") {
    const middleWidth = middle(showsLeftSidebar, showsRightInspector);
    const shownLeft = showsLeftSidebar ? leftWidth : 0;
    const shownInspector = showsRightInspector ? inspectorWidth : 0;
    return {
      showsLeftSidebar,
      showsRightInspector,
      widthAllowsLeftSidebar,
      widthAllowsInspector,
      leftWidth: shownLeft,
      inspectorWidth: shownInspector,
      middleWidth,
      windowAxisOffset: (shownInspector - shownLeft) / 2,
      companion: {
        presentation: "none",
        showsChat: true,
        showsCompanion: false,
        chatWidth: middleWidth,
        companionWidth: 0,
        allowsSplit: false
      }
    };
  }

  // Chat + companion outrank both columns: the inspector yields first, then
  // navigation. The collapse is derived, so closing the companion restores them.
  const minCompanion = companionMinWidth(companion);
  const required = m.companionChatMinWidth + minCompanion;
  const retiresInspector =
    input.inspectorBesideCompanion !== true &&
    companionRetiresInspector(companion, input.inspectorMode, input.surface ?? "code");
  if (showsRightInspector && (retiresInspector || middle(showsLeftSidebar, true) < required)) {
    showsRightInspector = false;
  }
  if (
    showsLeftSidebar &&
    input.sidebarOutranksCompanion !== true &&
    middle(true, showsRightInspector) < required
  ) {
    showsLeftSidebar = false;
  }
  const middleWidth = middle(showsLeftSidebar, showsRightInspector);
  const allowsSplit = middleWidth >= required;
  const base = {
    showsLeftSidebar,
    showsRightInspector,
    widthAllowsLeftSidebar,
    widthAllowsInspector,
    leftWidth: showsLeftSidebar ? leftWidth : 0,
    inspectorWidth: showsRightInspector ? inspectorWidth : 0,
    middleWidth,
    windowAxisOffset: 0
  };

  if (allowsSplit && input.companionExpanded !== true) {
    const companionWidth = splitCompanionWidth(input, companion, middleWidth);
    return {
      ...base,
      companion: {
        presentation: "split",
        showsChat: true,
        showsCompanion: true,
        chatWidth: middleWidth - companionWidth,
        companionWidth,
        allowsSplit
      }
    };
  }

  const showsChat = input.companionExpanded !== true && input.companionFocus === "chat";
  return {
    ...base,
    companion: {
      presentation: "exclusive",
      showsChat,
      showsCompanion: !showsChat,
      chatWidth: showsChat ? middleWidth : 0,
      companionWidth: showsChat ? 0 : middleWidth,
      allowsSplit
    }
  };
}

/** Widest the sidebar may be dragged while the detail keeps its minimum. */
export function sidebarDragMaximum(layout: ShellLayout, windowWidth: number): number {
  const m = SHELL_METRICS;
  return clamp(
    windowWidth - layout.inspectorWidth - m.minimumDetailWidth,
    m.sidebarMinWidth,
    m.sidebarMaxWidth
  );
}

/** Widest the inspector may be dragged while the detail keeps its minimum. */
export function inspectorDragMaximum(layout: ShellLayout, windowWidth: number): number {
  const m = SHELL_METRICS;
  return clamp(
    windowWidth - layout.leftWidth - m.minimumDetailWidth,
    m.inspectorMinWidth,
    m.inspectorMaxWidth
  );
}

export function compactPanelHeight(windowHeight: number): number {
  return Math.min(
    SHELL_METRICS.compactPanelMaxHeight,
    Math.max(0, windowHeight - SHELL_METRICS.titlebarHeight - 16)
  );
}

export function terminalMaximumHeight(availableHeight: number): number {
  return Math.min(
    SHELL_METRICS.terminalMaxHeightCap,
    Math.max(0, availableHeight * SHELL_METRICS.terminalMaxHeightRatio)
  );
}
