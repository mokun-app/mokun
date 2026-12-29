/**
 * The views that replace or accompany the open design's page frame
 * (`use-design-preview.tsx`): Present (a deck or the whole design on show,
 * with the presenter panel beside a deck) and the design board. They read
 * the frame's deck, so they are made once it exists.
 */

import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { shellBrowserExpandedSet, type AppShellState } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { designPageId, type DesignPreviewPage } from "../domain/design-catalog.js";
import { flowSequence, NO_FLOWS, type BoardFlows } from "../domain/design-flow-order.js";
import { devicePreset, type DesignDevice } from "../domain/design-zoom.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { BoardView, BoardViewAction } from "../features/design/design-board-zoom.js";
import { historyOwner } from "../features/design/design-board-zoom.js";
import { previewEscape } from "./design-preview-escape.js";
import { useDesignModeShortcut } from "./use-design-mode-shortcut.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";
import type { DesignSelect } from "./use-design-select.js";
import { useDesignBoard, type DesignBoardView } from "./use-design-board.js";
import type { DesignFrame } from "./use-design-frame.js";
import { useDesignDeckSide, type DesignDeckSide } from "./use-design-live-views.js";
import { useDesignPresent, type DesignPresent } from "./use-design-present.js";
import type { DesignPreviews } from "./use-design-previews.js";

export interface DesignStage {
  present: DesignPresent;
  /** The presenter panel or the slide strip beside the frame; null otherwise. */
  side: ReactNode;
  /** The speaker-notes pane, its toggle and its failure. */
  notes: Omit<DesignDeckSide, "side">;
  board: DesignBoardView;
  /** Escape, one layer at a time (`previewEscape`); false leaves the key to the pane. */
  consumeEscape: () => boolean;
  /** Escape typed into the page, which the pane never sees. */
  leaveFromFrame: () => void;
}

/**
 * Whether the page takes picks (the sticky Edit mode is on): a page is shown and nothing covers or
 * locks it — an earlier version or a draft, Present, a board not zoomed into.
 */
export function pickArmed(input: {
  shown: boolean;
  blocked: boolean;
  presenting: boolean;
  board: BoardView;
}): boolean {
  const boardAllows = !input.board.open || input.board.stage === "zoomed";
  return input.shown && !input.blocked && !input.presenting && boardAllows;
}

export function useDesignStage(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  view: ShellChatView;
  project: ChatProjectSummary | null;
  previews: DesignPreviews;
  /** The picked page; null: none. */
  selected: DesignPreviewPage | null;
  /** The page on screen (the pick, or the file a link inside it led to). */
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  frame: DesignFrame;
  fullscreen: ((on: boolean) => void) | undefined;
  /** Writes a slide reorder; absent while the page cannot be edited (the speaker notes wait too). */
  onReorderSlide?: ((edit: DirectEdit | SlideEdit) => void) | undefined;
  /** Ends the select mode when Present starts. */
  onPresent: () => void;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  setDevice: (device: DesignDevice) => void;
  /** The board's open / zoomed state, made early so the frame can follow it. */
  boardView: [BoardView, Dispatch<BoardViewAction>];
  /** What Escape closes besides Present and the board, and the fill mode it leaves last. */
  escape: {
    select: DesignSelect;
    panel: DesignPagePanel;
    expanded: boolean;
  };
  /** An earlier version or a draft is on screen: nothing is picked then. */
  blocked: boolean;
}): DesignStage {
  const { chatStore, theme, view, project, previews, selected, page, frame } = input;
  const pageKey = page ? `${page.sessionId}/${page.ref}` : null;
  // The arrows of the board as last read: a presentation of every variant follows them.
  const [flows, setFlows] = useState<BoardFlows>(NO_FLOWS);
  const order = previews.units.flatMap((unit) => unit.pages.map(designPageId));
  const present = useDesignPresent({
    setShell: input.setShell,
    order,
    sequenceFrom: (start) => flowSequence(flows, start, order),
    current: previews.selectedPageId,
    select: previews.selectPage,
    active: project !== null && selected !== null,
    fullscreen: input.fullscreen,
    onStart: input.onPresent,
    deck: frame.deck,
    deckGo: frame.deckGo,
    pageKey
  });
  const { side, ...notes } = useDesignDeckSide({
    chatStore,
    theme,
    page,
    present,
    frame,
    onReorder: input.onReorderSlide,
    notesReadOnly: input.onReorderSlide === undefined
  });
  const board = useDesignBoard({
    chatStore,
    theme,
    sessionId: view.focusedSessionId,
    ready: view.connection === "ready",
    projectId: project?.id ?? null,
    projectName: project?.name ?? "",
    units: previews.units,
    filesRevision: view.stream.workspaceFilesRevision,
    // The board stays up underneath: the page is shown over it (`DesignBoardZoom`).
    onFocusPage: (pageId, tileDevice) => {
      previews.selectPage(pageId);
      const preset = devicePreset(tileDevice);
      if (preset) input.setDevice(preset);
    },
    view: input.boardView[0],
    dispatch: input.boardView[1],
    opening: previews.opening,
    onFlows: setFlows
  });
  const armed = pickArmed({
    shown: page !== null,
    blocked: input.blocked,
    presenting: present.presenting,
    board: input.boardView[0]
  });
  const arm = input.escape.select.arm;
  useEffect(() => arm(armed), [arm, armed]);
  const { select, panel, expanded } = input.escape;
  useDesignModeShortcut(
    select.setMode,
    page !== null && !present.presenting && historyOwner(input.boardView[0]) !== "board"
  );
  const escape = previewEscape({ present, board, select, panel }, expanded, () =>
    input.setShell((prev) => shellBrowserExpandedSet(prev, false))
  );
  return { present, side, notes, board, ...escape };
}
