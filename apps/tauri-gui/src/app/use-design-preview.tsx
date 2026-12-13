/**
 * The open design's preview: the
 * hooks behind the preview bar — one select mode, comments, Edit and
 * Fine-tune, History, Present, the design board, the runtime's design
 * actions, export and hand-off — composed into the bar, the page panel
 * (page style, selection, comments, history) and the native
 * frame (`DesignPreviewFrame`: the page in an iframe, its agent told the
 * mode, pins, selection and live styles; devices and zoom are presentation).
 * Page-level hooks act on the shown page (`useDesignShownPage`): the pick,
 * or the file a link inside it led to. Every rule lives in the runtime; this
 * only wires.
 */

import type { ProvisionalReference } from "../application/attachment-controller.js";
import {
  useCallback,
  useRef,
  type Dispatch,
  type JSX,
  type ReactNode,
  type SetStateAction
} from "react";
import type { DesignPreviewZoomKey } from "@mokun/runtime/design-preview-agent";
import { shellBrowserExpandedSet, type AppShellState } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { selectGenerating } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignMotionTransport } from "../domain/design-motion.js";
import type { DesignExportArtifact } from "../domain/design-export.js";
import { zoomView, zoomForAgentKey } from "../domain/design-zoom.js";
import { DesignCanvasState } from "../features/design/DesignCanvasState.js";
import type { DesignGeneratingFacts } from "../features/design/DesignPreviewPane.js";
import type { DesignPreviewFrameProps } from "../features/design/DesignPreviewFrame.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useDesignMoments } from "./design-moment-clock.js";
import { useDesignMotionMoments } from "./use-design-motion.js";
import { reloadAfterRestore } from "./design-linked-writes.js";
import { designPreviewBarNode } from "./design-preview-bar-node.js";
import { useDesignStyleSession } from "./use-design-style-session.js";
import type { DesignPanelDock } from "../features/design/DesignPagePanel.js";
import { designPanelDock } from "./design-page-panel-node.js";
import { useDesignPagePanel, type DesignPagePanel } from "./use-design-page-panel.js";
import type { DesignProjectPage } from "./use-design-tab.js";
import { useDesignShownActions } from "./use-design-shown-actions.js";
import { useDesignComments } from "./use-design-comments.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import { useDesignOverlay } from "./design-select-overlay.js";
import { frameEditingProps, useDesignEdit } from "./use-design-edit.js";
import {
  designBlockedReason,
  useDesignActionGate,
  useDesignWaits,
  useDesignGenerating
} from "./use-design-live-views.js";
import { type DesignHandoffPort, type DesignHandoffWorkspace } from "./use-design-handoff.js";
import { stepHistory } from "./use-design-history-shortcut.js";
import { applyModeLetter } from "./use-design-mode-shortcut.js";
import { filmTransport } from "./design-film-transport.js";
import { useDesignFrame, type DesignFrame, type DesignFramePort } from "./use-design-frame.js";
import { useDesignRefine } from "./use-design-refine.js";
import { useDesignStage } from "./use-design-stage.js";
import { useBoardView, type DesignBoardView } from "./use-design-board.js";
import type { DesignPreviewPage } from "../domain/design-catalog.js";
import { designPageName, variantButtonText } from "../features/design/design-preview-menus.js";
import type { DesignCatalogPreviewLoader } from "./use-design-catalog-previews.js";
import { historyOwner, type BoardView } from "../features/design/design-board-zoom.js";
import type { DesignBoardZoom } from "../features/design/DesignPreviewPane.js";
import type { DesignBoardPathProps } from "../features/design/DesignBoardPath.js";
import type { DesignPreviews } from "./use-design-previews.js";
import { selectFrameProps, useDesignSelect, type DesignSelect } from "./use-design-select.js";
import { useDesignShownPage } from "./use-design-shown-page.js";
import { useDesignPresentation } from "./use-design-presentation.js";
import { useDesignView } from "./use-design-view.js";

/** What the preview slot shows below the bar. */
export interface DesignPaneExtras {
  /** The page's native frame; null while no page is shown (or the board / empty state is). */
  frame: Omit<DesignPreviewFrameProps, "mode"> | null;
  /** Shown instead of the page (no page yet, the variant board). */
  previewContent: ReactNode;
  /** The board is open: the page's frame stays mounted over it, hidden until a tile is zoomed into; null otherwise. */
  boardZoom: DesignBoardZoom | null;
  /** "‹ Design › Page": where the shown page sits, and the way to the board; null while there is no board to go to. */
  path: Omit<DesignBoardPathProps, "mode"> | null;
  /** Shown beside the frame (the presenter view, a deck's slide strip); null otherwise. */
  side: ReactNode;
  /** The deck's speaker-notes pane under the frame; null otherwise. */
  notes: ReactNode;
  /** The shown page's film and how to move it; null for a page without one. */
  motion: DesignMotionTransport | null;
  /** Why the frame cannot show the page (staging failed, no answer in time); null otherwise. */
  error: string | null;
  /** The turn writing the page, for the stage that covers the pane until the page has painted. */
  generating: DesignGeneratingFacts;
  /** Load the page again (the frame stages it anew). */
  onReload: () => void;
  /** The page panel at the preview's right; null while no design is open. */
  panel: DesignPanelDock | null;
  /** Escape closes the innermost layer (mode, panel, board, Present); true when it did. */
  onEscape: () => boolean;
  /** A zoom chord typed on the pane's chrome (the page's own keys arrive through the agent). */
  onZoomKey: (key: DesignPreviewZoomKey) => void;
}

export interface DesignPreview {
  previewBar: JSX.Element | null;
  pane: DesignPaneExtras;
  /** A run is going in the design's chat, and the runtime's line for it. */
  working: boolean;
  workingLine: string | null;
  /** The Mokun jobs on the shown page as chips for the design chat's empty field; null: none. */
  jobChips: ReactNode;
  /** The page panel's state: the composer's design-system chip and the inspector toggle drive it. */
  pagePanel: DesignPagePanel;
  /** The panel as the preview pane docks it; `systems` are the design systems its page view offers. */
  panelDock: (
    systems: DesignProjectPage["systems"] | null | undefined,
    loader: DesignCatalogPreviewLoader
  ) => DesignPanelDock | null;
}

/** What replaces the frame: the variant board, or the empty state while no page is there and no turn is writing one. */
function canvasContent(
  theme: ThemeMode,
  at: {
    project: unknown;
    board: { open: boolean; content: ReactNode };
    selected: unknown;
    draft: unknown;
    working: boolean;
  }
): ReactNode {
  if (!at.project) return null;
  if (at.board.open) return at.board.content;
  return !at.selected && !at.draft && !at.working ? <DesignCanvasState mode={theme} /> : null;
}

/** The native frame's props: the page (or the draft being written); it stays mounted under an open board. */
function shownFrameProps(args: {
  selected: { ref: string } | null | undefined;
  draft: { ref: string } | null;
  page: { title?: string | undefined } | null | undefined;
  frame: Pick<DesignFrame, "src" | "onAgentMessage" | "onPoster">;
  device: DesignPreviewFrameProps["device"];
  zoom: DesignPreviewFrameProps["zoom"];
  picking: boolean;
  onLayout: NonNullable<DesignPreviewFrameProps["onLayout"]>;
  overlay: NonNullable<DesignPreviewFrameProps["overlay"]> | null;
  focus: DesignPreviews["focus"];
}): DesignPaneExtras["frame"] {
  const { selected, draft, page, frame } = args;
  if (!(selected || draft)) return null;
  return {
    src: frame.src,
    title: draft ? draft.ref : (page?.title ?? selected?.ref ?? ""),
    device: args.device,
    zoom: args.zoom,
    picking: args.picking,
    drafting: draft !== null,
    onAgentMessage: frame.onAgentMessage,
    onPoster: frame.onPoster,
    onLayout: args.onLayout,
    overlay: args.overlay,
    focus: args.focus
  };
}

/** The page over the board and the path to it: "‹ Design › Page" goes back to the board from a zoomed page, or into the board from the plain preview of a design with several pages. */
function boardPaneProps(at: {
  project: ChatProjectSummary | null;
  selected: DesignPreviewPage | null;
  previews: Pick<DesignPreviews, "units">;
  board: Pick<DesignBoardView, "open" | "zoomed" | "openBoard" | "leaveZoom" | "settle">;
  boardView: readonly [BoardView, ...unknown[]];
}): Pick<DesignPaneExtras, "boardZoom" | "path"> {
  const { project, selected, board } = at;
  const boardZoom = board.open
    ? { stage: at.boardView[0].stage, from: at.boardView[0].from, onSettled: board.settle }
    : null;
  const pageCount = at.previews.units.reduce((sum, unit) => sum + unit.pages.length, 0);
  const offered = board.zoomed || (!board.open && pageCount >= 2);
  if (!project || !selected || !offered) return { boardZoom, path: null };
  return {
    boardZoom,
    path: {
      design: project.name,
      page: designPageName(selected),
      onBack: board.zoomed ? board.leaveZoom : board.openBoard
    }
  };
}

/** A request addresses the chat that owns the page, shown first when it is another one. */
function useDesignChatRequests(
  sessionId: string | null | undefined,
  selectSession: ((id: string) => Promise<void>) | undefined
): (target: string) => Promise<void> {
  return useCallback(
    async (target: string): Promise<void> => {
      if (target && target !== sessionId) await selectSession?.(target);
    },
    [selectSession, sessionId]
  );
}

/** The panel shows the page's own style: Change, nothing picked. */
function pageStyleShown(panel: DesignPagePanel, select: Pick<DesignSelect, "selection">): boolean {
  return panel.shown && panel.tab === "change" && select.selection === null;
}

/** The page's name as the bar's page field reads it. */
function pageLabelOf(
  selected: DesignPreviewPage | null,
  previews: Pick<DesignPreviews, "units" | "selectedPageId">
): string | null {
  if (!selected) return null;
  return variantButtonText(previews.units, previews.selectedPageId) ?? designPageName(selected);
}

export function useDesignPreview(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  theme: ThemeMode;
  browserExpanded: boolean;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  project: ChatProjectSummary | null;
  previews: DesignPreviews;
  tabError: string | null;
  setTabError: (error: string | null) => void;
  exportArtifact: DesignExportArtifact;
  /** Rust's page staging for the native frame; absent without a desktop bridge. */
  framePort?: DesignFramePort | undefined;
  /** The window's full screen for Present; absent without a desktop bridge. */
  fullscreen?: ((on: boolean) => void) | undefined;
  /** The composer's adopter for a picked reference ("Ask in chat"). */
  adoptReference: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /** The composer's provisional chip for the picked element. */
  setProvisional?: ((entry: ProvisionalReference | null) => void) | undefined;
  selectSession?: ((id: string) => Promise<void>) | undefined;
  reloadPack: () => Promise<void>;
  /** Folders chat projects serve (never offered as a hand-off target). */
  chatProjectRoots: ReadonlyArray<string | undefined>;
  /** Continue in Code's native half; absent without a desktop bridge. */
  handoffPort?: DesignHandoffPort | undefined;
  handoffWorkspace?: DesignHandoffWorkspace | undefined;
  leaveGuard?: LeaveGuard | undefined;
}): DesignPreview {
  const { chatStore, view, theme, setShell, project, setTabError, leaveGuard } = input;
  const selected = project ? input.previews.selected : null;
  // What the frame shows: the pick, or a file a link inside it led to.
  const shown = useDesignShownPage({ previews: input.previews, selected });
  const { previews } = shown;
  const page = shown.page;
  const sessionId = view.focusedSessionId;
  const moments = useDesignMoments(chatStore, sessionId);
  const connectionId = view.stream.connectionId ?? null;
  const working = selectGenerating(view);
  // Devices and zoom are this view's presentation (`contracts/design-preview-devices.json`).
  const { device, setDevice, zoom, setZoom, drawnLayout, drawnScale, onLayout } =
    useDesignPresentation();
  const zoomKey = (key: DesignPreviewZoomKey): void =>
    setZoom(zoomForAgentKey(key, zoom, drawnScale));
  const viewState = useDesignView();
  const boardView = useBoardView();

  const focusChat = useDesignChatRequests(sessionId, input.selectSession);

  // `input` brings the composer's `adoptReference` and `setProvisional`.
  const select = useDesignSelect({
    ...input,
    page,
    focusChat,
    readView: viewState.read,
    moments,
    turn: { working, stop: () => void chatStore.cancelGeneration() }
  });
  const motionMoments = useDesignMotionMoments();
  const comments = useDesignComments({
    chatStore,
    sessionId: page?.sessionId ?? null,
    pageRef: page?.ref ?? null,
    focusChat,
    revision: view.stream.workspaceFilesRevision
  });
  const reloadLinked = useRef<() => void>(() => undefined);
  // A linked file shows no listed time: its own flushes load it again.
  const onWritten = shown.linked ? () => reloadLinked.current() : undefined;
  const designEdits = useDesignEdit({ chatStore, page, moments, onWritten, leaveGuard });
  const pagePanel = useDesignPagePanel({
    designId: project?.id ?? null,
    hasPage: page !== null,
    fills: input.browserExpanded,
    leaveFill: () => setShell((prev) => shellBrowserExpandedSet(prev, false))
  });
  const waits = useDesignWaits(chatStore, page, project !== null, pagePanel, moments);
  const { draft, blocked, lock } = waits;
  const picks = useDesignActionGate(blocked, select, designEdits, { editOnPick: true });
  useDesignStyleSession({ edits: designEdits, active: pageStyleShown(pagePanel, select), blocked });
  const refine = useDesignRefine({
    chatStore,
    page,
    filesRevision: view.stream.workspaceFilesRevision,
    working,
    blocked,
    select,
    edits: designEdits,
    linked: shown.linked,
    boardOwnsHistory: historyOwner(boardView[0]) === "board",
    moments
  });
  const frame = useDesignFrame({
    port: input.framePort,
    connectionId,
    page,
    version: waits.versions.shown,
    ...selectFrameProps(select),
    markers: comments.markers,
    selection: select.selection?.target.anchor.selector ?? select.outlined,
    ...frameEditingProps(designEdits),
    ...refine.frameProps,
    draft,
    onPainted: moments.painted,
    syncEpoch: select.syncEpoch,
    onPicked: (message) => {
      motionMoments.capture();
      picks.adoptPicked(message);
    },
    onSelectionEmptied: picks.selectionEmptied,
    onDeselected: picks.deselected,
    onPickRefused: picks.refuse,
    onEscape: () => leaveFromFrame(),
    onZoomKey: zoomKey,
    onHistoryKey: (direction) => stepHistory(refine.history, direction),
    onPageKey: (letter) => applyModeLetter(select.setMode, letter),
    // A link shows the current file: an earlier version on screen ends with it.
    onFollow: (ref) => {
      waits.versions.showCurrent();
      shown.follow(ref);
    }
  });
  const generating = useDesignGenerating(chatStore, project !== null, working, draft, frame.src);
  refine.bindReload(frame.reload);
  motionMoments.track(frame.motion);
  reloadLinked.current = frame.reload;
  const versions = reloadAfterRestore(waits.versions, frame.reload, shown.linked);

  const overlay = useDesignOverlay({
    theme,
    select,
    comments,
    edits: designEdits,
    moments: motionMoments,
    live: frame.selectionRect,
    refine,
    versions
  });
  const shownVersion = versions.shown;
  viewState.track({ version: shownVersion, deck: frame.deck, motion: frame.motion, device });
  const shownTarget = page ? { sessionId: page.sessionId, ref: page.ref } : null;
  const { actions, handoff, jobs } = useDesignShownActions({
    ...input,
    page,
    version: shownVersion,
    connectionId,
    focusChat,
    readView: viewState.read,
    device,
    working,
    blocked: designBlockedReason(shownVersion !== null, draft !== null)
  });
  const { present, side, notes, board, consumeEscape, leaveFromFrame } = useDesignStage({
    chatStore,
    theme,
    view,
    project,
    previews,
    selected,
    page,
    frame,
    onReorderSlide: blocked ? undefined : (edit) => refine.direct.onDirectEdit({ edit }),
    fullscreen: input.fullscreen,
    onPresent: () => {
      select.stop();
      pagePanel.close();
    },
    setShell,
    setDevice,
    boardView,
    escape: { select, panel: pagePanel, expanded: input.browserExpanded },
    blocked
  });

  const previewBar = project
    ? designPreviewBarNode({
        theme,
        project,
        selected,
        previews,
        device,
        zoom: zoomView(zoom, drawnLayout, frame.deck !== null),
        setDevice,
        setZoom,
        browserExpanded: input.browserExpanded,
        setShell,
        working,
        workingLine: generating.step,
        tabError: input.tabError,
        dismissTabError: () => setTabError(null),
        shownTarget,
        frame,
        select,
        comments,
        versions,
        actions,
        history: refine.history,
        direct: refine.direct,
        notes: { toggle: notes.notesToggle, error: notes.notesError, slides: notes.slides },
        handoff,
        panel: pagePanel,
        edits: designEdits,
        present,
        drafting: draft !== null,
        openBoard: board.openBoard
      })
    : null;

  const previewContent = canvasContent(theme, { project, board, selected, draft, working });
  const frameProps = shownFrameProps({
    selected,
    draft,
    page,
    frame,
    device,
    zoom,
    picking: select.picking,
    onLayout,
    overlay,
    focus: previews.focus
  });

  return {
    previewBar,
    pane: {
      frame: frameProps,
      previewContent,
      ...boardPaneProps({ project, selected, previews, board, boardView }),
      side,
      panel: null,
      notes: notes.notes,
      motion: filmTransport(frame, comments, pagePanel),
      error: frame.error,
      generating,
      onReload: frame.reload,
      onEscape: consumeEscape,
      onZoomKey: zoomKey
    },
    working,
    workingLine: generating.step,
    jobChips: jobs.chips,
    pagePanel,
    panelDock: (systems, loader) =>
      project
        ? designPanelDock({
            theme,
            panel: pagePanel,
            select,
            comments,
            edits: designEdits,
            image: refine.image,
            versions,
            copiedFrom: refine.history.copiedFrom,
            working,
            lock,
            pageLabel: pageLabelOf(selected, previews),
            systems,
            loader
          })
        : null
  };
}
