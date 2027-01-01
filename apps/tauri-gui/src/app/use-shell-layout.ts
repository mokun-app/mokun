/**
 * Shell layout wiring: feeds the single resolver (`resolveShellLayout`) from
 * the shell snapshot and returns the resolved layout plus every column
 * affordance built on it — compact toggles, the three resize handles
 * (sidebar trailing edge, inspector leading edge, companion leading edge)
 * and persistence of the settled values. Views consume the result; none of
 * them re-derives widths.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import {
  persistInspectorMode,
  persistSidebarMode,
  shellCompanion,
  shellCompanionFocusSet,
  shellInspectorKeptBesideSettled,
  shellInspectorModeSet,
  shellLayoutInput,
  shellSidebarModeSet,
  type AppShellState,
  type ShellInspectorMode
} from "../application/app-shell-store.js";
import {
  persistShellWidth,
  shellColumnWidthSet,
  type ShellColumn
} from "../application/shell-widths.js";
import {
  inspectorOpensAsPeek,
  inspectorPeekSettled,
  inspectorPeekShows,
  withInspectorPeek,
  type InspectorPeek
} from "../application/inspector-peek.js";
import {
  SHELL_METRICS,
  clampInspectorWidth,
  clampSidebarWidth,
  companionMinWidth,
  inspectorDragMaximum,
  resolveShellLayout,
  sidebarDragMaximum,
  type ShellCompanion,
  type ShellCompanionFocus,
  type ShellLayout,
  type SidebarMode
} from "../application/derived/shell-layout.js";
import { resolveShellLayoutWithRail } from "../application/derived/inspector-rail.js";
import { companionWidthColumn, shellPanelModes } from "../application/design-shell.js";
import { useCompactPanels, type CompactPanelsState } from "../features/shell/CompactPanels.js";
import type { ColumnResize } from "../features/shell/MainShell.js";

export interface ShellLayoutWiring {
  layout: ShellLayout;
  /** Width of the inspector rail beside the layout's columns (0 without a rail). */
  railWidth: number;
  companion: ShellCompanion;
  panels: CompactPanelsState;
  /** Clamped preferred widths (also the compact popover widths). */
  sidebarWidth: number;
  inspectorWidth: number;
  sidebarResize: ColumnResize;
  inspectorResize: ColumnResize;
  /** Companion edge drag; undefined without a companion. */
  companionResize: ColumnResize | undefined;
  setInspectorMode: (mode: ShellInspectorMode) => void;
  setCompanionFocus: (focus: ShellCompanionFocus) => void;
}

export function useShellLayout(
  shell: AppShellState,
  setShell: Dispatch<SetStateAction<AppShellState>>,
  windowWidth: number,
  /** `chatOverviewHasContent` — an empty chat keeps the auto inspector closed. */
  chatOverviewHasContent = true,
  /** The Design tab's page panel, which its inspector toggle drives; null in Chat and Code. */
  pagePanel: { available: boolean; shown: boolean; toggle: () => void } | null = null,
  /** The displayed conversation (`focusedSessionId`, "" for a new chat): a hand-opened empty inspector lasts for it. */
  conversation = ""
): ShellLayoutWiring {
  const [peek, setPeek] = useState<InspectorPeek>(null);
  const peeking =
    inspectorPeekShows(peek, conversation) && shell.surface === "chat" && !shell.designTab;
  const { layout, railWidth, showsWhenShown } = useMemo(() => {
    const input = shellLayoutInput(
      withInspectorPeek(shell, peeking),
      windowWidth,
      chatOverviewHasContent,
      conversation !== ""
    );
    const railed = resolveShellLayoutWithRail(input);
    return {
      ...railed,
      // Toggle rule: force "shown" only when that actually shows the column —
      // beside an open companion, which then keeps it (the user's last word).
      showsWhenShown: resolveShellLayout({
        ...input,
        inspectorMode: "shown",
        inspectorBesideCompanion: input.companion !== "none"
      }).showsRightInspector
    };
  }, [shell, windowWidth, chatOverviewHasContent, peeking, conversation]);
  const companion = shellCompanion(shell);
  // A closed or swapped companion drops the inspector kept beside it, so the
  // next one retires the inspector again (Swift `onChange(of: companion)`).
  useEffect(() => {
    setShell((prev) => shellInspectorKeptBesideSettled(prev));
  }, [companion, setShell]);

  // The Design tab's toggles stay in the session (`shellPanelModes`); Chat and Code persist theirs.
  const designTab = shell.designTab;
  const setInspectorMode = useCallback(
    (mode: ShellInspectorMode) => {
      if (!designTab) persistInspectorMode(mode);
      setShell((prev) => shellInspectorModeSet(prev, mode));
      setPeek(null);
    },
    [setShell, designTab]
  );
  useEffect(
    () => setPeek((current) => inspectorPeekSettled(current, conversation)),
    [conversation]
  );
  // The toggle's open: a chat with nothing to show opens for this conversation only and keeps "auto".
  const openInspector = useCallback(
    (mode: ShellInspectorMode) => {
      if (mode === "shown" && inspectorOpensAsPeek(shell)) {
        persistInspectorMode("auto");
        setShell((prev) => shellInspectorModeSet(prev, "auto"));
        setPeek(conversation);
      } else setInspectorMode(mode);
    },
    [shell, conversation, setShell, setInspectorMode]
  );
  const setSidebarMode = useCallback(
    (mode: SidebarMode) => {
      if (!designTab) persistSidebarMode(mode);
      setShell((prev) => shellSidebarModeSet(prev, mode));
    },
    [setShell, designTab]
  );
  const sidebarMode = shellPanelModes(shell).sidebarMode;
  const sidebarControl = useMemo(
    () => ({ mode: sidebarMode, setMode: setSidebarMode }),
    [sidebarMode, setSidebarMode]
  );
  const panels = useCompactPanels(layout, openInspector, sidebarControl, {
    showsWhenShown,
    rail: { shown: railWidth > 0 },
    ...(pagePanel ? { available: pagePanel.available, page: pagePanel } : {})
  });

  const resizeFor = useCallback(
    (column: ShellColumn, room?: number) => ({
      onCommit: (width: number | null) => {
        persistShellWidth(column, width, undefined, room);
        setShell((prev) => shellColumnWidthSet(prev, column, width, room));
      }
    }),
    [setShell]
  );

  const sidebarWidth = clampSidebarWidth(shell.widths.sidebar ?? undefined);
  const inspectorWidth = clampInspectorWidth(shell.widths.inspector ?? undefined);
  const m = SHELL_METRICS;
  const sidebarResize: ColumnResize = {
    value: layout.leftWidth,
    min: m.sidebarMinWidth,
    max: sidebarDragMaximum(layout, windowWidth - railWidth),
    ...resizeFor("sidebar")
  };
  const inspectorResize: ColumnResize = {
    value: layout.inspectorWidth,
    min: m.inspectorMinWidth,
    max: inspectorDragMaximum(layout, windowWidth - railWidth),
    ...resizeFor("inspector")
  };
  const companionResize: ColumnResize | undefined =
    companion === "none"
      ? undefined
      : {
          value: layout.companion.companionWidth,
          min: companionMinWidth(companion),
          max: layout.middleWidth - m.companionChatMinWidth,
          ...resizeFor(companionWidthColumn(shell, companion), layout.middleWidth)
        };

  const setCompanionFocus = useCallback(
    (focus: ShellCompanionFocus) => setShell((prev) => shellCompanionFocusSet(prev, focus)),
    [setShell]
  );

  return {
    layout,
    railWidth,
    companion,
    panels,
    sidebarWidth,
    inspectorWidth,
    sidebarResize,
    inspectorResize,
    companionResize,
    setInspectorMode,
    setCompanionFocus
  };
}
